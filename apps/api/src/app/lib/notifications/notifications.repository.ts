import type {
  CommunityNotificationKind,
  Notification,
  NotificationDto,
  NotificationItem,
  NotificationKind,
  NotificationListResponse,
  User,
} from "@board-game-organizer/schemas";
import { type ClientSession, type Db, ObjectId } from "mongodb";
import { COLLECTIONS } from "@/app/lib/db";
import { publicUserName } from "@/app/lib/users/public-user-name";
import { localizedNotificationText, notificationCopy } from "./notification-copy";
import { NotificationImages } from "./notification-images";
import { notificationRequiresResponse } from "./notification-response-protection";
import { notificationSupersessionPipeline } from "./notification-supersession";
import { notificationVisibilityFilter } from "./notification-visibility";

export type NotificationEvent =
  | {
      kind: CommunityNotificationKind;
      recipientUserId: string;
      actorUserId: string;
      resourceName: string;
      resourceHref: string;
      tableNumber?: number;
      formatVersion?: 2;
      banUntil?: string;
      proposal?: NonNullable<Notification["copy"]>["proposal"];
      details?: NonNullable<Notification["copy"]>["details"];
      groupAttentionType?: Notification["groupAttentionType"];
      gameId?: number;
      attentionItems?: NotificationItem[];
    }
  | {
      kind: "friend_request" | "friend_request_accepted" | "follow";
      recipientUserId: string;
      actorUserId: string;
    }
  | {
      kind: "group_invitation" | "group_invitation_accepted";
      recipientUserId: string;
      actorUserId: string;
      groupName: string;
      groupId: string;
      attentionItems?: NotificationItem[];
    }
  | {
      kind:
        | "match_invitation"
        | "match_invitation_accepted"
        | "match_invitation_declined"
        | "match_updated"
        | "match_created"
        | "match_replanning"
        | "match_terminated";
      recipientUserId: string;
      actorUserId: string;
      matchName: string;
      matchId: string;
    };

export { notificationCopy } from "./notification-copy";

const legacyKinds: Partial<Record<NotificationKind, NotificationKind>> = {
  group_membership_accepted: "group_membership_updated",
  group_membership_rejected: "group_membership_updated",
  group_membership_changed: "group_membership_updated",
  group_review_approved: "group_reviewed",
  group_review_rejected: "group_reviewed",
  event_date_added: "event_updated",
  event_date_removed: "event_updated",
  event_date_updated: "event_updated",
  event_location_added: "event_updated",
  event_location_removed: "event_updated",
  event_location_updated: "event_updated",
  event_planning_mode_changed: "event_updated",
  event_player_preference_changed: "event_updated",
  event_date_proposals_enabled: "event_updated",
  event_date_proposals_disabled: "event_updated",
  event_location_proposals_enabled: "event_updated",
  event_location_proposals_disabled: "event_updated",
  event_table_added: "event_updated",
  event_table_removed: "event_updated",
  table_game_added: "event_updated",
  table_game_removed: "event_updated",
  table_game_updated: "event_updated",
  table_game_proposals_enabled: "event_updated",
  table_game_proposals_disabled: "event_updated",
  table_ranking_enabled: "event_updated",
  table_ranking_disabled: "event_updated",
  table_player_count_changed: "event_updated",
  table_invitation_accepted: "event_booking_confirmed",
  table_invitation_declined: "event_booking_removed",
};

const legacyProposalKinds: Partial<Record<NotificationKind, NotificationKind>> = {
  event_date_proposal_created: "event_proposal_created",
  event_date_proposal_accepted: "event_proposal_accepted",
  event_date_proposal_rejected: "event_proposal_rejected",
  event_location_proposal_created: "event_proposal_created",
  event_location_proposal_accepted: "event_proposal_accepted",
  event_location_proposal_rejected: "event_proposal_rejected",
  table_game_proposal_created: "event_proposal_created",
  table_game_proposal_accepted: "event_proposal_accepted",
  table_game_proposal_rejected: "event_proposal_rejected",
};

const updatedKinds: Partial<Record<NotificationKind, NotificationKind>> = {
  friend_invitation_accepted: "friend_request_accepted",
  group_moderator_promoted: "group_membership_changed",
  group_member_demoted: "group_membership_changed",
  group_member_left: "group_membership_changed",
  group_membership_withdrawn: "group_membership_changed",
  group_member_removed: "group_membership_changed",
  group_invitation_declined: "group_membership_rejected",
  group_invitation_revoked: "group_membership_rejected",
  group_deleted: "group_banned",
  group_changes_rejected: "group_review_rejected",
  event_group_published: "event_published",
  event_booking_deadline_changed: "event_updated",
  event_participation_removed: "event_booking_removed",
  event_booking_access_lost: "event_booking_removed",
  table_booking_removed: "event_booking_removed",
  table_invitation_revoked: "event_booking_removed",
  table_seat_assigned: "event_booking_confirmed",
  table_seat_waitlisted: "event_booking_confirmed",
  table_demonstrator_assigned: "event_demonstrator",
  table_demonstrator_removed: "event_demonstrator",
  table_start_time_changed: "event_updated",
  event_results_available: "event_terminated",
  event_reminder: "event_confirmed",
};

type NotificationKindsVersion = "2" | "3" | "4";

function toDto(
  notification: Notification,
  locale?: "en" | "it",
  kinds?: NotificationKindsVersion,
): NotificationDto {
  const kind =
    kinds === "4" ? notification.kind : (updatedKinds[notification.kind] ?? notification.kind);
  const legacyProposal = kinds === "3" || kinds === "4" ? undefined : legacyProposalKinds[kind];
  return {
    id: notification._id.toHexString(),
    kind: legacyProposal ?? (kinds ? kind : (legacyKinds[kind] ?? kind)),
    ...localizedNotificationText(notification, locale),
    href: notification.href,
    ...(notification.groupAttentionType
      ? { groupAttentionType: notification.groupAttentionType }
      : {}),
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
    ...(notification.attentionItems
      ? {
          attentionItems: notification.attentionItems.map((item) => ({
            id: legacyProposal === "event_proposal_created" ? (item.sectionId ?? item.id) : item.id,
            revision: item.revision,
            ...(item.sectionId ? { sectionId: item.sectionId } : {}),
            ...(item.changedAt ? { changedAt: item.changedAt.toISOString() } : {}),
            readAt: (notification.readAt ?? item.readAt)?.toISOString() ?? null,
          })),
        }
      : {}),
  };
}

export class NotificationsRepository {
  constructor(
    private db: Db,
    private session?: ClientSession,
    private createdIds?: ObjectId[],
  ) {}

  private get opts() {
    return this.session ? { session: this.session } : {};
  }

  async notify(event: NotificationEvent) {
    return (await this.notifyMany([event]))[0] ?? null;
  }

  /** Resolve older pending invitations only when the persisted notice names one sender. */
  async findTableInviter(recipientUserId: string, href: string, from: string) {
    const actors = await this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .distinct(
        "actorUserId",
        { kind: "table_invitation", recipientUserId, href, createdAt: { $gte: new Date(from) } },
        this.opts,
      );
    return actors.length === 1 ? actors[0] : undefined;
  }

  async notifyMany(events: NotificationEvent[]) {
    if (events.length === 0) return [];
    const userIds = [
      ...new Set(events.flatMap((event) => [event.recipientUserId, event.actorUserId])),
    ];
    const users = await this.db
      .collection<User>(COLLECTIONS.USERS)
      .find({ clerkId: { $in: userIds } }, this.opts)
      .toArray();
    const usersById = new Map(users.map((user) => [user.clerkId, user]));
    const createdAt = new Date();
    const rows = events.flatMap((event) => {
      const recipient = usersById.get(event.recipientUserId);
      const actor = usersById.get(event.actorUserId);
      if (!recipient || !actor) return [];
      const actorName =
        "resourceName" in event ? actor.username || publicUserName(actor, "BGO") : actor.name;
      const resourceName =
        "resourceName" in event
          ? event.resourceName
          : "matchName" in event
            ? event.matchName
            : "groupName" in event
              ? event.groupName
              : undefined;
      return [
        {
          recipientUserId: event.recipientUserId,
          actorUserId: event.actorUserId,
          kind: event.kind,
          copy: {
            actorName,
            ...(resourceName === undefined ? {} : { resourceName }),
            ...("tableNumber" in event && event.tableNumber !== undefined
              ? { tableNumber: event.tableNumber }
              : {}),
            ...("formatVersion" in event && event.formatVersion
              ? { formatVersion: event.formatVersion }
              : {}),
            ...("banUntil" in event && event.banUntil ? { banUntil: event.banUntil } : {}),
            ...("proposal" in event && event.proposal ? { proposal: event.proposal } : {}),
            ...("details" in event && event.details ? { details: event.details } : {}),
          },
          ...notificationCopy(event.kind, recipient.preferredLanguage, actorName, resourceName),
          ...("resourceHref" in event
            ? { href: event.resourceHref }
            : "matchId" in event
              ? { href: `/matches/${event.matchId}` }
              : "groupId" in event
                ? { href: `/groups/${event.groupId}` }
                : {}),
          ...("attentionItems" in event && event.attentionItems?.length
            ? {
                attentionItems: event.attentionItems.map((item) => ({
                  ...item,
                  changedAt: createdAt,
                })),
              }
            : {}),
          ...("groupAttentionType" in event && event.groupAttentionType
            ? { groupAttentionType: event.groupAttentionType }
            : {}),
          ...("gameId" in event && event.gameId !== undefined ? { gameId: event.gameId } : {}),
          createdAt,
        } as Notification,
      ];
    });
    if (rows.length === 0) return [];
    for (const row of rows) {
      const recipient = usersById.get(row.recipientUserId);
      if (recipient)
        Object.assign(row, localizedNotificationText(row, recipient.preferredLanguage));
    }
    const collection = this.db.collection<Notification>(COLLECTIONS.NOTIFICATIONS);
    const result = await collection.insertMany(rows, this.opts);
    const invited = rows
      .filter(({ kind }) => kind === "table_invitation")
      .map(({ recipientUserId, href }) => ({
        recipientUserId,
        href: href.split("/tables/")[0],
      }));
    if (invited.length)
      await collection.updateMany(
        {
          kind: "event_group_published",
          readAt: { $exists: false },
          $or: invited,
        },
        { $set: { readAt: createdAt } },
        this.opts,
      );
    const insertedIds = Object.values(result.insertedIds);
    this.createdIds?.push(...insertedIds);
    return insertedIds;
  }

  async list(
    recipientUserId: string,
    limit: number,
    cursor?: string,
    locale?: "en" | "it",
    kinds?: NotificationKindsVersion,
  ): Promise<NotificationListResponse> {
    const asOf = new Date().toISOString();
    let cursorFilter = {};
    if (cursor) {
      const cursorId = new ObjectId(cursor);
      const cursorRow = await this.db
        .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
        .findOne(
          { $and: [{ _id: cursorId, recipientUserId }, notificationVisibilityFilter()] },
          this.opts,
        );
      if (!cursorRow) return { notifications: [], unreadCount: 0, nextCursor: null };
      cursorFilter = {
        $or: [
          { createdAt: { $lt: cursorRow.createdAt } },
          { createdAt: cursorRow.createdAt, _id: { $lt: cursorId } },
        ],
      };
    }

    const rows = await this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .aggregate<Notification>(
        [
          {
            $match: {
              $and: [{ recipientUserId, ...cursorFilter }, notificationVisibilityFilter()],
            },
          },
          { $sort: { createdAt: -1, _id: -1 } },
          { $limit: limit + 1 },
          ...notificationSupersessionPipeline(asOf),
        ],
        this.opts,
      )
      .toArray();
    const [count] = await this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .aggregate<{ count: number }>(
        [
          {
            $match: {
              $and: [
                { recipientUserId, readAt: { $exists: false } },
                notificationVisibilityFilter(),
              ],
            },
          },
          ...notificationSupersessionPipeline(asOf),
          { $match: { readAt: { $exists: false } } },
          { $count: "count" },
        ],
        this.opts,
      )
      .toArray();
    const unreadCount = count?.count ?? 0;
    const hasMore = rows.length > limit;
    const notifications = rows.slice(0, limit);
    return {
      notifications: await this.withResponseProtection(notifications, locale, kinds),
      unreadCount,
      nextCursor: hasMore ? (notifications.at(-1)?._id.toHexString() ?? null) : null,
    };
  }

  private async withResponseProtection(
    rows: Notification[],
    locale?: "en" | "it",
    kinds?: NotificationKindsVersion,
  ) {
    const result: NotificationDto[] = [];
    const images = kinds === "4" ? new NotificationImages(this.db, this.session) : undefined;
    for (const row of rows) {
      const image = await images?.read(row);
      result.push({
        ...toDto(row, locale, kinds),
        ...(image ? { image } : {}),
        requiresResponse:
          !row.readAt &&
          row.kind !== "table_invitation" &&
          (await notificationRequiresResponse(this.db, row, this.session)),
      });
    }
    return result;
  }

  async retargetItems(replacements: readonly { from: string; to: NotificationItem }[]) {
    if (!replacements.length) return;
    await this.db.collection<Notification>(COLLECTIONS.NOTIFICATIONS).updateMany(
      {
        readAt: { $exists: false },
        "attentionItems.id": { $in: replacements.map((row) => row.from) },
      },
      [
        {
          $set: {
            attentionItems: {
              $map: {
                input: "$attentionItems",
                as: "item",
                in: {
                  $let: {
                    vars: {
                      replacement: {
                        $arrayElemAt: [
                          {
                            $filter: {
                              input: { $literal: replacements },
                              as: "value",
                              cond: { $eq: ["$$value.from", "$$item.id"] },
                            },
                          },
                          0,
                        ],
                      },
                    },
                    in: {
                      $cond: [
                        { $ne: [{ $ifNull: ["$$replacement", null] }, null] },
                        {
                          $mergeObjects: ["$$item", "$$replacement.to", { changedAt: new Date() }],
                        },
                        "$$item",
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      ],
      this.opts,
    );
  }

  /** Decision acknowledgements explicitly opt in; informational reads cannot consume required responses. */
  async acknowledgeItems(
    recipientUserId: string,
    itemIds: readonly string[],
    through: string,
    decision = false,
    source?: { kind: NotificationKind; revision: number },
  ) {
    const cutoff = new Date(Math.min(Date.parse(through), Date.now()));
    let legacyRead = 0;
    const members: Record<string, unknown>[] = [];
    for (const id of itemIds) {
      const [resource, groupId, field, userId] = JSON.parse(id) as string[];
      if (resource === "group" && field === "members") {
        // ponytail: stream historical notices; aggregate eligible IDs if bulk section reads become hot.
        const cursor = this.db
          .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
          .find(
            {
              recipientUserId,
              kind: { $in: ["group_membership_updated", "group_invitation_accepted"] },
              href: `/groups/${groupId}`,
              actorUserId: { $regex: "^[A-Za-z0-9_-]+$" },
              attentionItems: { $exists: false },
              readAt: { $exists: false },
              createdAt: { $lte: cutoff },
            },
            this.opts,
          )
          .project({ _id: 1, actorUserId: 1, createdAt: 1 });
        for await (const note of cursor) {
          const membership = await this.db
            .collection(COLLECTIONS.GROUP_MEMBERSHIPS)
            .findOne({ groupId, userId: note.actorUserId, status: "ACCEPTED" }, this.opts);
          if (
            !membership?.updatedAt ||
            !Number.isFinite(Date.parse(membership.updatedAt)) ||
            new Date(membership.updatedAt) > note.createdAt
          )
            continue;
          const result = await this.db
            .collection(COLLECTIONS.NOTIFICATIONS)
            .updateOne(
              { _id: note._id, recipientUserId, readAt: { $exists: false } },
              { $set: { readAt: new Date() } },
              this.opts,
            );
          legacyRead += result.modifiedCount;
        }
      }
      if (resource !== "group" || field !== "member") continue;
      const membership = await this.db
        .collection(COLLECTIONS.GROUP_MEMBERSHIPS)
        .findOne({ groupId, userId, status: "ACCEPTED" }, this.opts);
      if (!membership?.updatedAt || !Number.isFinite(Date.parse(membership.updatedAt))) continue;
      members.push({
        kind: { $in: ["group_membership_updated", "group_invitation_accepted"] },
        href: `/groups/${groupId}`,
        actorUserId: userId,
        attentionItems: { $exists: false },
        createdAt: { $gte: new Date(membership.updatedAt) },
      });
    }
    const invitations = itemIds.flatMap((id) => {
      const [resource, scope, field] = JSON.parse(id) as [string, string, string];
      if (field !== "invitation") return [];
      return [
        {
          kind:
            resource === "group" ? ("group_invitation" as const) : ("table_invitation" as const),
          href:
            resource === "group"
              ? `/groups/${scope}`
              : { $regex: `^/events/[0-9a-f-]{36}/tables/${scope}$`, $options: "i" },
          attentionItems: { $exists: false as const },
        },
      ];
    });
    const result = await this.db.collection<Notification>(COLLECTIONS.NOTIFICATIONS).updateMany(
      {
        $and: [notificationVisibilityFilter()],
        ...(source ? { kind: source.kind } : {}),
        recipientUserId,
        ...(!decision
          ? {
              kind: {
                $nin: [
                  "group_invitation",
                  "table_invitation",
                  "group_membership_requested",
                  "group_review_requested",
                  "event_agreement_ready",
                  "event_proposal_created",
                ],
              },
            }
          : {}),
        readAt: { $exists: false },
        createdAt: { $lte: cutoff },
        $or: [
          {
            attentionItems: {
              $elemMatch: {
                $or: [{ id: { $in: [...itemIds] } }, { sectionId: { $in: [...itemIds] } }],
                readAt: { $exists: false },
                ...(source ? { revision: source.revision } : {}),
              },
            },
          },
          ...invitations,
          ...members,
        ],
      },
      [
        {
          $set: {
            attentionItems: {
              $map: {
                input: { $ifNull: ["$attentionItems", []] },
                as: "item",
                in: {
                  $cond: [
                    {
                      $and: [
                        {
                          $or: [
                            { $in: ["$$item.id", [...itemIds]] },
                            { $in: [{ $ifNull: ["$$item.sectionId", null] }, [...itemIds]] },
                          ],
                        },
                        {
                          $lte: [{ $ifNull: ["$$item.changedAt", "$createdAt"] }, cutoff],
                        },
                        ...(source ? [{ $eq: ["$$item.revision", source.revision] }] : []),
                      ],
                    },
                    { $mergeObjects: ["$$item", { readAt: "$$NOW" }] },
                    "$$item",
                  ],
                },
              },
            },
          },
        },
        {
          $set: {
            readAt: {
              $cond: [
                {
                  $allElementsTrue: {
                    $map: {
                      input: "$attentionItems",
                      as: "item",
                      in: { $ne: [{ $ifNull: ["$$item.readAt", null] }, null] },
                    },
                  },
                },
                "$$NOW",
                "$$REMOVE",
              ],
            },
          },
        },
      ],
      this.opts,
    );
    return { ...result, modifiedCount: result.modifiedCount + legacyRead };
  }

  async markRead(recipientUserId: string, notificationId: string) {
    const filter = {
      _id: new ObjectId(notificationId),
      recipientUserId,
      readAt: { $exists: false },
    };
    const note = await this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .findOne({ $and: [filter, notificationVisibilityFilter()] }, this.opts);
    if (
      !note ||
      (note.kind !== "group_invitation" &&
        note.kind !== "table_invitation" &&
        (await notificationRequiresResponse(this.db, note, this.session)))
    )
      return { modifiedCount: 0 };
    return this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .updateOne(filter, { $set: { readAt: new Date() } }, this.opts);
  }

  async markAllRead(recipientUserId: string) {
    let modifiedCount = 0;
    const cursor = this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .find(
        { $and: [{ recipientUserId, readAt: { $exists: false } }, notificationVisibilityFilter()] },
        this.opts,
      )
      .batchSize(100);
    for await (const note of cursor) {
      const result = await this.markRead(recipientUserId, note._id.toHexString());
      modifiedCount += result.modifiedCount;
    }
    return { modifiedCount };
  }

  private async retainSupersededReads(recipientUserId: string) {
    const asOf = new Date().toISOString();
    const rows = this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .aggregate<Notification & { _storedItems?: NotificationItem[] }>(
        [
          { $match: { recipientUserId, readAt: { $exists: false } } },
          { $set: { _storedItems: "$attentionItems" } },
          ...notificationSupersessionPipeline(asOf),
        ],
        this.opts,
      );
    for await (const row of rows) {
      if (!row.readAt && JSON.stringify(row.attentionItems) === JSON.stringify(row._storedItems))
        continue;
      // Compare the captured full item set so a concurrent retarget can never be consumed.
      await this.db.collection<Notification>(COLLECTIONS.NOTIFICATIONS).updateOne(
        {
          _id: row._id,
          recipientUserId,
          readAt: { $exists: false },
          attentionItems: row._storedItems ?? { $exists: false },
        },
        {
          $set: {
            ...(row.readAt ? { readAt: row.readAt } : {}),
            ...(row.attentionItems ? { attentionItems: row.attentionItems } : {}),
          },
        },
        this.opts,
      );
    }
  }

  async deleteOne(recipientUserId: string, notificationId: string) {
    // Deleting the winner must not revive unread duplicates from the retained inbox history.
    await this.retainSupersededReads(recipientUserId);
    return this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .deleteOne({ _id: new ObjectId(notificationId), recipientUserId }, this.opts);
  }

  deleteAll(recipientUserId: string) {
    return this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .deleteMany({ recipientUserId }, this.opts);
  }

  async deleteForUser(userId: string) {
    const recipients = this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .aggregate<{ _id: string }>(
        [
          { $match: { actorUserId: userId, recipientUserId: { $ne: userId } } },
          { $group: { _id: "$recipientUserId" } },
        ],
        this.opts,
      );
    // Other inboxes retain superseded reads when this actor's winning notice disappears.
    for await (const recipient of recipients) await this.retainSupersededReads(recipient._id);
    await this.db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .deleteMany({ $or: [{ recipientUserId: userId }, { actorUserId: userId }] }, this.opts);
    await this.db.collection(COLLECTIONS.PUSH_SUBSCRIPTIONS).deleteMany({ userId }, this.opts);
  }
}
