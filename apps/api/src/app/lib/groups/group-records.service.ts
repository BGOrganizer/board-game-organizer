import { randomUUID } from "node:crypto";
import {
  type BanGroupUserInput,
  type CommunityNotificationKind,
  type CreateGroupRecordInput,
  type DecideGroupMembershipInput,
  type DecideGroupReviewInput,
  type DeleteGroupRecordInput,
  type EditGroupRecordInput,
  type GroupMembership,
  type GroupPersonResponse,
  type GroupRecord,
  type GroupRecordResponse,
  groupRecordSchema,
  type LeaderboardQuery,
  type NotificationItem,
  notificationItemId,
} from "@board-game-organizer/schemas";
import {
  canReadGroup,
  groupBanIsActive,
  groupCapabilities,
  groupViewerRole,
  isGroupManagerRole,
  isGroupModerator,
  normalizeOrganizationName,
} from "@board-game-organizer/shared";
import { MongoServerError } from "mongodb";
import { CommunityError } from "../community.error";
import type { RelationshipRepository } from "../contacts/relationship.repository";
import { verifyCommunityLocation } from "../locations/community-location";
import { locationTimeZone } from "../locations/location-time-zone";
import type { NotificationsRepository } from "../notifications/notifications.repository";
import { requireBgoModerator } from "../organizations/community-role";
import { type LeaderboardRepository, leaderboardPlayer } from "../ratings/leaderboard.repository";
import type { UsersRepository } from "../users/users.repository";
import type { GroupAssetsRepository } from "./group-assets.repository";
import type {
  GroupRecordListPage,
  GroupRecordPage,
  GroupRecordsRepository,
} from "./group-records.repository";

export class GroupRecordsService {
  constructor(
    private groups: GroupRecordsRepository,
    private assets: GroupAssetsRepository,
    private users: UsersRepository,
    private relationships: RelationshipRepository,
    private notifications: NotificationsRepository,
    private departure: (groupId: string, userId: string, reason: "BAN" | "LEFT") => Promise<void>,
    private leaderboards: LeaderboardRepository,
  ) {}
  private async required(id: string, lock = false) {
    const group = lock ? await this.groups.lock(id) : await this.groups.find(id);
    if (!group || (group.type !== "PRIVATE" && group.type !== "PUBLIC"))
      throw new CommunityError(404, "GROUP_NOT_FOUND");
    return group;
  }
  private admin(group: GroupRecord, userId: string) {
    if (group.adminUserId !== userId) throw new CommunityError(403, "GROUP_ADMIN_REQUIRED");
  }
  private async manager(group: GroupRecord, userId: string) {
    if (group.adminUserId === userId) return;
    await this.noBan(group.id, userId);
    if (!isGroupModerator(await this.groups.membership(group.id, userId)))
      throw new CommunityError(403, "GROUP_ADMIN_REQUIRED");
  }
  async remove(userId: string, id: string, input: DeleteGroupRecordInput) {
    const group = await this.required(id, true);
    this.admin(group, userId);
    if (group.version !== input.version) throw new CommunityError(409, "GROUP_CHANGED");
    const recipients = (await this.groups.memberIds(group)).filter((id) => id !== userId);
    const { futureEvents, ...deleted } = await this.groups.remove(id);
    await this.notify("group_deleted", group, userId, recipients, undefined, undefined, {
      futureEvents,
    });
    return deleted;
  }
  private async noBan(groupId: string, userId: string) {
    if (groupBanIsActive(await this.groups.ban(groupId, userId), Date.now()))
      throw new CommunityError(403, "GROUP_BANNED");
  }
  private async notify(
    kind: CommunityNotificationKind,
    group: GroupRecord,
    actor: string,
    recipients: string[],
    attentionItems?: NotificationItem[],
    banUntil?: string,
    details?: { futureEvents?: boolean },
  ) {
    await this.notifications.notifyMany(
      [...new Set(recipients)].map((recipientUserId) => ({
        kind,
        formatVersion: 2,
        actorUserId: actor,
        recipientUserId,
        groupAttentionType: group.type,
        resourceName:
          (kind.startsWith("group_review_") || kind === "group_changes_rejected"
            ? group.proposal?.name
            : group.approved?.name) ??
          group.approved?.name ??
          group.proposal?.name ??
          "",
        resourceHref:
          kind === "group_review_requested" ? `/moderation/${group.id}` : `/groups/${group.id}`,
        ...(attentionItems ? { attentionItems } : {}),
        ...(banUntil ? { banUntil } : {}),
        ...(details ? { details } : {}),
      })),
    );
  }
  private async response(
    group: GroupRecord,
    userId: string,
    moderator = false,
  ): Promise<GroupRecordResponse> {
    const membership = await this.groups.membership(group.id, userId);
    const ban = await this.groups.ban(group.id, userId);
    if (!canReadGroup(group, userId, membership, ban, Date.now(), moderator))
      throw new CommunityError(404, "GROUP_NOT_FOUND");
    const owner = isGroupManagerRole(groupViewerRole(group, userId, membership));
    const located = { ...group };
    const readableRevisions =
      owner || moderator ? (["approved", "proposal"] as const) : (["approved"] as const);
    for (const key of readableRevisions) {
      const revision = group[key];
      if (revision?.location)
        located[key] = {
          ...revision,
          location: { ...revision.location, timeZone: locationTimeZone(revision.location) },
        };
    }
    const revision = owner || moderator ? (located.proposal ?? located.approved) : located.approved;
    if (!revision) throw new CommunityError(404, "GROUP_NOT_FOUND");
    const capabilities = groupCapabilities(group, userId, membership, ban, Date.now());
    const asset = revision.logoAssetId ? await this.assets.find(revision.logoAssetId) : null;
    const { proposal, reviewStatus, rejectionReason, reservedNames, ...safe } = located;
    return {
      ...safe,
      ...(owner || moderator
        ? { proposal, reviewStatus, rejectionReason, reservedNames }
        : { reservedNames: [] }),
      ...capabilities,
      name: revision.name,
      ...(revision.logoAssetId ? { logoAssetId: revision.logoAssetId } : {}),
      ...(revision.location ? { location: revision.location } : {}),
      logo: asset?.thumbnailBase64 ? `data:image/webp;base64,${asset.thumbnailBase64}` : null,
      role: groupViewerRole(group, userId, membership),
      myMembership: membership,
      pendingRequestCount: owner
        ? await this.groups.countPendingRequests(group.id, new Date().toISOString())
        : null,
      memberCount: 1 + (await this.groups.countMembers(group.id)),
      eventCount: capabilities.canViewEvents ? await this.groups.countEvents(group.id) : null,
    };
  }
  async rankings(userId: string, id: string, page: LeaderboardQuery) {
    const group = await this.detail(userId, id);
    if (!group.canViewRankings) throw new CommunityError(403, "GROUP_MEMBER_REQUIRED");
    if (!page.gameId) {
      const games = await this.leaderboards.games(id, page.cursor, page.limit, page.query);
      return { games: games.games, players: [], nextCursor: games.nextCursor };
    }
    const { rows, nextCursor } = await this.leaderboards.players(
      id,
      page.gameId,
      page.cursor,
      page.limit,
      { sort: page.sort, direction: page.direction },
    );
    return {
      games: [],
      players: rows.map(leaderboardPlayer),
      nextCursor,
    };
  }
  async detail(userId: string, id: string) {
    return this.response(await this.required(id), userId);
  }
  async moderationDetail(userId: string, id: string) {
    await requireBgoModerator(userId);
    const group = await this.required(id);
    if (group.type !== "PUBLIC") throw new CommunityError(404, "GROUP_NOT_FOUND");
    return this.response(group, userId, true);
  }
  async list(userId: string, scope: "mine" | "public" | "moderation", page: GroupRecordListPage) {
    if (scope === "moderation") await requireBgoModerator(userId);
    let friendIds: string[] | undefined;
    if (scope === "public" && page.friends) {
      const blocked = await this.relationships.getBlockedUserIds(userId);
      friendIds = (await this.relationships.listFriends(userId, blocked)).map(
        (row) => row.toUserId,
      );
    }
    const rows = await this.groups.list(userId, scope, page, new Date().toISOString(), friendIds);
    const items: GroupRecordResponse[] = [];
    for (const row of rows.slice(0, page.limit))
      items.push(await this.response(row, userId, scope === "moderation"));
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > page.limit && last
          ? `${page.sort === "name" ? `name:${last.name}` : last.createdAt}|${last.id}`
          : null,
    };
  }
  private async releaseLogos(previous: GroupRecord | undefined, next: GroupRecord) {
    const retained = new Set([next.approved?.logoAssetId, next.proposal?.logoAssetId]);
    for (const id of new Set([previous?.approved?.logoAssetId, previous?.proposal?.logoAssetId])) {
      if (id && !retained.has(id)) await this.assets.expireUnused(id, next.id);
    }
  }
  async save(userId: string, input: CreateGroupRecordInput | EditGroupRecordInput, id?: string) {
    const current = id ? await this.required(id, true) : undefined;
    if (current) {
      await this.manager(current, userId);
      if (!("version" in input) || input.version !== current.version)
        throw new CommunityError(409, "GROUP_CHANGED");
    }
    const type = current?.type ?? ("type" in input ? input.type : undefined);
    if (!type) throw new CommunityError(400, "INVALID_GROUP_TYPE");
    const invites = "invitedUserIds" in input ? input.invitedUserIds : [];
    if (type === "PUBLIC" && (invites.length || !input.logoAssetId || !input.location))
      throw new CommunityError(400, "PUBLIC_GROUP_REQUIRES_LOGO_VENUE");
    for (const target of invites) await this.friend(userId, target);
    const groupId = current?.id ?? randomUUID();
    const clientRequestId =
      current?.clientRequestId ?? ("clientRequestId" in input ? input.clientRequestId : undefined);
    const location = input.location
      ? await verifyCommunityLocation(
          input.location,
          [current?.approved?.location, current?.proposal?.location].filter(
            (value) => value !== undefined,
          ),
        )
      : undefined;
    if (
      input.logoAssetId &&
      ![current?.approved?.logoAssetId, current?.proposal?.logoAssetId].includes(
        input.logoAssetId,
      ) &&
      !(await this.assets.claim(input.logoAssetId, userId, groupId))
    )
      throw new CommunityError(400, "INVALID_LOGO");
    const revision = {
      name: input.name,
      ...(input.logoAssetId ? { logoAssetId: input.logoAssetId } : {}),
      ...(location ? { location } : {}),
    };
    const at = new Date().toISOString();
    const next = groupRecordSchema.parse({
      id: groupId,
      ...(clientRequestId ? { clientRequestId } : {}),
      adminUserId: current?.adminUserId ?? userId,
      type,
      ...(type === "PRIVATE"
        ? { approved: revision }
        : {
            ...(current?.approved ? { approved: current.approved } : {}),
            proposal: revision,
            reviewStatus: "PENDING",
          }),
      reservedNames:
        type === "PUBLIC"
          ? [
              ...new Set([
                normalizeOrganizationName(revision.name),
                ...(current?.approved ? [normalizeOrganizationName(current.approved.name)] : []),
              ]),
            ]
          : [],
      version: (current?.version ?? 0) + 1,
      createdAt: current?.createdAt ?? at,
      updatedAt: at,
    });
    try {
      if (current) await this.groups.save(next);
      else await this.groups.create(next);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000)
        throw new CommunityError(409, "GROUP_NAME_TAKEN");
      throw error;
    }
    await this.releaseLogos(current, next);
    if (type === "PUBLIC")
      await this.notify("group_review_requested", next, userId, await this.users.moderatorIds(), [
        {
          id: notificationItemId(next.id, "overview", undefined, "group"),
          revision: next.version,
          groupId: next.id,
        },
      ]);
    else for (const target of invites) await this.pending(next, userId, target, "INVITATION");
    return this.response(next, userId);
  }
  async review(userId: string, id: string, input: DecideGroupReviewInput) {
    await requireBgoModerator(userId);
    const current = await this.required(id, true);
    if (
      current.type !== "PUBLIC" ||
      !current.proposal ||
      current.reviewStatus !== "PENDING" ||
      current.version !== input.version
    )
      throw new CommunityError(409, "GROUP_CHANGED");
    const at = new Date().toISOString();
    const { proposal, reviewStatus: _reviewStatus, rejectionReason: _reason, ...base } = current;
    const next: GroupRecord =
      input.decision === "approve"
        ? {
            ...base,
            approved: proposal,
            reservedNames: [normalizeOrganizationName(proposal.name)],
            version: current.version + 1,
            updatedAt: at,
          }
        : {
            ...current,
            reviewStatus: "REJECTED",
            rejectionReason: input.reason,
            version: current.version + 1,
            updatedAt: at,
          };
    await this.groups.save(next);
    await this.releaseLogos(current, next);
    await this.notifications.acknowledgeItems(
      userId,
      [notificationItemId(id, "overview", undefined, "group")],
      new Date().toISOString(),
      true,
      { kind: "group_review_requested", revision: current.version },
    );
    await this.notify(
      input.decision === "approve"
        ? "group_review_approved"
        : current.approved
          ? "group_changes_rejected"
          : "group_review_rejected",
      next,
      userId,
      await this.groups.managerIds(next),
      [
        {
          id: notificationItemId(id, "overview", undefined, "group"),
          revision: next.version,
          groupId: id,
        },
      ],
      undefined,
      input.decision === "reject" && !current.approved ? {} : undefined,
    );
    return this.response(next, userId, true);
  }
  private async friend(actor: string, target: string) {
    if (actor === target) throw new CommunityError(409, "ALREADY_GROUP_MEMBER");
    if (!(await this.users.findById(target))) throw new CommunityError(404, "USER_NOT_FOUND");
    if (
      !(await this.relationships.isFriend(actor, target)) ||
      (await this.relationships.isBlocked(actor, target))
    )
      throw new CommunityError(403, "CONFIRMED_FRIEND_REQUIRED");
  }
  async invitationCandidates(userId: string, id: string, page: GroupRecordPage) {
    const group = await this.required(id);
    await this.manager(group, userId);
    if (!group.approved) throw new CommunityError(409, "GROUP_NOT_APPROVED");
    const rows = await this.groups.invitationCandidates(id, userId, page);
    return {
      items: rows.slice(0, page.limit).map((row) => ({
        id: row.clerkId,
        name: row.name,
        email: row.email,
        username: row.username ?? null,
        avatarUrl: row.avatarUrl ?? null,
        presence: row.presence,
        isFriend: true,
      })),
      nextCursor: rows.length > page.limit ? rows[page.limit - 1].clerkId : null,
    };
  }
  async invite(userId: string, id: string, target: string) {
    const group = await this.required(id, true);
    await this.manager(group, userId);
    if (!group.approved) throw new CommunityError(409, "GROUP_NOT_APPROVED");
    await this.friend(userId, target);
    return this.pending(group, userId, target, "INVITATION");
  }
  async request(userId: string, id: string) {
    const group = await this.required(id, true);
    if (group.type !== "PUBLIC" || !group.approved)
      throw new CommunityError(404, "GROUP_NOT_FOUND");
    return this.pending(group, userId, userId, "REQUEST");
  }
  private async pending(
    group: GroupRecord,
    actor: string,
    target: string,
    kind: GroupMembership["kind"],
  ) {
    if (target === group.adminUserId) throw new CommunityError(409, "ALREADY_GROUP_MEMBER");
    await this.noBan(group.id, target);
    const current = await this.groups.membership(group.id, target);
    if (current?.status === "PENDING" || current?.status === "ACCEPTED")
      throw new CommunityError(409, "MEMBERSHIP_ALREADY_ACTIVE");
    const at = new Date().toISOString();
    const row: GroupMembership = {
      id: current?.id ?? randomUUID(),
      groupId: group.id,
      userId: target,
      kind,
      status: "PENDING",
      version: (current?.version ?? 0) + 1,
      createdAt: at,
      updatedAt: at,
    };
    await this.groups.saveMembership(row);
    if (kind === "INVITATION")
      await this.notifications.notifyMany([
        {
          kind: "group_invitation",
          groupName: group.approved?.name ?? "",
          groupId: group.id,
          actorUserId: actor,
          recipientUserId: target,
          attentionItems: [
            {
              id: notificationItemId(group.id, "invitation"),
              revision: row.version,
              groupId: group.id,
            },
          ],
        },
      ]);
    else
      await this.notify(
        "group_membership_requested",
        group,
        actor,
        await this.groups.managerIds(group),
        [
          {
            id: notificationItemId(group.id, "member", target),
            sectionId: notificationItemId(group.id, "members"),
            revision: row.version,
            groupId: group.id,
          },
        ],
      );
    return row;
  }
  async membershipAction(
    userId: string,
    id: string,
    target: string,
    input: DecideGroupMembershipInput,
  ) {
    const group = await this.required(id, true);
    if (target === group.adminUserId) throw new CommunityError(403, "GROUP_ADMIN_CANNOT_LEAVE");
    await this.noBan(id, target);
    const current = await this.groups.membership(id, target);
    if (!current) throw new CommunityError(404, "MEMBERSHIP_NOT_FOUND");
    if (current.version !== input.version) throw new CommunityError(409, "MEMBERSHIP_CHANGED");
    const own = userId === target;
    const admin =
      group.adminUserId === userId || isGroupModerator(await this.groups.membership(id, userId));
    if (admin) await this.noBan(id, userId);
    if (input.action === "promote" || input.action === "demote") {
      this.admin(group, userId);
      if (current.status !== "ACCEPTED") throw new CommunityError(409, "MEMBERSHIP_CHANGED");
      const role = input.action === "promote" ? ("MODERATOR" as const) : ("MEMBER" as const);
      if ((current.role ?? "MEMBER") === role) throw new CommunityError(409, "MEMBERSHIP_CHANGED");
      const next = {
        ...current,
        role,
        version: current.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await this.groups.saveMembership(next);
      await this.notify(
        input.action === "promote" ? "group_moderator_promoted" : "group_member_demoted",
        group,
        userId,
        [target],
        [this.memberAttention(next)],
      );
      return next;
    }
    let status: GroupMembership["status"];
    if (input.action === "accept" || input.action === "decline") {
      if (!own || current.kind !== "INVITATION")
        throw new CommunityError(403, "INVITATION_RECIPIENT_REQUIRED");
      if (current.status !== "PENDING") throw new CommunityError(409, "MEMBERSHIP_CHANGED");
      status = input.action === "accept" ? "ACCEPTED" : "DECLINED";
    } else if (input.action === "approve" || input.action === "reject") {
      if (!admin || current.kind !== "REQUEST")
        throw new CommunityError(403, "GROUP_ADMIN_REQUIRED");
      if (current.status !== "PENDING") throw new CommunityError(409, "MEMBERSHIP_CHANGED");
      status = input.action === "approve" ? "ACCEPTED" : "DECLINED";
    } else if (input.action === "cancel") {
      if (
        !own ||
        (current.status !== "ACCEPTED" &&
          !(current.status === "PENDING" && current.kind === "REQUEST"))
      )
        throw new CommunityError(403, "MEMBERSHIP_ACTION_FORBIDDEN");
      status = "LEFT";
    } else {
      if (!admin) throw new CommunityError(403, "GROUP_ADMIN_REQUIRED");
      if (userId !== group.adminUserId && isGroupModerator(current))
        throw new CommunityError(403, "GROUP_MANAGER_PROTECTED");
      if (current.status !== "PENDING" && current.status !== "ACCEPTED")
        throw new CommunityError(409, "MEMBERSHIP_CHANGED");
      status = "LEFT";
    }
    const next = {
      ...current,
      status,
      role: "MEMBER" as const,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    };
    await this.groups.saveMembership(next);
    const invitationRevoked =
      input.action === "remove" && current.kind === "INVITATION" && current.status === "PENDING";
    if (input.action === "accept" || input.action === "decline" || invitationRevoked)
      await this.notifications.acknowledgeItems(
        target,
        [notificationItemId(group.id, "invitation")],
        input.attentionThrough ?? new Date().toISOString(),
        true,
      );
    if (status === "LEFT") {
      await this.retargetMember(id, target, next.version);
      await this.departure(id, target, "LEFT");
    }
    if (input.action === "approve" || input.action === "reject")
      await this.notifications.acknowledgeItems(
        userId,
        [notificationItemId(id, "member", target)],
        input.attentionThrough ?? new Date().toISOString(),
        true,
        { kind: "group_membership_requested", revision: current.version },
      );
    await this.notify(
      this.membershipNotification(input.action, current, invitationRevoked),
      group,
      userId,
      own ? await this.groups.managerIds(group) : [target],
      input.action === "accept"
        ? [this.memberAttention(next)]
        : input.action === "approve"
          ? [
              {
                id: notificationItemId(id, "overview", undefined, "group"),
                revision: next.version,
                groupId: id,
              },
            ]
          : undefined,
    );
    return next;
  }
  private memberAttention(row: GroupMembership): NotificationItem {
    return {
      id: notificationItemId(row.groupId, "member", row.userId),
      sectionId: notificationItemId(row.groupId, "members"),
      revision: row.version,
      groupId: row.groupId,
    };
  }
  private membershipNotification(
    action: Exclude<DecideGroupMembershipInput["action"], "promote" | "demote">,
    current: GroupMembership,
    invitationRevoked: boolean,
  ): CommunityNotificationKind {
    switch (action) {
      case "accept":
        return "group_invitation_accepted";
      case "decline":
        return "group_invitation_declined";
      case "approve":
        return "group_membership_accepted";
      case "reject":
        return "group_membership_rejected";
      case "cancel":
        return current.status === "PENDING" ? "group_membership_withdrawn" : "group_member_left";
      case "remove":
        if (invitationRevoked) return "group_invitation_revoked";
        return current.status === "PENDING" ? "group_membership_rejected" : "group_member_removed";
    }
  }
  private retargetMember(groupId: string, userId: string, revision: number) {
    return this.notifications.retargetItems([
      {
        from: notificationItemId(groupId, "member", userId),
        to: {
          id: notificationItemId(groupId, "overview", undefined, "group"),
          sectionId: notificationItemId(groupId, "overview", undefined, "group"),
          revision,
          groupId,
        },
      },
    ]);
  }
  async ban(userId: string, id: string, input: BanGroupUserInput) {
    const group = await this.required(id, true);
    await this.manager(group, userId);
    if (input.userId === group.adminUserId || input.userId === userId)
      throw new CommunityError(403, "GROUP_ADMIN_CANNOT_LEAVE");
    const membership = await this.groups.membership(id, input.userId);
    if (userId !== group.adminUserId && isGroupModerator(membership))
      throw new CommunityError(403, "GROUP_MANAGER_PROTECTED");
    if (!(await this.users.findById(input.userId))) throw new CommunityError(404, "USER_NOT_FOUND");
    if (input.until !== null && Date.parse(input.until) <= Date.now())
      throw new CommunityError(400, "BAN_EXPIRY_MUST_BE_FUTURE");
    const at = new Date().toISOString();
    const previous = await this.groups.ban(id, input.userId);
    const memberAccessThrough =
      membership?.status === "ACCEPTED" ? at : previous?.memberAccessThrough;
    const row = {
      id: randomUUID(),
      groupId: id,
      userId: input.userId,
      adminUserId: userId,
      ...(memberAccessThrough ? { memberAccessThrough } : {}),
      until: input.until === null ? null : new Date(input.until).toISOString(),
      createdAt: at,
      updatedAt: at,
    };
    await this.groups.saveBan(row);
    if (membership)
      await this.groups.saveMembership({
        ...membership,
        status: "LEFT",
        role: "MEMBER",
        version: membership.version + 1,
        updatedAt: at,
      });
    await this.retargetMember(id, input.userId, (membership?.version ?? 0) + 1);
    await this.departure(id, input.userId, "BAN");
    await this.notify(
      "group_banned",
      group,
      userId,
      [input.userId],
      undefined,
      row.until ?? undefined,
    );
    return row;
  }
  async revoke(userId: string, id: string, target: string) {
    const group = await this.required(id, true);
    await this.manager(group, userId);
    const ban = await this.groups.ban(id, target);
    if (!ban || ban.revokedAt) throw new CommunityError(404, "BAN_NOT_FOUND");
    const next = {
      ...ban,
      revokedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.groups.saveBan(next);
    return next;
  }
  async members(
    userId: string,
    id: string,
    mode: "accepted" | "pending" | "banned",
    page: GroupRecordPage,
  ) {
    const group = await this.required(id);
    const membership = await this.groups.membership(id, userId),
      ban = await this.groups.ban(id, userId);
    if (!canReadGroup(group, userId, membership, ban, Date.now()))
      throw new CommunityError(404, "GROUP_NOT_FOUND");
    const capabilities = groupCapabilities(group, userId, membership, ban, Date.now());
    const admin = isGroupManagerRole(groupViewerRole(group, userId, membership));
    if (!capabilities.canViewMembers || (mode !== "accepted" && !admin))
      throw new CommunityError(403, "GROUP_MEMBER_REQUIRED");
    let firstOwner = mode === "accepted" && !page.cursor;
    if (firstOwner && page.query) {
      const owner = await this.users.findById(group.adminUserId);
      const query = page.query.toLowerCase();
      firstOwner = [owner?.name, owner?.username, owner?.email].some((value) =>
        value?.toLowerCase().includes(query),
      );
    }
    const take = page.limit - Number(firstOwner);
    const rows =
      mode === "banned"
        ? await this.groups.activeBans(id, new Date().toISOString(), page)
        : await this.groups.members(id, mode === "pending" ? "PENDING" : "ACCEPTED", {
            ...page,
            limit: Math.max(1, take),
          });
    const selected = rows.slice(0, take);
    const ids = [...selected.map((row) => row.userId), ...(firstOwner ? [group.adminUserId] : [])];
    const profiles = await this.users.findByIds(ids);
    const social = capabilities.canSocialInteract
      ? await this.relationships.memberStates(userId, ids)
      : new Map();
    const item = (target: string, row: (typeof selected)[number] | null): GroupPersonResponse => {
      const profile = profiles.find((entry) => entry.clerkId === target);
      return {
        userId: target,
        name: profile?.name ?? null,
        username: profile?.username ?? null,
        avatarUrl: profile?.avatarUrl ?? null,
        isAdmin: target === group.adminUserId,
        membership: row && "kind" in row ? row : null,
        ban: row && "until" in row ? row : null,
        ...(capabilities.canSocialInteract ? { social: social.get(target) } : {}),
      };
    };
    const items = selected.map((row) => item(row.userId, row));
    if (firstOwner) items.unshift(item(group.adminUserId, null));
    const last = selected.at(-1);
    return {
      items,
      nextCursor: rows.length > take ? (last ? `${last.createdAt}|${last.id}` : "owner") : null,
    };
  }
}
