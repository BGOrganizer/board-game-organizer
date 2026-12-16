import { createHash, randomUUID } from "node:crypto";
import type {
  AddTableGuestInput,
  ChangeEventStateInput,
  ChangeEventVoteInput,
  CommunityNotificationKind,
  CreatePlannedEventInput,
  DecideTableRegistrationInput,
  DeletedPlannedEventResponse,
  DeletePlannedRecordInput,
  EditPlannedEventInput,
  EventParticipantResponse,
  EventParticipantsResponse,
  EventProposal,
  EventProposalPayload,
  EventProposalResponse,
  EventProposalsResponse,
  EventRecord,
  EventSocialUser,
  EventVote,
  EventVoter,
  FinalizeEventInput,
  FinalizeSavedEventInput,
  GroupRecord,
  JoinTableInput,
  Notification,
  NotificationItem,
  OptionVoteVoters,
  PlannedEventResponse,
  PlannedTableInput,
  PlannedTableResponse,
  ReviewEventProposalInput,
  ReviewEventProposalResponse,
  SaveTableGuestVotesInput,
  SaveTableResultInput,
  SubmitEventProposalInput,
  TableGuestVotes,
  TableInviteeResponse,
  TableLeaderboardResponse,
  TableRecord,
  TableRegistration,
  TableResultsInput,
  TableSeatOrderInput,
  TableSeatOrderSnapshot,
  TableSeatResponse,
  User,
  VoteVoter,
} from "@board-game-organizer/schemas";
import {
  isGuestParticipantId,
  MAX_EVENT_OPTIONS,
  notificationImageSchema,
  notificationItemId,
} from "@board-game-organizer/schemas";
import {
  allocateReservedPlaces,
  banPreservesFrozenEvent,
  calculateEventAgreement,
  type EventAgreement,
  type EventAgreementInput,
  eventAvailabilityVoteIsAllowed,
  eventDateWall,
  eventEditNotifications,
  eventGameDuration,
  eventJoinAvailabilityIsComplete,
  eventLocalDateTime,
  eventLocalToIso,
  eventOptionsRequireVote,
  eventOptionVotesAreComplete,
  eventProposalEdit,
  eventRecordCapabilities,
  eventRecordSchedulePreview,
  eventRecordVisibility,
  eventVoteCounts,
  eventVotingChoices,
  gamePlayerBounds,
  groupBanIsActive,
  hasOtherAcceptedTable,
  hasPublicTableConflict,
  isFrozenTableParticipant,
  isGroupModerator,
  normalizeMatchScore,
  personalTableSection,
  plannedTableInterval,
  planningSeatCapacity,
  projectReservedPlaces,
  publicBookingIsClosed,
  rankMatchResults,
  removedNotificationItems,
  reservedSeatIndex,
  tableEditNotifications,
  tableRegistrationPosition,
} from "@board-game-organizer/shared";
import { MongoServerError } from "mongodb";
import { CommunityError } from "../community.error";
import type { RelationshipRepository } from "../contacts/relationship.repository";
import type { BoardGamesRepository } from "../games/boardGames.repository";
import type { GroupRecordsRepository } from "../groups/group-records.repository";
import { verifyCommunityLocation } from "../locations/community-location";
import { locationTimeZone } from "../locations/location-time-zone";
import type {
  NotificationEvent,
  NotificationsRepository,
} from "../notifications/notifications.repository";
import type { RatingsRepository } from "../ratings/ratings.repository";
import { publicUserName } from "../users/public-user-name";
import type { UsersRepository } from "../users/users.repository";
import { eventCardSummary, tableCardSummary } from "./event-card-summary";
import { eventNotificationDetails, tableNotificationDetails } from "./event-notification-details";
import { personalEventProjection, personalTableProjection } from "./event-personal-projection";
import {
  type EventRecordPage,
  type EventRecordsRepository,
  type PersonalTablePage,
  personalTableCursor,
  visibleTableRegistration,
} from "./event-records.repository";
import { sharedEventResults, sharedTableResults } from "./event-results-projection";
import { eventWallStorageConfigured } from "./event-wall-storage";
import { confirmedTableGameId, tableTitleProjection } from "./table-title";

type NoticeCopy = Pick<NonNullable<Notification["copy"]>, "proposal" | "details"> & {
  gameId?: number;
  resourceHref?: string;
};

function optionsWereReplaced<T extends string | number>(previous: T[], current: T[]) {
  return (
    previous.some((id) => !current.includes(id)) && current.some((id) => !previous.includes(id))
  );
}

function ballotNeedsVote(
  options: readonly { id: string }[],
  votes: Readonly<Record<string, EventVote>>,
  requireSingle: boolean | undefined,
) {
  return !eventOptionVotesAreComplete(
    options,
    eventVotingChoices(options, votes, requireSingle),
    requireSingle,
  );
}

function voterRole(
  userId: string,
  adminId: string,
  managers: ReadonlySet<string>,
  demonstrators: ReadonlySet<string>,
  seated: ReadonlySet<string>,
): NonNullable<VoteVoter["role"]> {
  if (isGuestParticipantId(userId)) return "guest";
  if (managers.has(userId)) return userId === adminId ? "admin" : "moderator";
  if (demonstrators.has(userId)) return "demonstrator";
  return seated.has(userId) ? "acceptedParticipant" : "waitingParticipant";
}

function namedOptionVotes(
  ids: readonly string[],
  voters: readonly (Pick<VoteVoter, "userId" | "guestName"> & {
    role: NonNullable<VoteVoter["role"]>;
    votes: Record<string, EventVote>;
  })[],
  profiles: ReadonlyMap<string, User>,
): Record<string, OptionVoteVoters> {
  return Object.fromEntries(
    ids.map((id) => {
      const groups: OptionVoteVoters = { YES: [], IF_NEEDED: [], NO: [] };
      for (const { userId, guestName, role, votes } of voters) {
        const vote = votes[id];
        if (vote !== "YES" && vote !== "IF_NEEDED" && vote !== "NO") continue;
        const profile = profiles.get(userId);
        groups[vote].push({
          userId,
          ...(guestName ? { guestName } : {}),
          role,
          name: guestName ?? (publicUserName(profile) || null),
          username: profile?.username ?? null,
          avatarUrl: profile?.avatarUrl ?? null,
        });
      }
      return [id, groups];
    }),
  );
}

export class EventRecordsService {
  constructor(
    private events: EventRecordsRepository,
    private groups: GroupRecordsRepository,
    private games: BoardGamesRepository,
    private users: UsersRepository,
    private relationships: RelationshipRepository,
    private notifications: NotificationsRepository,
    private ratings: RatingsRepository,
  ) {}
  private async confirmedGameNames(event: EventRecord, tables: readonly TableRecord[]) {
    const gameIds = new Set<number>();
    for (const table of tables) {
      const gameId = confirmedTableGameId(event.status, table);
      if (gameId !== undefined) gameIds.add(gameId);
    }
    const games = gameIds.size ? await this.games.namesByIds([...gameIds]) : [];
    return new Map(games.map((game) => [game.id, game.name]));
  }
  private async group(id: string, lock = false) {
    const group = lock ? await this.groups.lock(id) : await this.groups.find(id);
    if (!group?.approved) throw new CommunityError(404, "GROUP_NOT_FOUND");
    return group;
  }
  private async member(group: GroupRecord, userId: string) {
    if (groupBanIsActive(await this.groups.ban(group.id, userId), Date.now()))
      throw new CommunityError(403, "GROUP_BANNED");
    if (
      group.adminUserId !== userId &&
      (await this.groups.membership(group.id, userId))?.status !== "ACCEPTED"
    )
      throw new CommunityError(403, "GROUP_MEMBER_REQUIRED");
  }
  private async manager(event: EventRecord, group: GroupRecord | null, userId: string) {
    if (!group) return event.adminUserId === userId;
    if (groupBanIsActive(await this.groups.ban(group.id, userId), Date.now())) return false;
    return (
      group.adminUserId === userId ||
      isGroupModerator(await this.groups.membership(group.id, userId))
    );
  }
  private async resultFriend(event: EventRecord, userId: string) {
    if (
      !event.groupId ||
      event.status !== "TERMINATED" ||
      !event.confirmed ||
      !event.shareResultsWithFriends
    )
      return false;
    if (await this.relationships.isBlocked(userId, event.adminUserId)) return false;
    const tables = await this.events.allTables(event.id);
    const players = new Set(
      tables.filter((table) => table.results).flatMap((table) => table.confirmed?.playerIds ?? []),
    );
    for (const player of players) {
      if (isGuestParticipantId(player)) continue;
      if (player === userId) return true;
      if (
        !(await this.relationships.isBlocked(userId, player)) &&
        (await this.relationships.isFriend(userId, player))
      )
        return true;
    }
    return false;
  }
  private async context(
    userId: string,
    id: string,
    lock = false,
    admin = false,
    publicRead = false,
    publicEnrollment = false,
  ) {
    const initial = await this.events.find(id);
    if (!initial || !["PLANNING", "CONFIRMED", "TERMINATED"].includes(initial.status))
      throw new CommunityError(404, "EVENT_NOT_FOUND");
    const group = initial.groupId ? await this.group(initial.groupId, lock) : null;
    const event = lock ? await this.events.lock(id) : initial;
    if (!event) throw new CommunityError(404, "EVENT_NOT_FOUND");
    const own = await this.events.userRegistrations(id, userId);
    let readOnly = false,
      sharedResultsOnly = false,
      outsideGroup = false,
      personalOnly = false;
    if (group) {
      const ban = await this.groups.ban(group.id, userId);
      const member =
        group.adminUserId === userId ||
        (await this.groups.membership(group.id, userId))?.status === "ACCEPTED";
      const banned = groupBanIsActive(ban, Date.now());
      if ((banned || !member) && banPreservesFrozenEvent(event, group.type, ban))
        personalOnly = (await this.events.allTables(id)).some((table) =>
          isFrozenTableParticipant(table, userId),
        );
      if (banned && (!personalOnly || lock || admin)) throw new CommunityError(403, "GROUP_BANNED");
      if (personalOnly) {
        if (lock || admin) throw new CommunityError(403, "GROUP_MEMBER_REQUIRED");
        if (await this.relationships.isBlocked(userId, event.adminUserId))
          throw new CommunityError(404, "EVENT_NOT_FOUND");
        readOnly = true;
        outsideGroup = true;
      }
      if (!member && !personalOnly) {
        outsideGroup = true;
        if (await this.relationships.isBlocked(userId, event.adminUserId))
          throw new CommunityError(404, "EVENT_NOT_FOUND");
        const participant = own.some((row) => row.status === "ACCEPTED");
        if (
          eventRecordVisibility(event, group.type) === "PUBLIC" &&
          (publicRead || publicEnrollment || participant)
        )
          readOnly = !participant;
        else if (publicRead && (await this.resultFriend(event, userId))) {
          readOnly = true;
          sharedResultsOnly = true;
        } else throw new CommunityError(403, "GROUP_MEMBER_REQUIRED");
      }
    }
    if (admin && !(await this.manager(event, group, userId)))
      throw new CommunityError(403, "EVENT_ADMIN_REQUIRED");
    if (
      !group &&
      event.adminUserId !== userId &&
      ((!own.length &&
        !(
          publicRead &&
          (await this.events.hasSocialAssignment(id, userId, event.status !== "PLANNING"))
        )) ||
        (await this.relationships.isBlocked(userId, event.adminUserId)))
    )
      throw new CommunityError(404, "EVENT_NOT_FOUND");
    return { event, group, own, readOnly, sharedResultsOnly, outsideGroup, personalOnly };
  }
  async socialAudience(userId: string, id: string, lock = false) {
    const { event, group, own, personalOnly, sharedResultsOnly } = await this.context(
      userId,
      id,
      lock,
      false,
      true,
    );
    let role: EventSocialUser["role"] | null = null;
    if (
      !personalOnly &&
      !sharedResultsOnly &&
      !(await this.relationships.isBlocked(userId, group?.adminUserId ?? event.adminUserId))
    ) {
      const canManage = await this.manager(event, group, userId);
      const tables = canManage ? [] : await this.events.allTables(id);
      role = this.socialRole(event, group, userId, own, tables, canManage);
    }
    return this.socialCapabilities(event, role);
  }
  private socialRole(
    event: EventRecord,
    group: GroupRecord | null,
    userId: string,
    own: readonly TableRegistration[],
    tables: readonly TableRecord[],
    canManage: boolean,
  ): EventSocialUser["role"] | null {
    if (canManage)
      return (group?.adminUserId ?? event.adminUserId) === userId ? "admin" : "moderator";
    const acceptedTables = new Set(
      own.filter((row) => row.status === "ACCEPTED").map((row) => row.tableId),
    );
    if (
      tables.some(
        (table) => acceptedTables.has(table.id) || table.confirmed?.playerIds.includes(userId),
      )
    )
      return "participant";
    return tables.some(
      (table) =>
        table.demonstratorUserId === userId &&
        (event.status === "PLANNING" || Boolean(table.confirmed)),
    )
      ? "demonstrator"
      : null;
  }
  private socialCapabilities(event: EventRecord, role: EventSocialUser["role"] | null) {
    const canReadWall = role !== null && event.status !== "PLANNING";
    return {
      role,
      canReadWall,
      canPost: canReadWall && (role === "admin" || role === "moderator"),
    };
  }
  /** Feed reads share the exact detail authorization, without expensive detail projections. */
  async activityResource(userId: string, eventId: string, tableId?: string, feed = false) {
    const { event, group, sharedResultsOnly, personalOnly } = await this.context(
      userId,
      eventId,
      false,
      false,
      true,
    );
    // Frozen personal detail is not authority to inspect other users' activity receipts.
    if (feed && personalOnly) throw new CommunityError(404, "EVENT_NOT_FOUND");
    const privateFeed =
      feed && eventRecordVisibility(event, group?.type ?? null) === "PRIVATE" && Boolean(group);
    if (privateFeed && !(await this.resultFriend(event, userId)))
      throw new CommunityError(404, "EVENT_NOT_FOUND");
    if (!tableId)
      return {
        name: event.name,
        href: `/events/${eventId}`,
        ...(privateFeed || sharedResultsOnly
          ? { sharedResultsOnly: true }
          : event.groupId && !personalOnly
            ? { groupId: event.groupId }
            : {}),
      };
    const table = await this.events.table(tableId);
    if (
      !table ||
      table.eventId !== eventId ||
      ((privateFeed || sharedResultsOnly) && (!table.confirmed || !table.results)) ||
      (personalOnly && !isFrozenTableParticipant(table, userId))
    )
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    const gameId = confirmedTableGameId(event.status, table);
    const gameName =
      gameId === undefined ? undefined : (await this.games.namesByIds([gameId]))[0]?.name;
    return {
      name: tableTitleProjection(table.order, gameName).name,
      ...(!gameName ? { tableOrder: table.order } : {}),
      eventContext: event.name,
      href: `/events/${eventId}/tables/${tableId}`,
      ...(privateFeed || sharedResultsOnly
        ? { sharedResultsOnly: true }
        : event.groupId && !personalOnly
          ? { groupId: event.groupId }
          : {}),
    };
  }
  private open(event: EventRecord, group: GroupRecord | null, enforceCutoff = false) {
    if (event.status !== "PLANNING") throw new CommunityError(409, "EVENT_NOT_PLANNING");
    if (enforceCutoff && publicBookingIsClosed(event, group?.type ?? null, Date.now()))
      throw new CommunityError(409, "EVENT_BOOKING_CLOSED");
  }
  private notificationEvents(
    kind: CommunityNotificationKind,
    event: EventRecord,
    actor: string,
    recipients: string[],
    tableId?: string,
    attentionItems?: NotificationItem[],
    tableNumber?: number,
    copy?: NoticeCopy,
  ): NotificationEvent[] {
    return [...new Set(recipients.filter((id) => !isGuestParticipantId(id)))].map(
      (recipientUserId) => ({
        kind,
        formatVersion: 2,
        actorUserId: actor,
        recipientUserId,
        resourceName: event.name,
        ...(tableNumber === undefined ? {} : { tableNumber }),
        ...copy,
        resourceHref:
          copy?.resourceHref ??
          (tableId ? `/events/${event.id}/tables/${tableId}` : `/events/${event.id}`),
        ...(attentionItems?.length
          ? { attentionItems }
          : kind === "table_invitation" && tableId
            ? {
                attentionItems: [
                  {
                    id: notificationItemId(tableId, "invitation", undefined, "table"),
                    revision: event.version,
                    eventId: event.id,
                    ...(event.groupId ? { groupId: event.groupId } : {}),
                    tableIds: [tableId],
                  },
                ],
              }
            : {}),
      }),
    );
  }
  private async notify(...params: Parameters<EventRecordsService["notificationEvents"]>) {
    const notices = this.notificationEvents(...params);
    if (notices.length) await this.notifications.notifyMany(notices);
  }
  private notifyTable(
    kind: CommunityNotificationKind,
    event: EventRecord,
    table: TableRecord,
    actor: string,
    recipients: string[],
    items?: NotificationItem[],
    copy?: NoticeCopy,
  ) {
    return this.notify(kind, event, actor, recipients, table.id, items, table.order + 1, copy);
  }
  private async notificationAudience(
    event: EventRecord,
    group: GroupRecord | null,
    actor: string,
    tables?: readonly TableRecord[],
    registrations?: readonly TableRegistration[],
    includeInvitations = false,
  ) {
    const managers = group ? await this.groups.managerIds(group) : [event.adminUserId];
    const roster = registrations ?? (await this.events.allRegistrations(event.id));
    const eventTables = tables ?? (await this.events.allTables(event.id));
    return [
      ...new Set([
        ...managers,
        ...roster
          .filter(
            (row) =>
              row.status === "ACCEPTED" ||
              (includeInvitations && row.kind === "INVITATION" && row.status === "PENDING"),
          )
          .map((row) => row.userId),
        ...eventTables.flatMap((table) =>
          table.demonstratorUserId ? [table.demonstratorUserId] : [],
        ),
      ]),
    ].filter((id) => id !== actor && !isGuestParticipantId(id));
  }
  private async notifyBooking(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    userId: string,
    inviters: string[],
  ) {
    const items = [this.participantNoticeItem(event, table, userId)];
    await this.notifyTable(
      "event_booking_confirmed",
      event,
      table,
      userId,
      await this.tableNotificationAudience(event, group, table, userId),
      items,
    );
    if (inviters.length)
      await this.notifyTable("table_invitation_accepted", event, table, userId, inviters, items);
  }
  private participantNoticeItem(
    event: EventRecord,
    table: TableRecord,
    userId: string,
  ): NotificationItem {
    return {
      id: notificationItemId(table.id, "participant", userId, "table"),
      revision: event.version,
      eventId: event.id,
      ...(event.groupId ? { groupId: event.groupId } : {}),
      tableIds: [table.id],
    };
  }
  private async notifyBookingWithdrawal(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    userId: string,
  ) {
    await this.notifyTable(
      "event_booking_removed",
      event,
      table,
      userId,
      await this.tableNotificationAudience(event, group, table, userId),
    );
  }
  private async tableNotificationAudience(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    actor: string,
    acceptedUserIds?: string[],
  ) {
    const managers = group ? await this.groups.managerIds(group) : [event.adminUserId];
    const users = acceptedUserIds ?? (await this.events.acceptedTableUsers(table.id));
    return [
      ...new Set([
        ...managers,
        ...users,
        ...(table.demonstratorUserId ? [table.demonstratorUserId] : []),
      ]),
    ].filter((id) => id !== actor && !isGuestParticipantId(id));
  }
  private seatSnapshot(rows: readonly TableRegistration[]) {
    return new Map(
      rows
        .filter((row) => row.status === "ACCEPTED" && row.kind !== "GUEST")
        .map((row) => [row.userId, typeof row.seatIndex === "number"]),
    );
  }
  private async notifySeatChanges(
    event: EventRecord,
    table: TableRecord,
    actor: string,
    before: ReadonlyMap<string, boolean>,
    after: readonly TableRegistration[],
  ) {
    for (const [userId, seated] of this.seatSnapshot(after)) {
      if (userId === actor || !before.has(userId) || before.get(userId) === seated) continue;
      await this.notifyTable(
        seated ? "table_seat_assigned" : "table_seat_waitlisted",
        event,
        table,
        actor,
        [userId],
        [this.participantNoticeItem(event, table, userId)],
      );
    }
  }
  private async notifyDemonstratorChange(
    event: EventRecord,
    table: TableRecord,
    actor: string,
    previous?: string,
  ) {
    if (previous === table.demonstratorUserId) return;
    if (previous && previous !== actor)
      await this.notifyTable(
        "table_demonstrator_removed",
        event,
        table,
        actor,
        [previous],
        undefined,
        {
          resourceHref: await this.eventRemovalNoticeHref(previous, event.id, table.id),
        },
      );
    if (table.demonstratorUserId && table.demonstratorUserId !== actor)
      await this.notifyTable("table_demonstrator_assigned", event, table, actor, [
        table.demonstratorUserId,
      ]);
  }
  private async eventRemovalNoticeHref(
    userId: string,
    eventId: string,
    tableId?: string,
  ): Promise<string> {
    try {
      return (await this.activityResource(userId, eventId, tableId)).href;
    } catch (error) {
      if (!(error instanceof CommunityError) || (error.status !== 403 && error.status !== 404))
        throw error;
      if (tableId && error.code === "TABLE_NOT_FOUND")
        return this.eventRemovalNoticeHref(userId, eventId);
      return "/events";
    }
  }
  private async notifyEdits(
    before: EventRecord,
    after: EventRecord,
    group: GroupRecord | null,
    actor: string,
    previous: readonly TableRecord[],
    tables: readonly TableRecord[],
    registrations: readonly TableRegistration[],
    acceptedProposal?: { itemId: string; authors: ReadonlySet<string> },
  ) {
    const editAudience = (items: NotificationItem[], recipients: string[]) =>
      acceptedProposal && items.some(({ id }) => id === acceptedProposal.itemId)
        ? recipients.filter((id) => !acceptedProposal.authors.has(id))
        : recipients;
    const changes = eventEditNotifications(before, after, previous, tables);
    if (changes.length) {
      const recipients = await this.notificationAudience(
        after,
        group,
        actor,
        [...previous, ...tables],
        registrations,
      );
      const activeVoters = new Set(
        registrations
          .filter((row) => row.status === "ACCEPTED" && tables.some(({ id }) => id === row.tableId))
          .map(({ userId }) => userId),
      );
      const dateReplaced =
        group?.type !== "PUBLIC" &&
        optionsWereReplaced(
          before.dates.map(({ id }) => id),
          after.dates.map(({ id }) => id),
        );
      const locationReplaced =
        group?.type !== "PUBLIC" &&
        optionsWereReplaced(
          before.locations.map(({ id }) => id),
          after.locations.map(({ id }) => id),
        );
      const ballots = new Map(
        dateReplaced || locationReplaced
          ? (await this.events.allVotes(after.id)).map((row) => [row.userId, row])
          : [],
      );
      for (const { kind, items } of changes) {
        const details = eventNotificationDetails(kind, before, after, previous, tables);
        const audience = editAudience(items, recipients);
        if (kind === "event_table_removed") {
          const removed = previous.filter(({ id }) => !tables.some((table) => table.id === id));
          const invitees = new Map<string, number[]>();
          for (const row of registrations) {
            if (row.kind !== "INVITATION" || row.status !== "PENDING") continue;
            const table = removed.find(({ id }) => id === row.tableId);
            if (!table) continue;
            await this.notifications.acknowledgeItems(
              row.userId,
              [notificationItemId(table.id, "invitation", undefined, "table")],
              after.updatedAt,
              true,
            );
            if (row.userId === actor) continue;
            const orders = invitees.get(row.userId) ?? [];
            orders.push(table.order + 1);
            invitees.set(row.userId, orders);
          }
          const notices: NotificationEvent[] = [];
          for (const userId of new Set([...audience, ...invitees.keys()])) {
            const resourceHref = await this.eventRemovalNoticeHref(userId, after.id);
            const orders = invitees.get(userId);
            const copy = orders
              ? { previous: orders.map((order) => `#${order}`), inviteRevoked: true }
              : details;
            notices.push(
              ...this.notificationEvents(
                kind,
                after,
                actor,
                [userId],
                undefined,
                resourceHref === "/events" ? undefined : items,
                undefined,
                { details: copy, resourceHref },
              ),
            );
          }
          if (notices.length) await this.notifications.notifyMany(notices);
          continue;
        }
        const requiresDates =
          dateReplaced && (kind === "event_date_updated" || kind === "event_date_added");
        const requiresLocations =
          locationReplaced &&
          (kind === "event_location_updated" || kind === "event_location_added");
        const voteRequired = new Set(
          audience.filter((id) => {
            if (!activeVoters.has(id)) return false;
            const ballot = ballots.get(id);
            return (
              (requiresDates &&
                ballotNeedsVote(after.dates, ballot?.dateVotes ?? {}, after.dateVoteRequired)) ||
              (requiresLocations &&
                ballotNeedsVote(
                  after.locations,
                  ballot?.locationVotes ?? {},
                  after.locationVoteRequired,
                ))
            );
          }),
        );
        const invitees =
          kind === "event_booking_deadline_changed"
            ? registrations.filter((row) => row.status === "PENDING").map(({ userId }) => userId)
            : [];
        await this.notify(
          kind,
          after,
          actor,
          [
            ...audience.filter((id) => !voteRequired.has(id)),
            ...invitees.filter((id) => id !== actor),
          ],
          undefined,
          items,
          undefined,
          { details },
        );
        if (voteRequired.size)
          await this.notify(kind, after, actor, [...voteRequired], undefined, items, undefined, {
            details: { ...details, voteRequired: true },
          });
      }
    }
    const tableChanges = tableEditNotifications(after, previous, tables);
    const oldTables = new Map(previous.map((table) => [table.id, table]));
    const gameIds = new Set<number>();
    for (const { table, kind } of tableChanges) {
      if (
        kind !== "table_game_added" &&
        kind !== "table_game_removed" &&
        kind !== "table_game_updated"
      )
        continue;
      for (const { gameId } of [...table.games, ...oldTables.get(table.id)!.games])
        gameIds.add(gameId);
    }
    const gameNames = gameIds.size
      ? await this.games.namesByIds([...gameIds], { includeImage: true })
      : [];
    const gameNameById = new Map(gameNames.map(({ id, name }) => [id, name]));
    const gamesWithCover = new Set(
      gameNames
        .filter(
          ({ image }) => notificationImageSchema.safeParse({ type: "game", url: image }).success,
        )
        .map(({ id }) => id),
    );
    const tableRecipients = new Map<string, string[]>();
    for (const { table, kind, items } of tableChanges) {
      const old = oldTables.get(table.id)!;
      let recipients = tableRecipients.get(table.id);
      const voters = new Map(
        registrations
          .filter((row) => row.tableId === table.id && row.status === "ACCEPTED")
          .map((row) => [row.userId, row.gameVotes]),
      );
      if (!recipients) {
        recipients = await this.tableNotificationAudience(after, group, table, actor, [
          ...voters.keys(),
        ]);
        tableRecipients.set(table.id, recipients);
      }
      const details = tableNotificationDetails(kind, old, table, gameNameById, after.timeZone);
      const audience = editAudience(items, recipients);
      const replacedGames =
        (kind === "table_game_updated" || kind === "table_game_added") &&
        optionsWereReplaced(
          old.games.map(({ gameId }) => gameId),
          table.games.map(({ gameId }) => gameId),
        );
      const options = table.games.map(({ gameId }) => ({ id: String(gameId) }));
      const voteRequired = new Set(
        replacedGames
          ? audience.filter((id) => {
              const votes = voters.get(id);
              return votes && ballotNeedsVote(options, votes, table.gameVoteRequired);
            })
          : [],
      );
      let gameId: number | undefined;
      if (kind === "table_game_added") {
        const addedGames = table.games.filter(
          ({ gameId }) => !old.games.some((game) => game.gameId === gameId),
        );
        gameId =
          addedGames.find(({ gameId }) => gamesWithCover.has(gameId))?.gameId ??
          addedGames[0]?.gameId;
      }
      await this.notifyTable(
        kind,
        after,
        table,
        actor,
        audience.filter((id) => !voteRequired.has(id)),
        items,
        { details, ...(gameId === undefined ? {} : { gameId }) },
      );
      if (voteRequired.size)
        await this.notifyTable(kind, after, table, actor, [...voteRequired], items, {
          details: { ...details, voteRequired: true },
          ...(gameId === undefined ? {} : { gameId }),
        });
    }
  }
  private async agreementInput(
    event: EventRecord,
    group: GroupRecord | null,
    tables?: TableRecord[],
    knownRegistrations?: TableRegistration[],
  ) {
    const selectedTables = tables ?? (await this.events.allTables(event.id));
    const registrations = knownRegistrations ?? (await this.events.allRegistrations(event.id));
    const voters = await this.events.allVotes(event.id);
    const catalog = await this.games.findByIds([
      ...new Set(selectedTables.flatMap((table) => table.games.map((game) => game.gameId))),
    ]);
    const playerBounds = Object.fromEntries(
      catalog.flatMap((game) => {
        const bounds = gamePlayerBounds([game]);
        return bounds ? [[game.id, bounds]] : [];
      }),
    );
    return {
      planningMode: event.planningMode ?? "ASSISTED",
      playerPreference: event.playerPreference ?? "MORE_PLAYERS",
      allowBestReduction: event.allowBestReduction ?? false,
      dateIds: event.dates.map((row) => row.id),
      locationIds: event.locations.map((row) => row.id),
      dateVoteRequired: event.dateVoteRequired,
      locationVoteRequired: event.locationVoteRequired,
      fixedDateAndLocation: group?.type === "PUBLIC",
      tables: selectedTables.map((table) => ({
        id: table.id,
        minPlayers: table.minPlayers,
        maxPlayers: table.maxPlayers,
        seatedCapacity: table.seatedCapacity,
        preserveSeatAllocation: this.preserveSeatOrder(event, table),
        gameIds: table.games.map((game) => game.gameId),
        gameVoteRequired: table.gameVoteRequired,
        gamePlayerBounds: playerBounds,
        gamePolls: Object.fromEntries(
          catalog.flatMap((game) =>
            game.suggestedPlayers ? [[game.id, game.suggestedPlayers]] : [],
          ),
        ),
        fixedGame: group?.type === "PUBLIC" && table.games.length === 1,
      })),
      registrations: registrations.map((row) => ({
        id: row.id,
        tableId: row.tableId,
        userId: row.userId,
        status: row.status === "ACCEPTED" ? "ACCEPTED" : "PENDING",
        priorityAt: row.priorityAt,
        sequence: row.sequence,
        locked: row.locked,
        seatIndex: row.seatIndex,
      })),
      dateVotes: Object.fromEntries(voters.map((row) => [row.userId, row.dateVotes])),
      locationVotes: Object.fromEntries(voters.map((row) => [row.userId, row.locationVotes])),
      gameVotes: Object.fromEntries(
        selectedTables.map((table) => [
          table.id,
          Object.fromEntries(
            registrations
              .filter((row) => row.tableId === table.id)
              .map((row) => [row.userId, row.gameVotes]),
          ),
        ]),
      ),
    } satisfies EventAgreementInput;
  }
  private async agreement(
    event: EventRecord,
    group: GroupRecord | null,
    tables?: TableRecord[],
    knownRegistrations?: TableRegistration[],
  ) {
    return calculateEventAgreement(
      await this.agreementInput(event, group, tables, knownRegistrations),
    );
  }
  private async saveSituation(event: EventRecord, group: GroupRecord | null, actor: string) {
    const plan = await this.agreement(event, group);
    if (plan.situationKey !== event.lastNotifiedSituation) {
      event.lastNotifiedSituation = plan.situationKey;
      await this.events.save(event);
      await this.notify(
        plan.agreed ? "event_agreement_ready" : "event_agreement_blocked",
        event,
        actor,
        (group ? await this.groups.managerIds(group) : [event.adminUserId]).filter(
          (id) => id !== actor,
        ),
      );
    }
    return plan;
  }
  private preview(plan: EventAgreement): NonNullable<PlannedEventResponse["agreement"]> {
    return {
      agreed: plan.agreed,
      ...(plan.agreed ? { dateId: plan.dateId, locationId: plan.locationId } : {}),
      tables: plan.agreed
        ? plan.includedTables.map((row) => ({
            tableId: row.tableId,
            gameId: row.gameId,
            participantIds: row.participantIds,
          }))
        : [],
      reasons: plan.tables
        .filter((row) => row.reason)
        .map((row) => ({ tableId: row.tableId, code: row.reason as string })),
    };
  }
  private async response(
    event: EventRecord,
    group: GroupRecord | null,
    userId: string,
    own: TableRegistration[],
    detail = false,
    readOnly = false,
    blockedOwners?: ReadonlySet<string>,
  ): Promise<PlannedEventResponse> {
    const tables = await this.events.allTables(event.id);
    const counts = await this.events.counts(event, tables);
    const registrations =
      event.status === "PLANNING" || detail ? await this.events.allRegistrations(event.id) : [];
    const planningInput =
      event.status === "PLANNING"
        ? await this.agreementInput(event, group, tables, registrations)
        : undefined;
    const plan = planningInput ? calculateEventAgreement(planningInput) : undefined;
    const winnerIds = [
      ...new Set(
        tables.flatMap(
          (table) =>
            table.results?.entries
              .filter((row) => row.rank === 1 && row.score !== null)
              .map((row) => row.userId) ?? [],
        ),
      ),
    ];
    const registeredWinners = winnerIds.filter((id) => !isGuestParticipantId(id));
    const winnerProfiles = registeredWinners.length
      ? await this.users.findByIds(registeredWinners)
      : [];
    const myVotes =
      detail ||
      (event.status !== "PLANNING" &&
        own.some(
          (row) =>
            row.status === "ACCEPTED" &&
            !tables
              .find((table) => table.id === row.tableId)
              ?.confirmed?.playerIds.includes(userId),
        ))
        ? await this.events.voter(event.id, userId)
        : undefined;
    const confirmedGameNames = await this.confirmedGameNames(event, tables);
    const summary = eventCardSummary(
      plan?.agreed ?? Boolean(event.confirmed),
      tables.map((table) =>
        tableCardSummary(
          event,
          table,
          readOnly ? "" : userId,
          readOnly ? null : (own.find((row) => row.tableId === table.id) ?? null),
          (table.results?.entries.filter((row) => row.rank === 1 && row.score !== null) ?? []).map(
            (row) => {
              const guestName = table.confirmed?.guestPlayers?.find(
                (guest) => guest.participantId === row.userId,
              )?.name;
              return {
                userId: row.userId,
                username:
                  winnerProfiles.find((profile) => profile.clerkId === row.userId)?.username ??
                  null,
                ...(guestName ? { guestName } : {}),
              };
            },
          ),
          planningInput && plan ? { input: planningInput, agreement: plan } : undefined,
          myVotes,
          confirmedGameNames.get(table.confirmed?.gameId ?? 0),
        ),
      ),
    );
    const projectedSeats = new Map<string, ReturnType<typeof projectReservedPlaces>["seated"]>();
    const seatsAt = (table: TableRecord) => {
      const cached = projectedSeats.get(table.id);
      if (cached) return cached;
      const selected = plan?.agreed
        ? plan.includedTables.find((entry) => entry.tableId === table.id)?.participantIds
        : undefined;
      const seats = projectReservedPlaces(
        planningInput?.registrations.filter((entry) => entry.tableId === table.id) ?? [],
        planningSeatCapacity(table, event.planningMode),
        selected,
        this.preserveSeatOrder(event, table),
      ).seated;
      projectedSeats.set(table.id, seats);
      return seats;
    };
    const positioned = own.map((row) => {
      const registration = visibleTableRegistration(row);
      const table = tables.find((table) => table.id === row.tableId);
      if (!table) return registration;
      const seats = event.status === "PLANNING" ? seatsAt(table).map((entry) => entry.id) : [];
      return {
        ...registration,
        position:
          tableRegistrationPosition(event.status, row, seats, table.confirmed?.playerIds ?? []) ??
          undefined,
      };
    });
    const canManage = !readOnly && (await this.manager(event, group, userId));
    const socialOwner = group?.adminUserId ?? event.adminUserId;
    const roleForSocial = readOnly
      ? null
      : this.socialRole(event, group, userId, own, tables, canManage);
    const socialRole =
      roleForSocial &&
      !(blockedOwners
        ? blockedOwners.has(socialOwner)
        : await this.relationships.isBlocked(userId, socialOwner))
        ? roleForSocial
        : null;
    const { canReadWall, canPost } = this.socialCapabilities(event, socialRole);
    const acceptedViewer = own.some((row) => row.status === "ACCEPTED");
    let voteCounts: PlannedEventResponse["voteCounts"];
    let voteVoters: PlannedEventResponse["voteVoters"];
    if (detail && !readOnly) {
      const voters = await this.events.allVotes(event.id);
      const accepted = new Map(
        registrations.filter((row) => row.status === "ACCEPTED").map((row) => [row.userId, row]),
      );
      const ids = [...accepted.keys()];
      const byUser = new Map(voters.map((row) => [row.userId, row]));
      const dates = event.dates.map((row) => row.id);
      const locations = event.locations.map((row) => row.id);
      const voteOnDates = eventOptionsRequireVote(dates, event.dateVoteRequired);
      const voteOnLocations = eventOptionsRequireVote(locations, event.locationVoteRequired);
      voteCounts = {
        dates: eventVoteCounts(
          dates,
          ids.map((id) => byUser.get(id)?.dateVotes ?? {}),
        ),
        locations: eventVoteCounts(
          locations,
          ids.map((id) => byUser.get(id)?.locationVotes ?? {}),
        ),
      };
      if (
        event.status === "PLANNING" &&
        group?.type !== "PUBLIC" &&
        (canManage || acceptedViewer) &&
        (voteOnDates || voteOnLocations)
      ) {
        const cast = voters.filter(
          (row) =>
            accepted.has(row.userId) &&
            ((voteOnDates &&
              dates.some((id) => row.dateVotes[id] && row.dateVotes[id] !== "UNKNOWN")) ||
              (voteOnLocations &&
                locations.some(
                  (id) => row.locationVotes[id] && row.locationVotes[id] !== "UNKNOWN",
                ))),
        );
        const profileIds = cast.map((row) => row.userId).filter((id) => !isGuestParticipantId(id));
        const profiles = new Map(
          (profileIds.length ? await this.users.findByIds(profileIds) : []).map((row) => [
            row.clerkId,
            row,
          ]),
        );
        const adminId = group?.adminUserId ?? event.adminUserId;
        const managers = new Set(
          group && profileIds.length ? await this.groups.managerIds(group) : [adminId],
        );
        const demonstrators = new Set(
          tables.flatMap((table) => (table.demonstratorUserId ? [table.demonstratorUserId] : [])),
        );
        const seated = new Set(
          profileIds.length
            ? tables.flatMap((table) =>
                seatsAt(table)
                  .filter((row) => row.status === "ACCEPTED")
                  .map((row) => row.userId),
              )
            : [],
        );
        const namedVoters = cast.map((row) => ({
          ...row,
          guestName: accepted.get(row.userId)?.guestName,
          role: voterRole(row.userId, adminId, managers, demonstrators, seated),
        }));
        const groupVotes = (
          optionIds: string[],
          field: "dateVotes" | "locationVotes",
          enabled: boolean,
        ) =>
          enabled
            ? namedOptionVotes(
                optionIds,
                namedVoters.map((row) => ({ ...row, votes: row[field] })),
                profiles,
              )
            : {};
        voteVoters = {
          dates: groupVotes(dates, "dateVotes", voteOnDates),
          locations: groupVotes(locations, "locationVotes", voteOnLocations),
        };
      }
    }
    const {
      lastNotifiedSituation: _situation,
      nextPriority: _priority,
      nextTableOrder,
      ...visible
    } = event;
    const myDemonstrator = tables.some(
      (table) =>
        table.demonstratorUserId === userId &&
        (event.status === "PLANNING" || Boolean(table.confirmed)),
    );
    const role: PlannedEventResponse["role"] = canManage
      ? "admin"
      : acceptedViewer
        ? "participant"
        : myDemonstrator
          ? "demonstrator"
          : own.some((row) => row.status === "PENDING")
            ? "invited"
            : "member";
    return {
      ...visible,
      ...(detail && canManage && event.status === "PLANNING" ? { nextTableOrder } : {}),
      cardSummary: summary,
      visibility: eventRecordVisibility(event, group?.type ?? null),
      locations: visible.locations.map((location) => ({
        ...location,
        timeZone: locationTimeZone(location),
      })),
      ...eventRecordCapabilities(
        event,
        group?.type ?? null,
        userId,
        Boolean(group) && !readOnly,
        readOnly ? [] : own,
        Date.now(),
        canManage,
      ),
      canManage,
      managementRole: canManage
        ? (group?.adminUserId ?? event.adminUserId) === userId
          ? "admin"
          : "moderator"
        : null,
      readOnly,
      canProposeDates:
        !canManage &&
        !readOnly &&
        group?.type !== "PUBLIC" &&
        event.status === "PLANNING" &&
        Boolean(event.allowParticipantDates) &&
        positioned.some(
          (r) => r.status === "ACCEPTED" && "position" in r && r.position === "SEATED",
        ),
      canProposeLocations:
        !canManage &&
        !readOnly &&
        group?.type !== "PUBLIC" &&
        event.status === "PLANNING" &&
        Boolean(event.allowParticipantLocations) &&
        positioned.some(
          (r) => r.status === "ACCEPTED" && "position" in r && r.position === "SEATED",
        ),
      ...(readOnly
        ? {
            canEdit: false,
            canInvite: false,
            canRegister:
              eventRecordVisibility(event, group?.type ?? null) === "PUBLIC" &&
              event.status === "PLANNING" &&
              !publicBookingIsClosed(event, group?.type ?? null, Date.now()),
            canVote: false,
            canConfirm: false,
            canReplan: false,
            canFinalize: false,
          }
        : {}),
      ...counts,
      ...(!readOnly && canManage && event.status === "CONFIRMED"
        ? {
            resultsReady:
              tables.some((table) => table.confirmed) &&
              tables
                .filter((table) => table.confirmed)
                .every((table) => Boolean(table.resultDraft)),
          }
        : {}),
      groupName: group?.approved?.name ?? null,
      groupType: group?.type ?? null,
      role: readOnly ? "viewer" : role,
      socialAccess: {
        canChat: socialRole !== null,
        canReadWall,
        canPost,
        photoUploadsAvailable: canPost && eventWallStorageConfigured(),
        ...(socialRole ? { role: socialRole } : {}),
      },
      myRegistrations: readOnly ? [] : positioned,
      myDemonstrator: !readOnly && myDemonstrator,
      ...(detail && !readOnly
        ? {
            voteCounts,
            ...(voteVoters ? { voteVoters } : {}),
            myVotes: {
              dateVotes: myVotes?.dateVotes ?? {},
              locationVotes: myVotes?.locationVotes ?? {},
            },
          }
        : {}),
      ...(detail && plan && !readOnly ? { agreement: this.preview(plan) } : {}),
    };
  }
  async detail(userId: string, id: string) {
    const { event, group, own, readOnly, sharedResultsOnly, personalOnly } = await this.context(
      userId,
      id,
      false,
      false,
      true,
    );
    const response = await this.response(event, group, userId, own, true, readOnly);
    if (personalOnly)
      return personalEventProjection(response, await this.events.allTables(id), own, userId);
    return sharedResultsOnly
      ? sharedEventResults(response, await this.events.allTables(id))
      : response;
  }
  async proposalDetail(
    userId: string,
    id: string,
    proposalId: string,
  ): Promise<ReviewEventProposalResponse> {
    const { event, group } = await this.context(userId, id, true);
    if (group?.type === "PUBLIC") throw new CommunityError(403, "PROPOSALS_PRIVATE_GROUP_ONLY");
    const row = await this.events.proposal(proposalId);
    if (
      !row ||
      row.eventId !== id ||
      (row.userId !== userId && !(await this.manager(event, group, userId)))
    )
      throw new CommunityError(404, "PROPOSAL_NOT_FOUND");
    return this.proposalReceipt(userId, row, await this.manager(event, group, userId));
  }
  private async proposalResponse(row: EventProposal): Promise<EventProposalResponse> {
    const { requestHash: _hash, payloadKey: _key, ...visible } = row;
    const user = await this.users.findById(row.userId);
    const [game] =
      row.payload.kind === "game" ? await this.games.findByIds([row.payload.gameId]) : [];
    return {
      ...visible,
      authorName: user?.username || publicUserName(user),
      authorUsername: user?.username ?? null,
      ...(game
        ? {
            game: {
              id: game.id,
              name: game.name,
              imageUrl: game.image ?? null,
              year: game.yearPublished ?? null,
              average: game.average ?? null,
              rank: game.rank ?? null,
              minPlayMinutes: game.minPlayMinutes ?? null,
              maxPlayMinutes: game.maxPlayMinutes ?? null,
              ...(game.categories !== undefined ? { categories: game.categories } : {}),
              ...(game.averageWeight != null ? { averageWeight: game.averageWeight } : {}),
              ...(game.suggestedPlayers ? { suggestedPlayers: game.suggestedPlayers } : {}),
            },
          }
        : {}),
    };
  }
  private proposalGroupRevision(rows: EventProposal[]) {
    return createHash("sha256")
      .update(
        JSON.stringify(
          rows
            .filter((p) => p.status === "PENDING")
            .map((p) => [p.id, p.version])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        ),
      )
      .digest("hex");
  }
  private proposalAttentionItem(row: EventProposal, optionId?: string) {
    const { payload } = row;
    if (payload.kind === "game")
      return notificationItemId(
        payload.tableId,
        optionId ? "game" : "proposal",
        payload.gameId,
        "table",
      );
    return notificationItemId(
      row.eventId,
      optionId ? payload.kind : "proposal",
      optionId ?? row.payloadKey,
    );
  }
  private async notifyProposal(
    event: EventRecord,
    row: EventProposal,
    actor: string,
    recipients: string[],
    table: TableRecord | null,
  ) {
    const { payload } = row;
    const outcome =
      row.status === "PENDING" ? "created" : row.status === "ACCEPTED" ? "accepted" : "rejected";
    const tableId = payload.kind === "game" ? payload.tableId : undefined;
    const kind =
      payload.kind === "game"
        ? (`table_game_proposal_${outcome}` as const)
        : (`event_${payload.kind}_proposal_${outcome}` as const);
    const items =
      outcome === "created" || (outcome === "accepted" && row.canonicalOptionId)
        ? [
            {
              id: this.proposalAttentionItem(row, row.canonicalOptionId),
              revision: event.version,
              eventId: event.id,
              ...(event.groupId ? { groupId: event.groupId } : {}),
              ...(tableId ? { tableIds: [tableId] } : {}),
              ...(outcome === "created"
                ? {
                    sectionId: notificationItemId(
                      tableId ?? event.id,
                      payload.kind === "game"
                        ? "games"
                        : payload.kind === "date"
                          ? "dates"
                          : "locations",
                    ),
                  }
                : {}),
            },
          ]
        : undefined;
    await this.notify(
      kind,
      event,
      actor,
      recipients,
      tableId,
      items,
      table ? table.order + 1 : undefined,
      {
        proposal:
          payload.kind === "date"
            ? { day: payload.day, startTime: payload.startTime }
            : { label: row.label },
        ...(payload.kind === "game" ? { gameId: payload.gameId } : {}),
      },
    );
  }
  private async groupedProposal(
    row: EventProposal,
    members: EventProposal[],
  ): Promise<EventProposalResponse> {
    const profiles = await this.users.findByIds([...new Set(members.map((p) => p.userId))]);
    const people = new Map(profiles.map((p) => [p.clerkId, p]));
    const suggestions = members.map((p) => {
      const profile = people.get(p.userId);
      return {
        id: p.id,
        userId: p.userId,
        authorName: profile?.username || publicUserName(profile),
        authorUsername: profile?.username ?? null,
        version: p.version,
        status: p.status,
      };
    });
    return {
      ...(await this.proposalResponse(row)),
      groupRevision: this.proposalGroupRevision(members),
      suggestions,
      ...(row.status === "PENDING" ? { attentionItemId: this.proposalAttentionItem(row) } : {}),
      ...(row.payload.kind === "game" ? { gameSuggestions: suggestions } : {}),
    };
  }
  private async proposalReceipt(
    userId: string,
    row: EventProposal,
    manager = true,
    event?: PlannedEventResponse,
  ): Promise<ReviewEventProposalResponse> {
    const batch =
      manager && row.reviewBatchId
        ? await this.events.proposalBatch(row.eventId, row.reviewBatchId)
        : [];
    const proposals: EventProposalResponse[] = [];
    for (const member of batch) proposals.push(await this.proposalResponse(member));
    return {
      proposal: await this.proposalResponse(row),
      ...(proposals.length ? { proposals } : {}),
      event: event ?? (await this.detail(userId, row.eventId)),
    };
  }
  async proposalPickerExclusions(userId: string, id: string, tableId: string) {
    const { event, group } = await this.context(userId, id, true);
    this.open(event, group);
    if (group?.type === "PUBLIC") throw new CommunityError(403, "PROPOSALS_PRIVATE_GROUP_ONLY");
    if (await this.manager(event, group, userId))
      throw new CommunityError(403, "PROPOSAL_MANAGER_CANNOT_SUBMIT");
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== id) throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (!table.allowParticipantGames) throw new CommunityError(403, "PROPOSALS_DISABLED");
    await this.assertProposalSeat(event, group, userId, tableId);
    return [
      ...new Set([
        ...table.games.map((g) => g.gameId),
        ...(await this.events.ownProposedGames(id, tableId, userId)),
      ]),
    ];
  }
  async collectionPickerScope(userId: string, id: string, tableId: string) {
    const { event, group } = await this.context(userId, id, false, true);
    this.open(event, group);
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== id) throw new CommunityError(404, "TABLE_NOT_FOUND");
    return {
      eventVersion: event.version,
      userIds: (await this.events.acceptedTableUsers(tableId)).sort(),
    };
  }
  private async proposalGame(gameId: number) {
    const [game] = await this.games.findByIds([gameId]);
    if (!game || game.isExpansion) throw new CommunityError(400, "GAME_NOT_FOUND");
    return game;
  }
  private async assertProposalSeat(
    event: EventRecord,
    group: GroupRecord | null,
    userId: string,
    tableId?: string,
  ) {
    if (group) await this.member(group, userId);
    else if (await this.relationships.isBlocked(event.adminUserId, userId))
      throw new CommunityError(403, "BLOCKED_PARTICIPANT");
    const tables = await this.events.allTables(event.id),
      registrations = await this.events.allRegistrations(event.id);
    if (tableId && !tables.some((table) => table.id === tableId))
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    const plan = await this.agreement(event, group, tables, registrations);
    for (const table of tables) {
      if (tableId && table.id !== tableId) continue;
      const chosen = plan.agreed
        ? plan.includedTables.find((row) => row.tableId === table.id)?.participantIds
        : undefined;
      const seats = projectReservedPlaces(
        registrations
          .filter((row) => row.tableId === table.id)
          .map((row) => ({
            ...row,
            status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
          })),
        planningSeatCapacity(table, event.planningMode),
        chosen,
        this.preserveSeatOrder(event, table),
      ).seated;
      if (seats.some((row) => row.userId === userId && row.status === "ACCEPTED")) return;
    }
    throw new CommunityError(403, "PROPOSAL_SEAT_REQUIRED");
  }
  async proposals(
    userId: string,
    id: string,
    page: {
      limit: number;
      cursor?: string;
      mode: "mine" | "review";
      kind: "date" | "location" | "game";
      tableId?: string;
      clientRequestId?: string;
    },
  ): Promise<EventProposalsResponse> {
    const { event, group } = await this.context(userId, id, Boolean(page.clientRequestId));
    if (group?.type === "PUBLIC") throw new CommunityError(403, "PROPOSALS_PRIVATE_GROUP_ONLY");
    if (page.mode === "review" && !(await this.manager(event, group, userId)))
      throw new CommunityError(403, "EVENT_ADMIN_REQUIRED");
    if (page.tableId) {
      const table = await this.events.table(page.tableId);
      if (!table || table.eventId !== id) throw new CommunityError(404, "TABLE_NOT_FOUND");
    }
    if (page.mode === "review" && (page.kind !== "game" || page.tableId)) {
      const groups =
        page.kind === "game" && page.tableId
          ? await this.events.gameProposalPage(id, page.tableId, page)
          : await this.events.proposalReviewPage(id, page.kind, page);
      const items: EventProposalResponse[] = [];
      for (const row of groups.slice(0, page.limit))
        items.push(await this.groupedProposal(row.representative, row.members));
      const last = items.at(-1);
      return {
        eventId: id,
        groupId: event.groupId,
        eventVersion: event.version,
        mode: page.mode,
        items,
        nextCursor: groups.length > page.limit && last ? `${last.createdAt}|${last.id}` : null,
      };
    }
    const rows = await this.events.proposals(id, page.mode === "mine" ? userId : null, page);
    const items: EventProposalResponse[] = [];
    for (const row of rows.slice(0, page.limit)) items.push(await this.proposalResponse(row));
    const last = items.at(-1);
    return {
      eventId: id,
      groupId: event.groupId,
      eventVersion: event.version,
      mode: page.mode,
      items,
      nextCursor: rows.length > page.limit && last ? `${last.createdAt}|${last.id}` : null,
    };
  }
  async submitProposal(
    userId: string,
    id: string,
    input: SubmitEventProposalInput,
  ): Promise<EventProposalResponse> {
    const { event, group } = await this.context(userId, id, true);
    this.open(event, group);
    if (group?.type === "PUBLIC") throw new CommunityError(403, "PROPOSALS_PRIVATE_GROUP_ONLY");
    if (await this.manager(event, group, userId))
      throw new CommunityError(403, "PROPOSAL_MANAGER_CANNOT_SUBMIT");
    const hash = createHash("sha256")
      .update(JSON.stringify({ eventVersion: input.eventVersion, payload: input.payload }))
      .digest("hex");
    const previous = await this.events.proposalRequest(id, userId, input.clientRequestId);
    if (previous) {
      if (previous.requestHash !== hash) throw new CommunityError(409, "PROPOSAL_REQUEST_REUSED");
      return this.proposalResponse(previous);
    }
    if (input.eventVersion !== event.version) throw new CommunityError(409, "EVENT_CHANGED");
    let payload: EventProposalPayload = input.payload;
    const table = payload.kind === "game" ? await this.events.table(payload.tableId) : null;
    if (payload.kind === "game" && (!table || table.eventId !== id))
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    const enabled =
      payload.kind === "date"
        ? event.allowParticipantDates
        : payload.kind === "location"
          ? event.allowParticipantLocations
          : table?.allowParticipantGames;
    if (!enabled) throw new CommunityError(403, "PROPOSALS_DISABLED");
    await this.assertProposalSeat(
      event,
      group,
      userId,
      payload.kind === "game" ? payload.tableId : undefined,
    );
    let label: string;
    if (payload.kind === "location") {
      const location = await verifyCommunityLocation(payload.location, event.locations);
      payload = { kind: "location", location };
      label = location.name;
    } else if (payload.kind === "game") {
      label = (await this.proposalGame(payload.gameId)).name;
    } else {
      label = `${payload.day} ${payload.startTime}`;
    }
    const currentTables = await this.events.allTables(id);
    let edit: ReturnType<typeof eventProposalEdit>;
    try {
      edit = eventProposalEdit(event, currentTables, payload, randomUUID());
    } catch (error) {
      throw new CommunityError(409, error instanceof Error ? error.message : "INVALID_PROPOSAL");
    }
    if (!edit.input) throw new CommunityError(409, "PROPOSAL_OPTION_EXISTS");
    this.validateSchedule(
      { ...event, dates: edit.input.dates, locations: edit.input.locations },
      group,
      false,
    );
    const identity =
      payload.kind === "location"
        ? {
            kind: "location",
            address: payload.location.address,
            latitude: payload.location.latitude,
            longitude: payload.location.longitude,
          }
        : payload;
    const payloadKey = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
    if (
      payload.kind === "game" &&
      (await this.events.ownProposedGames(id, payload.tableId, userId)).includes(payload.gameId)
    )
      throw new CommunityError(409, "PROPOSAL_ALREADY_PENDING");
    if (await this.events.duplicateProposal(id, userId, payloadKey))
      throw new CommunityError(409, "PROPOSAL_ALREADY_PENDING");
    const at = new Date().toISOString();
    const row: EventProposal = {
      id: randomUUID(),
      eventId: id,
      groupId: event.groupId,
      userId,
      clientRequestId: input.clientRequestId,
      requestHash: hash,
      payloadKey,
      payload,
      label: label.slice(0, 1000),
      status: "PENDING",
      version: 1,
      submittedEventVersion: event.version,
      createdAt: at,
      updatedAt: at,
    };
    await this.events.saveProposal(row);
    await this.notifyProposal(
      event,
      row,
      userId,
      group ? await this.groups.managerIds(group) : [event.adminUserId],
      table,
    );
    return this.proposalResponse(row);
  }
  async reviewProposal(
    userId: string,
    id: string,
    proposalId: string,
    input: ReviewEventProposalInput,
  ): Promise<ReviewEventProposalResponse> {
    const { event, group } = await this.context(userId, id, true, true);
    this.open(event, group);
    if (group?.type === "PUBLIC") throw new CommunityError(403, "PROPOSALS_PRIVATE_GROUP_ONLY");
    const row = await this.events.proposal(proposalId);
    if (!row || row.eventId !== id) throw new CommunityError(404, "PROPOSAL_NOT_FOUND");
    const status = input.action === "accept" ? ("ACCEPTED" as const) : ("REJECTED" as const);
    if (row.status === status && row.version === input.version + 1)
      return this.proposalReceipt(userId, row);
    if (row.status !== "PENDING" || row.version !== input.version)
      throw new CommunityError(409, "PROPOSAL_CHANGED");
    if (event.version !== input.eventVersion) throw new CommunityError(409, "EVENT_CHANGED");
    const members =
      row.payload.kind === "game"
        ? await this.events.gameProposals(id, row.payload.tableId, row.payload.gameId)
        : await this.events.choiceProposals(id, row.payloadKey);
    const pending = members.filter((p) => p.status === "PENDING");
    if (
      (pending.length > 1 && !input.groupRevision) ||
      (input.groupRevision && input.groupRevision !== this.proposalGroupRevision(members))
    )
      throw new CommunityError(409, "PROPOSAL_CHANGED");
    const authors = new Set(pending.map((proposal) => proposal.userId));
    let saved: PlannedEventResponse | undefined, optionId: string | undefined;
    if (input.action === "accept") {
      for (const proposal of pending)
        await this.assertProposalSeat(
          event,
          group,
          proposal.userId,
          proposal.payload.kind === "game" ? proposal.payload.tableId : undefined,
        );
      if (row.payload.kind === "game") await this.proposalGame(row.payload.gameId);
      const tables = await this.events.allTables(id);
      let edit: ReturnType<typeof eventProposalEdit>;
      try {
        edit = eventProposalEdit(event, tables, row.payload, randomUUID());
      } catch (error) {
        throw new CommunityError(409, error instanceof Error ? error.message : "INVALID_PROPOSAL");
      }
      optionId = edit.optionId;
      if (edit.input)
        saved = await this.update(userId, id, edit.input, {
          itemId: this.proposalAttentionItem(row, optionId),
          authors,
        });
    }
    const reviewBatchId = randomUUID();
    const at = new Date().toISOString();
    let selected: EventProposal = row;
    for (const proposal of pending) {
      const next: EventProposal = {
        ...proposal,
        status,
        version: proposal.version + 1,
        reviewedBy: userId,
        updatedAt: at,
        ...(reviewBatchId ? { reviewBatchId } : {}),
        ...(optionId ? { canonicalOptionId: optionId } : {}),
      };
      await this.events.saveProposal(next);
      if (next.id === row.id) selected = next;
    }
    const table =
      row.payload.kind === "game" ? await this.events.storedTable(row.payload.tableId) : null;
    await this.notifyProposal({ ...event, ...saved }, selected, userId, [...authors], table);
    return this.proposalReceipt(userId, selected, true, saved);
  }
  async participants(
    userId: string,
    id: string,
    page: Pick<EventRecordPage, "limit" | "cursor"> & { view?: "member" | "review" },
  ): Promise<EventParticipantsResponse> {
    // Public detail access is NOT privileged roster access.
    const { event, group, personalOnly } = await this.context(userId, id);
    if (personalOnly) throw new CommunityError(403, "EVENT_PERSONAL_ACCESS_ONLY");
    const manager = await this.manager(event, group, userId);
    const review = page.view === "review";
    if (review && !manager) throw new CommunityError(403, "EVENT_ADMIN_REQUIRED");
    const rows = await this.events.participants(event, page, review ? undefined : userId);
    const selected = rows.slice(0, page.limit);
    const profiles = await this.users.findByIds(selected.map((row) => row.userId));
    const tables = await this.events.allTables(id);
    const registrations = await this.events.allRegistrations(id);
    const seated = new Set<string>();
    const waiting = new Set<string>();
    const frozen = new Set(
      tables.flatMap((table) =>
        event.status === "PLANNING" ? [] : (table.confirmed?.playerIds ?? []),
      ),
    );
    if (event.status === "PLANNING") {
      const plan = await this.agreement(event, group, tables, registrations);
      for (const table of tables) {
        const chosen = plan.agreed
          ? plan.includedTables.find((row) => row.tableId === table.id)?.participantIds
          : undefined;
        const places = projectReservedPlaces(
          registrations
            .filter(
              (row) =>
                row.tableId === table.id && (row.status === "ACCEPTED" || row.status === "PENDING"),
            )
            .map((row) => ({
              ...row,
              status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
            })),
          planningSeatCapacity(table, event.planningMode),
          chosen,
          this.preserveSeatOrder(event, table),
        );
        for (const row of places.seated) if (row.status === "ACCEPTED") seated.add(row.userId);
        for (const row of places.waiting) waiting.add(row.id);
      }
    }
    const removable = manager && event.status === "PLANNING";
    const items: EventParticipantResponse[] = [];
    for (const row of selected) {
      const profile = profiles.find((value) => value.clerkId === row.userId);
      const membership =
        group && row.userId !== group.adminUserId
          ? await this.groups.membership(group.id, row.userId)
          : null;
      const ban = group ? await this.groups.ban(group.id, row.userId) : null;
      const excluded = groupBanIsActive(ban, Date.now());
      const managementRole = excluded
        ? null
        : row.userId === (group?.adminUserId ?? event.adminUserId)
          ? ("admin" as const)
          : isGroupModerator(membership)
            ? ("moderator" as const)
            : null;
      const canBanGroup = false;
      const own = registrations.filter(
        (value) =>
          value.userId === row.userId &&
          tables.some((table) => table.id === value.tableId) &&
          (value.status !== "PENDING" || review || row.userId === userId),
      );
      const accepted = frozen.has(row.userId) || own.some((value) => value.status === "ACCEPTED");
      const pendingInvitation =
        (review || row.userId === userId) &&
        own.some((value) => value.kind === "INVITATION" && value.status === "PENDING");
      const demonstrator = tables.some(
        (table) =>
          table.demonstratorUserId === row.userId &&
          (event.status === "PLANNING" || Boolean(table.confirmed)),
      );
      const isWaiting =
        event.status === "PLANNING"
          ? own.some((value) => waiting.has(value.id))
          : own.some(
              (value) =>
                (value.status === "ACCEPTED" || value.status === "PENDING") &&
                !tables
                  .find((table) => table.id === value.tableId)
                  ?.confirmed?.playerIds.includes(row.userId),
            );
      items.push({
        id: row.userId,
        userId: row.userId,
        name: publicUserName(profile),
        username: profile?.username ?? null,
        avatarUrl: profile?.avatarUrl ?? null,
        position: frozen.has(row.userId)
          ? "FROZEN"
          : seated.has(row.userId)
            ? "SEATED"
            : isWaiting
              ? "WAITING"
              : null,
        accepted,
        pendingInvitation,
        waiting: isWaiting,
        demonstrator,
        managementRole,
        canRemove:
          removable &&
          accepted &&
          (row.userId !== userId || !publicBookingIsClosed(event, group?.type ?? null, Date.now())),
        canBanGroup,
      });
    }
    return {
      items,
      eventVersion: event.version,
      groupId: event.groupId,
      status: event.status,
      nextCursor: rows.length > page.limit ? selected[selected.length - 1].userId : null,
    };
  }
  async removeParticipant(
    userId: string,
    id: string,
    target: string,
    input: DeletePlannedRecordInput,
  ) {
    const { event, group } = await this.context(userId, id, true, true);
    this.open(event, group, userId === target);
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const tables = await this.events.allTables(id);
    const rows = await this.events.userRegistrations(id, target);
    const bookedTables = tables.filter((table) =>
      rows.some((row) => row.tableId === table.id && row.status === "ACCEPTED"),
    );
    if (isGuestParticipantId(target) || !bookedTables.length)
      throw new CommunityError(404, "EVENT_PARTICIPANT_NOT_FOUND");
    const before = new Map<string, ReadonlyMap<string, boolean>>();
    for (const table of bookedTables)
      before.set(table.id, this.seatSnapshot((await this.seatOrder(event, group, table)).rows));
    const next = { ...event, version: event.version + 1, updatedAt: new Date().toISOString() };
    await this.events.cancelUser(id, target, next.updatedAt);
    await this.events.save(next);
    if (userId === target) {
      for (const table of bookedTables)
        await this.notifyBookingWithdrawal(next, group, table, userId);
    } else {
      await this.notify(
        "event_participation_removed",
        next,
        userId,
        [target],
        undefined,
        undefined,
        undefined,
        { resourceHref: await this.eventRemovalNoticeHref(target, next.id) },
      );
    }
    const plan = await this.saveSituation(next, group, userId);
    for (const table of bookedTables) {
      const { rows } = await this.seatOrder(next, group, table, plan);
      await this.notifySeatChanges(next, table, userId, before.get(table.id)!, rows);
    }
    return this.response(
      next,
      group,
      userId,
      await this.events.userRegistrations(id, userId),
      true,
    );
  }
  async list(userId: string, page: EventRecordPage, groupId?: string) {
    if (groupId) await this.member(await this.group(groupId), userId);
    const rows = await this.events.list(userId, page, groupId);
    const blockedOwners = new Set(
      rows.length ? await this.relationships.getBlockedUserIds(userId) : [],
    );
    const items: PlannedEventResponse[] = [];
    for (const row of rows.slice(0, page.limit)) {
      const { event, group, own, readOnly, personalOnly } = await this.context(
        userId,
        row.id,
        false,
        false,
        page.section === "available",
      );
      const response = await this.response(
        event,
        group,
        userId,
        own,
        false,
        readOnly,
        blockedOwners,
      );
      items.push(
        personalOnly
          ? personalEventProjection(response, await this.events.allTables(row.id), own, userId)
          : response,
      );
    }
    const last = rows[page.limit - 1];
    const key =
      last &&
      (page.sort === "name"
        ? `name:${last.name}`
        : (last.listDate?.toISOString() ?? last.createdAt));
    return {
      items,
      nextCursor: rows.length > page.limit && last ? `${key}|${last.id}` : null,
    };
  }
  private tableInterval(...args: Parameters<typeof plannedTableInterval>) {
    try {
      return plannedTableInterval(...args);
    } catch (error) {
      if (
        error instanceof Error &&
        ["TABLE_DURATION_REQUIRED", "PUBLIC_EVENT_END_REQUIRED", "TABLE_OUTSIDE_EVENT"].includes(
          error.message,
        )
      )
        throw new CommunityError(400, error.message);
      throw error;
    }
  }
  private async prepareTables(
    event: EventRecord,
    group: GroupRecord | null,
    input: readonly PlannedTableInput[],
    previous: readonly TableRecord[],
  ) {
    const ids = [...new Set(input.flatMap((table) => table.games.map((game) => game.gameId)))];
    const games = await this.games.findByIds(ids);
    if (games.length !== ids.length) throw new CommunityError(400, "GAME_NOT_FOUND");
    const at = new Date().toISOString();
    const result: TableRecord[] = [];
    for (const table of input) {
      const bounds = gamePlayerBounds(
        games.filter((game) => table.games.some((g) => g.gameId === game.id)),
      );
      if (bounds && (table.minPlayers < bounds.minPlayers || table.maxPlayers > bounds.maxPlayers))
        throw new CommunityError(400, "TABLE_GAME_PLAYER_LIMITS");
      const current = table.id ? previous.find((row) => row.id === table.id) : undefined;
      if (table.id && !current && (await this.events.storedTable(table.id)))
        throw new CommunityError(409, "TABLE_ID_REUSED");
      if (current?.results) throw new CommunityError(409, "TABLE_RESULTS_IMMUTABLE");
      if (table.demonstratorUserId || table.demonstratorGuestName) {
        if (group?.type !== "PUBLIC")
          throw new CommunityError(400, "DEMONSTRATOR_REQUIRES_PUBLIC_GROUP");
        if (table.demonstratorUserId) await this.member(group, table.demonstratorUserId);
      }
      const options = table.games.map((choice) => {
        const stored = current?.games.find((row) => row.gameId === choice.gameId);
        if (
          stored &&
          Number.isSafeInteger(stored.durationMinutes) &&
          (stored.durationMinutes ?? 0) > 0 &&
          (choice.manualDurationMinutes === undefined ||
            (stored.durationSource === "MANUAL" &&
              choice.manualDurationMinutes === stored.durationMinutes))
        )
          return stored;
        const game = games.find((row) => row.id === choice.gameId);
        const bgg = game?.maxPlayMinutes;
        const duration = eventGameDuration({ maxPlayMinutes: bgg });
        return {
          gameId: choice.gameId,
          durationMinutes: duration,
          durationSource: bgg === duration ? ("BGG" as const) : ("DEFAULT" as const),
        };
      });
      const row: TableRecord = {
        id: current?.id ?? table.id ?? randomUUID(),
        eventId: event.id,
        ...(current?.name !== undefined ? { name: current.name } : {}),
        order: current?.order ?? event.nextTableOrder++,
        minPlayers: table.minPlayers,
        maxPlayers: table.maxPlayers,
        ...(current?.seatedCapacity !== undefined
          ? { seatedCapacity: Math.min(table.maxPlayers, current.seatedCapacity) }
          : {}),
        games: options,
        rankingEnabled: table.rankingEnabled,
        allowParticipantGames:
          table.allowParticipantGames ?? current?.allowParticipantGames ?? false,
        ...(group?.type === "PUBLIC"
          ? {
              startsAt: table.startsAt
                ? new Date(table.startsAt).toISOString()
                : eventLocalToIso(eventDateWall(event, event.dates[0]), event.timeZone),
            }
          : {}),
        ...(table.demonstratorUserId ? { demonstratorUserId: table.demonstratorUserId } : {}),
        ...(table.demonstratorGuestName
          ? { demonstratorGuestName: table.demonstratorGuestName }
          : {}),
        ...(current?.confirmed ? { confirmed: current.confirmed } : {}),
        createdAt: current?.createdAt ?? at,
        updatedAt: at,
      };
      if (group?.type === "PUBLIC" && row.allowParticipantGames)
        throw new CommunityError(400, "PROPOSALS_PRIVATE_GROUP_ONLY");
      if (group?.type === "PUBLIC") this.tableInterval(event, row, "PUBLIC");
      result.push(row);
    }
    return result;
  }
  private validateSchedule(event: EventRecord, group: GroupRecord | null, creating: boolean) {
    if (event.visibility === "PUBLIC" && group?.type !== "PUBLIC")
      throw new CommunityError(400, "EVENT_VISIBILITY_NOT_ALLOWED");
    if (
      group?.type === "PUBLIC" &&
      (event.allowParticipantDates || event.allowParticipantLocations)
    )
      throw new CommunityError(400, "PROPOSALS_PRIVATE_GROUP_ONLY");
    if (group?.type === "PUBLIC" && (event.dates.length !== 1 || event.locations.length !== 1))
      throw new CommunityError(400, "EVENT_FIXED_SCHEDULE_REQUIRED");
    if (
      !event.dates.length ||
      !event.locations.length ||
      event.dates.length > MAX_EVENT_OPTIONS ||
      event.locations.length > MAX_EVENT_OPTIONS ||
      new Set(event.dates.map((date) => date.id)).size !== event.dates.length ||
      new Set(event.dates.map((date) => eventDateWall(event, date))).size !== event.dates.length ||
      new Set(event.locations.map((location) => location.id)).size !== event.locations.length
    )
      throw new CommunityError(400, "INVALID_EVENT_OPTIONS");
    try {
      for (const date of event.dates)
        for (const location of event.locations)
          eventLocalToIso(
            eventDateWall(event, date),
            location.timeZone ?? locationTimeZone(location),
          );
    } catch {
      throw new CommunityError(400, "INVALID_EVENT_TIME");
    }
    if (group?.type !== "PUBLIC") {
      if (event.bookingClosesAt || event.endsAt)
        throw new CommunityError(400, "PUBLIC_EVENT_FIELDS_ONLY");
      return;
    }
    if (
      event.dates.length !== 1 ||
      event.locations.length !== 1 ||
      !event.endsAt ||
      !event.bookingClosesAt
    )
      throw new CommunityError(400, "PUBLIC_EVENT_FIXED_SCHEDULE_REQUIRED");
    const start = eventLocalToIso(eventDateWall(event, event.dates[0]), event.timeZone);
    if (Date.parse(event.endsAt) <= Date.parse(start))
      throw new CommunityError(400, "EVENT_END_AFTER_START_REQUIRED");
    if (eventLocalDateTime(event.endsAt, event.timeZone).slice(0, 10) !== event.dates[0].day)
      throw new CommunityError(400, "EVENT_END_SAME_DAY_REQUIRED");
    if (
      Date.parse(event.bookingClosesAt) >= Date.parse(start) ||
      eventLocalDateTime(event.bookingClosesAt, event.timeZone).slice(0, 10) >= event.dates[0].day
    )
      throw new CommunityError(400, "EVENT_CUTOFF_BEFORE_START_REQUIRED");
    if (creating && Date.parse(event.bookingClosesAt) <= Date.now())
      throw new CommunityError(409, "EVENT_BOOKING_CLOSED");
  }
  private validateOverlaps(
    event: EventRecord,
    group: GroupRecord | null,
    tables: TableRecord[],
    registrations: TableRegistration[],
  ) {
    if (group?.type !== "PUBLIC") return;
    for (const table of tables) this.tableInterval(event, table, "PUBLIC");
    for (const table of tables) {
      const users = new Set([
        ...(table.demonstratorUserId ? [table.demonstratorUserId] : []),
        ...registrations.filter((row) => row.tableId === table.id).map((row) => row.userId),
      ]);
      for (const userId of users)
        if (hasPublicTableConflict(event, tables, registrations, table, userId))
          throw new CommunityError(409, "TABLE_TIME_CONFLICT");
    }
  }
  async create(userId: string, input: CreatePlannedEventInput) {
    const group = input.groupId ? await this.group(input.groupId, true) : null;
    if (group) {
      await this.member(group, userId);
      if (
        group.adminUserId !== userId &&
        !isGroupModerator(await this.groups.membership(group.id, userId))
      )
        throw new CommunityError(403, "GROUP_ADMIN_REQUIRED");
    }
    const at = new Date().toISOString();
    const locations = [];
    for (const location of input.locations)
      locations.push(
        await verifyCommunityLocation(
          location,
          group?.approved?.location ? [group.approved.location] : [],
        ),
      );
    const event: EventRecord = {
      id: randomUUID(),
      ...(input.clientRequestId ? { clientRequestId: input.clientRequestId } : {}),
      groupId: input.groupId,
      visibility: input.visibility ?? eventRecordVisibility({}, group?.type ?? null),
      adminUserId: userId,
      name: input.name,
      dates: input.dates,
      locations,
      timeZone: locationTimeZone(locations[0]),
      startTime: input.startTime,
      ...(input.endsAt ? { endsAt: new Date(input.endsAt).toISOString() } : {}),
      ...(input.bookingClosesAt
        ? { bookingClosesAt: new Date(input.bookingClosesAt).toISOString() }
        : {}),
      status: "PLANNING",
      version: 1,
      planningGeneration: 1,
      planningMode: input.planningMode ?? "ASSISTED",
      playerPreference: input.playerPreference ?? "MORE_PLAYERS",
      allowBestReduction: input.playerPreference === "BEST",
      allowParticipantDates: input.allowParticipantDates ?? false,
      allowParticipantLocations: input.allowParticipantLocations ?? false,
      nextPriority: 0,
      nextTableOrder: 0,
      createdAt: at,
      updatedAt: at,
    };
    this.validateSchedule(event, group, true);
    const tables = await this.prepareTables(event, group, input.tables, []);
    this.validateOverlaps(event, group, tables, []);
    await this.events.create(event);
    for (const table of tables) {
      await this.events.saveTable(table);
      await this.notifyDemonstratorChange(event, table, userId);
    }
    if (group)
      await this.notify(
        "event_group_published",
        event,
        userId,
        await this.groups.memberIds(group),
        undefined,
        undefined,
        undefined,
        { details: { groupName: group.approved?.name } },
      );
    return this.response(event, group, userId, [], true);
  }
  async remove(
    userId: string,
    id: string,
    input: DeletePlannedRecordInput,
  ): Promise<DeletedPlannedEventResponse> {
    const { event, group } = await this.context(userId, id, true, true);
    this.open(event, group);
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const recipients = await this.notificationAudience(
      event,
      group,
      userId,
      undefined,
      undefined,
      true,
    );
    await this.events.remove(id);
    await this.notify("event_cancelled", event, userId, recipients);
    return { id, groupId: event.groupId };
  }
  async removeTable(userId: string, id: string, tableId: string, input: DeletePlannedRecordInput) {
    const { event, group } = await this.context(userId, id, true, true);
    this.open(event, group);
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const tables = await this.events.allTables(id);
    if (!tables.some((table) => table.id === tableId))
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (tables.length <= 1) throw new CommunityError(400, "EVENT_TABLE_LIMIT");
    const registrations = await this.events.allRegistrations(id);
    const next = { ...event, version: event.version + 1, updatedAt: new Date().toISOString() };
    await this.events.removeTable(tableId, next.updatedAt);
    await this.events.save(next);
    await this.notifications.retargetItems(
      removedNotificationItems(
        event,
        next,
        tables,
        tables.filter((row) => row.id !== tableId),
      ),
    );
    await this.notifyEdits(
      event,
      next,
      group,
      userId,
      tables,
      tables.filter((table) => table.id !== tableId),
      registrations,
    );
    await this.saveSituation(next, group, userId);
    return this.response(
      next,
      group,
      userId,
      await this.events.userRegistrations(id, userId),
      true,
    );
  }
  async update(
    userId: string,
    id: string,
    input: EditPlannedEventInput,
    acceptedProposal?: { itemId: string; authors: ReadonlySet<string> },
  ) {
    const { event, group } = await this.context(userId, id, true, true);
    this.open(event, group);
    const visibility = eventRecordVisibility(event, group?.type ?? null);
    if (input.visibility !== undefined && input.visibility !== visibility)
      throw new CommunityError(400, "EVENT_VISIBILITY_IMMUTABLE");
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const currentTables = await this.events.allTables(id),
      registrations = await this.events.allRegistrations(id);
    const oldSeatSnapshots = new Map<string, ReadonlyMap<string, boolean>>();
    for (const removed of input.removedTableIds)
      if (!currentTables.some((table) => table.id === removed))
        throw new CommunityError(400, "TABLE_NOT_FOUND");
    if (input.planningMode === "MANUAL" && event.planningMode !== "MANUAL") {
      const at = new Date().toISOString();
      const visiblePlan = await this.agreement(event, group, currentTables, registrations);
      for (const table of currentTables) {
        const { rows: ordered } = await this.seatOrder(event, group, table, visiblePlan);
        oldSeatSnapshots.set(table.id, this.seatSnapshot(ordered));
        delete table.seatedCapacity;
        await this.events.saveTable(table);
        for (const [index, row] of ordered.entries()) {
          row.priorityAt = at;
          row.sequence = index;
          row.version++;
          row.updatedAt = at;
          await this.events.saveRegistration(row);
        }
      }
    }
    const retained = currentTables.filter((table) => !input.removedTableIds.includes(table.id));
    if (input.tables.some((table) => table.id && input.removedTableIds.includes(table.id)))
      throw new CommunityError(400, "TABLE_CHANGED_AND_REMOVED");
    const timeZone = locationTimeZone(input.locations[0]);
    for (const date of input.dates)
      if (
        event.dates.some(
          (row) =>
            row.id === date.id &&
            (eventDateWall(event, row) !== eventDateWall(input, date) ||
              (event.timeZone !== timeZone &&
                !(
                  group?.type !== "PUBLIC" &&
                  row.startTime !== undefined &&
                  date.startTime !== undefined
                ))),
        )
      )
        throw new CommunityError(400, "OPTION_ID_REUSED");
    const locations = [];
    for (const location of input.locations) {
      const old = event.locations.find((row) => row.id === location.id);
      if (
        old &&
        (old.address !== location.address ||
          old.latitude !== location.latitude ||
          old.longitude !== location.longitude)
      )
        throw new CommunityError(400, "OPTION_ID_REUSED");
      locations.push(await verifyCommunityLocation(location, event.locations));
    }
    const { tables: _tables, removedTableIds: _removed, version: _version, ...fields } = input;
    const next = {
      ...event,
      ...fields,
      allowBestReduction: (input.playerPreference ?? event.playerPreference) === "BEST",
      visibility,
      locations,
      timeZone,
      ...(input.endsAt ? { endsAt: new Date(input.endsAt).toISOString() } : {}),
      ...(input.bookingClosesAt
        ? { bookingClosesAt: new Date(input.bookingClosesAt).toISOString() }
        : {}),
      version: event.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.validateSchedule(next, group, false);
    const edits = await this.prepareTables(next, group, input.tables, retained);
    const merged = [
      ...retained.filter((table) => !edits.some((row) => row.id === table.id)),
      ...edits,
    ].sort((a, b) => a.order - b.order);
    for (const table of merged) {
      const old = currentTables.find((row) => row.id === table.id);
      if (
        old &&
        !oldSeatSnapshots.has(table.id) &&
        (old.maxPlayers !== table.maxPlayers ||
          old.minPlayers !== table.minPlayers ||
          event.planningMode !== next.planningMode)
      )
        oldSeatSnapshots.set(
          table.id,
          this.seatSnapshot((await this.seatOrder(event, group, old)).rows),
        );
      if (old && table.maxPlayers < old.maxPlayers) {
        const { rows } = await this.seatOrder(event, group, old);
        const raw = allocateReservedPlaces(
          registrations
            .filter((row) => row.tableId === old.id)
            .map((row) => ({
              ...row,
              status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
            })),
          planningSeatCapacity(old, event.planningMode),
          this.preserveSeatOrder(event, old),
        ).seated;
        if (
          [rows, raw].some((order) =>
            order.some((row, index) => row.locked && (row.seatIndex ?? index) >= table.maxPlayers),
          )
        )
          throw new CommunityError(409, "LOCKED_SEAT_PROTECTED");
      }
    }
    if (!merged.length || merged.length > 20) throw new CommunityError(400, "EVENT_TABLE_LIMIT");
    const active = registrations.filter((row) => merged.some((table) => table.id === row.tableId));
    const hasAccepted = active.some((row) => row.status === "ACCEPTED");
    const dateReplaced =
      event.dates.length === 1 &&
      next.dates.length === 1 &&
      eventDateWall(event, event.dates[0]) !== eventDateWall(next, next.dates[0]);
    const oldVenue = event.locations[0];
    const newVenue = next.locations[0];
    const locationReplaced =
      event.locations.length === 1 &&
      next.locations.length === 1 &&
      (oldVenue.address !== newVenue.address ||
        oldVenue.latitude !== newVenue.latitude ||
        oldVenue.longitude !== newVenue.longitude);
    if (group?.type === "PUBLIC" || next.dates.length !== 1) delete next.dateVoteRequired;
    else if (hasAccepted && dateReplaced) next.dateVoteRequired = true;
    if (group?.type === "PUBLIC" || next.locations.length !== 1) delete next.locationVoteRequired;
    else if (hasAccepted && locationReplaced) next.locationVoteRequired = true;

    const replacedSingletonGames = new Set<string>();
    for (const table of edits) {
      const previous = currentTables.find((row) => row.id === table.id);
      if (!previous || table.games.length !== 1) continue;
      if (previous.games.length === 1 && previous.games[0].gameId !== table.games[0].gameId)
        replacedSingletonGames.add(table.id);
      const replacesGame = replacedSingletonGames.has(table.id);
      if (
        previous.gameVoteRequired ||
        (replacesGame &&
          active.some((row) => row.tableId === table.id && row.status === "ACCEPTED"))
      )
        table.gameVoteRequired = true;
    }
    if (group?.type === "PUBLIC" && active.length) {
      const changed =
        eventDateWall(event, event.dates[0]) !== eventDateWall(next, next.dates[0]) ||
        event.locations[0].id !== next.locations[0].id ||
        event.endsAt !== next.endsAt ||
        event.timeZone !== next.timeZone;
      if (changed) throw new CommunityError(409, "PUBLIC_SCHEDULE_HAS_REGISTRATIONS");
      for (const table of edits) {
        const old = currentTables.find((row) => row.id === table.id);
        if (!old || !active.some((row) => row.tableId === table.id)) continue;
        const a = this.tableInterval(event, old, "PUBLIC"),
          b = this.tableInterval(next, table, "PUBLIC");
        if (
          a.startsAt !== b.startsAt ||
          (!replacedSingletonGames.has(table.id) &&
            (a.endsAt !== b.endsAt ||
              ((old.games.length === 1 || table.games.length === 1) &&
                old.games[0].gameId !== table.games[0].gameId)))
        )
          throw new CommunityError(409, "PUBLIC_SCHEDULE_HAS_REGISTRATIONS");
      }
    }
    this.validateOverlaps(next, group, merged, active);
    for (const tableId of input.removedTableIds)
      await this.events.removeTable(tableId, next.updatedAt);
    for (const table of edits) {
      const previous = currentTables.find((row) => row.id === table.id);
      if (previous && previous.maxPlayers !== table.maxPlayers) {
        const indexed = await this.materializeSeatOrder(event, group, previous);
        for (const row of indexed)
          if (typeof row.seatIndex === "number" && row.seatIndex >= table.maxPlayers)
            await this.events.saveRegistration({
              ...row,
              seatIndex: null,
              version: row.version + 1,
              updatedAt: next.updatedAt,
            });
        delete table.seatedCapacity;
      }
      await this.events.saveTable(table);
      await this.events.retainGameVotes(
        table.id,
        replacedSingletonGames.has(table.id) ? [] : table.games.map((game) => game.gameId),
      );
    }
    await this.events.retainChoiceVotes(
      id,
      dateReplaced ? [] : next.dates.map((row) => row.id),
      locationReplaced ? [] : next.locations.map((row) => row.id),
    );
    await this.events.save(next);
    await this.notifications.retargetItems(
      removedNotificationItems(event, next, currentTables, merged),
    );
    await this.notifyEdits(
      event,
      next,
      group,
      userId,
      currentTables,
      merged,
      registrations,
      acceptedProposal,
    );
    const plan = await this.saveSituation(next, group, userId);
    for (const table of edits)
      await this.notifyDemonstratorChange(
        next,
        table,
        userId,
        currentTables.find(({ id }) => id === table.id)?.demonstratorUserId,
      );
    for (const table of merged) {
      const before = oldSeatSnapshots.get(table.id);
      if (!before?.size) continue;
      const { rows } = await this.seatOrder(next, group, table, plan);
      await this.notifySeatChanges(next, table, userId, before, rows);
    }
    return this.response(
      next,
      group,
      userId,
      await this.events.userRegistrations(id, userId),
      true,
    );
  }
  private async tableResponse(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    userId: string,
    proposal?: EventAgreement | null,
    includeProfiles = false,
    readOnly = false,
    redactEmails = false,
    preparedPlanning?: EventAgreementInput,
    includeGameVoteVoters = false,
  ): Promise<PlannedTableResponse> {
    const allRegistrations = await this.events.allRegistrations(event.id);
    const registrations = allRegistrations.filter((row) => row.tableId === table.id);
    const ownRegistration = registrations.find((row) => row.userId === userId);
    const my = ownRegistration ? visibleTableRegistration(ownRegistration) : null;
    const cardPlanningInput =
      event.status === "PLANNING"
        ? (preparedPlanning ??
          (await this.agreementInput(event, group, undefined, allRegistrations)))
        : undefined;
    const plan =
      proposal === undefined && cardPlanningInput
        ? calculateEventAgreement(cardPlanningInput)
        : proposal;
    const selected = plan?.agreed
      ? plan.includedTables.find((row) => row.tableId === table.id)?.participantIds
      : undefined;
    const base = projectReservedPlaces(
      registrations.map((row) => ({
        ...row,
        status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
      })),
      planningSeatCapacity(table, event.planningMode),
      selected,
      this.preserveSeatOrder(event, table),
    );
    const games = await this.games.findByIds(table.games.map((game) => game.gameId));
    const planning = !readOnly && event.status === "PLANNING";
    const open = planning && !publicBookingIsClosed(event, group?.type ?? null, Date.now());
    const ratingChanges =
      table.results && table.rankingEnabled && table.confirmed
        ? await this.ratings.forTable(table.id, table.confirmed.gameId)
        : [];
    const winnerIds =
      table.results?.entries
        .filter((row) => row.rank === 1 && row.score !== null)
        .map((row) => row.userId) ?? [];
    const canManage = !readOnly && (await this.manager(event, group, userId));
    const accepted = registrations.filter((row) => row.status === "ACCEPTED");
    const guestNames = new Map(
      accepted.flatMap((row) =>
        row.kind === "GUEST" && row.guestName ? [[row.userId, row.guestName] as const] : [],
      ),
    );
    for (const guest of table.confirmed?.guestPlayers ?? [])
      guestNames.set(guest.participantId, guest.name);
    const gameIds = table.games.map((game) => String(game.gameId));
    const namedVotes =
      includeGameVoteVoters &&
      !readOnly &&
      eventOptionsRequireVote(table.games, table.gameVoteRequired) &&
      (canManage || my?.status === "ACCEPTED");
    const voters = namedVotes
      ? accepted.filter((row) =>
          gameIds.some((id) => {
            const vote = row.gameVotes[id];
            return vote === "YES" || vote === "IF_NEEDED" || vote === "NO";
          }),
        )
      : [];
    const profileIds =
      includeProfiles && table.results ? (table.confirmed?.playerIds ?? []) : winnerIds;
    const identityIds = [
      ...new Set([
        ...profileIds,
        ...voters.map((row) => row.userId),
        ...(includeProfiles && my ? [userId] : []),
        ...(table.demonstratorUserId ? [table.demonstratorUserId] : []),
      ]),
    ].filter((id) => !isGuestParticipantId(id));
    const winnerProfiles = identityIds.length ? await this.users.findByIds(identityIds) : [];
    const demonstrator = winnerProfiles.find((row) => row.clerkId === table.demonstratorUserId);
    const myProfile =
      includeProfiles && my ? winnerProfiles.find((row) => row.clerkId === userId) : undefined;
    const resultProfiles =
      includeProfiles && (table.results || table.confirmed?.guestPlayers?.length)
        ? (table.results
            ? profileIds
            : (table.confirmed?.guestPlayers ?? []).map((guest) => guest.participantId)
          ).map((userId) => {
            const profile = winnerProfiles.find((row) => row.clerkId === userId);
            const guestName = guestNames.get(userId);
            return {
              userId,
              name: guestName ?? publicUserName(profile, userId),
              ...(guestName ? { guestName } : {}),
              username: profile?.username ?? null,
              email: readOnly || redactEmails ? null : (profile?.email ?? null),
              avatarUrl: profile?.avatarUrl ?? null,
            };
          })
        : undefined;
    const groupRatingChanges =
      table.results && table.rankingEnabled && table.confirmed && event.groupId
        ? await this.ratings.forTable(table.id, table.confirmed.gameId, event.groupId)
        : [];
    const winners = winnerIds.map((userId) => {
      const profile = winnerProfiles.find((row) => row.clerkId === userId);
      const guestName = guestNames.get(userId);
      return {
        userId,
        name: guestName ?? publicUserName(profile, userId),
        ...(guestName ? { guestName } : {}),
        avatarUrl: profile?.avatarUrl ?? null,
      };
    });
    const myPosition = tableRegistrationPosition(
      event.status,
      my,
      base.seated.map((row) => row.id),
      table.confirmed?.playerIds ?? [],
    );
    const ownAvailability =
      event.status !== "PLANNING" &&
      table.confirmed &&
      my?.status === "ACCEPTED" &&
      !table.confirmed.playerIds.includes(userId) &&
      !readOnly
        ? await this.events.voter(event.id, userId)
        : undefined;
    let gameVoteVoters: PlannedTableResponse["gameVoteVoters"];
    if (namedVotes) {
      const adminId = group?.adminUserId ?? event.adminUserId;
      const managers = new Set(
        group && voters.some((row) => !isGuestParticipantId(row.userId))
          ? await this.groups.managerIds(group)
          : [adminId],
      );
      const demonstrators = new Set(table.demonstratorUserId ? [table.demonstratorUserId] : []);
      const seated = new Set(
        event.status === "PLANNING"
          ? base.seated.map((row) => row.userId)
          : table.confirmed?.playerIds,
      );
      gameVoteVoters = namedOptionVotes(
        gameIds,
        voters.map((row) => ({
          userId: row.userId,
          guestName: row.guestName,
          role: voterRole(row.userId, adminId, managers, demonstrators, seated),
          votes: row.gameVotes,
        })),
        new Map(winnerProfiles.map((row) => [row.clerkId, row])),
      );
    }
    const { resultDraft, seatOrderVersion: _seatOrderVersion, ...visibleTable } = table;
    const confirmedGameId = confirmedTableGameId(event.status, table);
    const confirmedGameName = games.find((game) => game.id === confirmedGameId)?.name;
    return {
      ...visibleTable,
      ...tableTitleProjection(table.order, confirmedGameName),
      cardSummary: tableCardSummary(
        event,
        table,
        readOnly ? "" : userId,
        readOnly ? null : my,
        winnerIds.map((id) => {
          const guestName = guestNames.get(id);
          return {
            userId: id,
            username: winnerProfiles.find((profile) => profile.clerkId === id)?.username ?? null,
            ...(guestName ? { guestName } : {}),
          };
        }),
        cardPlanningInput && plan ? { input: cardPlanningInput, agreement: plan } : undefined,
        ownAvailability,
        confirmedGameName,
      ),
      canManage,
      managementRole: canManage
        ? (group?.adminUserId ?? event.adminUserId) === userId
          ? "admin"
          : "moderator"
        : null,
      readOnly,
      ...(!readOnly && canManage && event.status === "CONFIRMED" && table.confirmed && resultDraft
        ? { resultDraft }
        : {}),
      winners,
      resultProfiles,
      groupRatingChanges,
      ratingChanges,
      myPosition: readOnly ? null : myPosition,
      ...(event.status === "PLANNING"
        ? {
            occupiedSeatIndices: base.seated.map((row, index) => row.seatIndex ?? index),
          }
        : {}),
      eventName: event.name,
      eventVersion: event.version,
      eventSchedule: eventRecordSchedulePreview(event),
      groupName: group?.approved?.name ?? null,
      acceptedCount: accepted.length,
      pendingRegistrationCount: registrations.filter((row) => row.status === "PENDING").length,
      demonstratorName:
        table.demonstratorGuestName ?? (demonstrator ? publicUserName(demonstrator) : null),
      demonstratorAvatarUrl: demonstrator?.avatarUrl ?? null,
      bookingClosesAt: event.bookingClosesAt,
      groupId: event.groupId,
      groupType: group?.type ?? null,
      eventStatus: event.status,
      adminUserId: event.adminUserId,
      myRegistration: readOnly
        ? null
        : my && myProfile
          ? {
              ...my,
              seatIndex: reservedSeatIndex(base.seated, my.id),
              name: myProfile.name ?? null,
              username: myProfile.username ?? null,
              avatarUrl: myProfile.avatarUrl ?? null,
              email: myProfile.email ?? null,
            }
          : my
            ? { ...my, seatIndex: reservedSeatIndex(base.seated, my.id) }
            : null,
      seatedCount:
        event.status !== "PLANNING"
          ? (table.confirmed?.playerIds.length ?? 0)
          : base.seated.filter((row) => row.status === "ACCEPTED").length,
      pendingCount:
        event.status === "PLANNING"
          ? base.seated.filter((row) => row.status === "PENDING").length
          : 0,
      waitingCount:
        event.status === "PLANNING"
          ? base.waiting.length
          : registrations.filter((row) => !table.confirmed?.playerIds.includes(row.userId)).length,
      canRegister:
        (open ||
          (readOnly &&
            eventRecordVisibility(event, group?.type ?? null) === "PUBLIC" &&
            event.status === "PLANNING" &&
            !publicBookingIsClosed(event, group?.type ?? null, Date.now()))) &&
        !my &&
        (Boolean(group) || event.adminUserId === userId),
      canRespond: planning && my?.status === "PENDING" && my.kind === "INVITATION",
      canLeave: open && my?.status === "ACCEPTED",
      canInvite: planning && canManage,
      canProposeGames:
        !canManage &&
        open &&
        group?.type !== "PUBLIC" &&
        Boolean(table.allowParticipantGames) &&
        my?.status === "ACCEPTED" &&
        myPosition === "SEATED",
      ...(includeProfiles && !readOnly
        ? {
            gameVoteCounts: eventVoteCounts(
              gameIds,
              accepted.map((row) => row.gameVotes),
            ),
          }
        : {}),
      ...(gameVoteVoters ? { gameVoteVoters } : {}),
      gamesDetail: games.map((game) => ({
        id: game.id,
        name: game.name,
        imageUrl: game.image ?? null,
        year: game.yearPublished ?? null,
        bayesAverage: game.bayesAverage ?? null,
        average: game.average ?? null,
        rank: game.rank ?? null,
        minPlayers: game.minPlayers ?? null,
        maxPlayers: game.maxPlayers ?? null,
        minPlayMinutes: game.minPlayMinutes ?? null,
        maxPlayMinutes: game.maxPlayMinutes ?? null,
        ...(game.categories !== undefined ? { categories: game.categories } : {}),
        ...(game.averageWeight != null ? { averageWeight: game.averageWeight } : {}),
        ...(game.suggestedPlayers ? { suggestedPlayers: game.suggestedPlayers } : {}),
      })),
    };
  }
  async invitationCandidates(
    userId: string,
    eventId: string,
    tableId: string,
    page: EventRecordPage,
  ) {
    const { event, group } = await this.context(userId, eventId, false, true);
    this.open(event, group);
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== eventId) throw new CommunityError(404, "TABLE_NOT_FOUND");
    const rows = await this.events.invitationCandidates(group, userId, tableId, page);
    // Same session: read sequentially and reuse the write guard's policy without hiding candidates.
    const tables = group?.type === "PUBLIC" ? await this.events.allTables(event.id) : [];
    const registrations =
      group?.type === "PUBLIC" ? await this.events.allRegistrations(event.id) : [];
    return {
      items: rows.slice(0, page.limit).map(
        (row): TableInviteeResponse => ({
          invitationBlockReason:
            group?.type === "PUBLIC" &&
            hasPublicTableConflict(event, tables, registrations, table, row.clerkId)
              ? "TABLE_TIME_CONFLICT"
              : null,
          id: row.clerkId,
          name: row.name || row.username || row.clerkId,
          username: row.username ?? null,
          email: group ? null : (row.email ?? null),
          avatarUrl: row.avatarUrl ?? null,
        }),
      ),
      nextCursor: rows.length > page.limit ? rows[page.limit - 1].clerkId : null,
      eventVersion: event.version,
    };
  }
  async tableDetail(
    userId: string,
    eventId: string,
    tableId: string,
    includeGameVoteVoters = true,
  ) {
    const { event, group, own, readOnly, sharedResultsOnly, outsideGroup, personalOnly } =
      await this.context(userId, eventId, false, false, true);
    const table = await this.events.table(tableId);
    if (
      !table ||
      table.eventId !== eventId ||
      (personalOnly && !isFrozenTableParticipant(table, userId)) ||
      (sharedResultsOnly && (!table.confirmed || !table.results))
    )
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    const response = await this.tableResponse(
      event,
      group,
      table,
      userId,
      undefined,
      true,
      readOnly,
      outsideGroup,
      undefined,
      includeGameVoteVoters,
    );
    return personalOnly
      ? personalTableProjection(
          response,
          own.find((row) => row.tableId === tableId) ?? null,
          userId,
        )
      : sharedResultsOnly
        ? sharedTableResults(response)
        : response;
  }
  async tableLeaderboard(
    userId: string,
    eventId: string,
    tableId: string,
    page: Pick<EventRecordPage, "limit" | "cursor">,
  ): Promise<TableLeaderboardResponse> {
    const { event, sharedResultsOnly, personalOnly } = await this.context(
      userId,
      eventId,
      false,
      false,
      true,
    );
    if (sharedResultsOnly) throw new CommunityError(403, "EVENT_RESULTS_ONLY");
    const table = await this.events.table(tableId);
    if (
      !table ||
      table.eventId !== eventId ||
      (personalOnly && !isFrozenTableParticipant(table, userId))
    )
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (event.status === "PLANNING" || !table.confirmed)
      throw new CommunityError(409, "TABLE_NOT_CONFIRMED");
    const { gameId, playerIds } = table.confirmed;
    const registeredPlayers = playerIds.filter((id) => !isGuestParticipantId(id));
    const ratingGroupId = personalOnly ? null : event.groupId;
    // Same transaction session: snapshot, genuine Table statistics and profiles run sequentially.
    const ratings = await this.ratings.currentForPlayers(registeredPlayers, gameId, ratingGroupId);
    const ordered = ratings.sort((a, b) => b.score - a.score || a.userId.localeCompare(b.userId));
    const offset = Number(page.cursor ?? 0),
      selected = ordered.slice(offset, offset + page.limit);
    const stats = await this.ratings.tableStats(
      selected.map((row) => row.userId),
      gameId,
      ratingGroupId,
    );
    const profiles = await this.users.findByIds(selected.map((row) => row.userId));
    const globalRatings = ratingGroupId
      ? await this.ratings.currentForPlayers(
          selected.map((row) => row.userId),
          gameId,
        )
      : selected;
    return {
      gameId,
      scope: ratingGroupId ? "GROUP" : "GLOBAL",
      items: selected.map((row) => {
        const profile = profiles.find((value) => value.clerkId === row.userId),
          counters = stats.get(row.userId);
        return {
          ...row,
          globalRating: globalRatings.find((value) => value.userId === row.userId),
          ...(ratingGroupId
            ? { groupRating: { score: row.score, provisional: row.provisional } }
            : {}),
          name: publicUserName(profile, row.userId),
          username: profile?.username ?? null,
          avatarUrl: profile?.avatarUrl ?? null,
          gamesPlayed: counters?.gamesPlayed ?? 0,
          gamesWon: counters?.gamesWon ?? 0,
          nd: counters?.nd ?? 0,
        };
      }),
      nextCursor: offset + page.limit < ordered.length ? String(offset + page.limit) : null,
    };
  }
  async tables(userId: string, eventId: string, page: EventRecordPage) {
    const { event, group, own, readOnly, sharedResultsOnly, personalOnly } = await this.context(
      userId,
      eventId,
      false,
      false,
      true,
    );
    const eligible = (await this.events.allTables(eventId)).filter(
      (table) =>
        (!sharedResultsOnly || (table.confirmed && table.results)) &&
        (!personalOnly || isFrozenTableParticipant(table, userId)),
    );
    const query = page.query?.toLocaleLowerCase();
    const gameNames = query ? await this.confirmedGameNames(event, eligible) : undefined;
    const rows = query
      ? eligible.filter((table) => {
          const gameName = gameNames?.get(table.confirmed?.gameId ?? 0);
          const title = tableTitleProjection(table.order, gameName).name.toLocaleLowerCase();
          return (
            title.includes(query) || (!gameName && `tavolo #${table.order + 1}`.includes(query))
          );
        })
      : eligible;
    const after = page.cursor ? rows.filter((row) => row.order > Number(page.cursor)) : rows;
    const items: PlannedTableResponse[] = [];
    const preparedPlanning =
      event.status === "PLANNING" ? await this.agreementInput(event, group) : undefined;
    const proposal = preparedPlanning ? calculateEventAgreement(preparedPlanning) : null;
    for (const row of after.slice(0, page.limit)) {
      const response = await this.tableResponse(
        event,
        group,
        row,
        userId,
        proposal,
        false,
        readOnly,
        false,
        preparedPlanning,
      );
      items.push(
        personalOnly
          ? personalTableProjection(
              response,
              own.find((item) => item.tableId === row.id) ?? null,
              userId,
            )
          : sharedResultsOnly
            ? sharedTableResults(response)
            : response,
      );
    }
    return {
      items,
      nextCursor: after.length > page.limit ? String(items[items.length - 1].order) : null,
    };
  }
  async personalTables(userId: string, page: PersonalTablePage) {
    const items: PlannedTableResponse[] = [];
    let cursor = page.cursor;
    let nextCursor: string | null = null;
    // Agreement can move accepted players between seats and queue. Reuse the canonical projection
    // in bounded source chunks, before emitting a page; never filter an already paginated UI page.
    // ponytail: sparse sections can scan extra chunks; materialize agreement positions only if measured necessary.
    while (true) {
      const rows = await this.events.personalTables(userId, { ...page, cursor });
      for (const row of rows.slice(0, page.limit)) {
        const table = await this.tableDetail(userId, row.eventId, row.id, false);
        if (
          page.section
            ? personalTableSection(table, userId) !== page.section
            : table.eventStatus !== "TERMINATED" ||
              !table.confirmed ||
              !(isFrozenTableParticipant(table, userId) || table.canManage)
        )
          continue;
        if (items.length === page.limit) return { items, nextCursor };
        items.push(table);
        nextCursor = personalTableCursor(row, page.sort);
      }
      if (rows.length <= page.limit) return { items, nextCursor: null };
      cursor = personalTableCursor(rows[page.limit - 1], page.sort);
    }
  }
  private async registrationTarget(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    target: string,
    kind: "INVITATION" | "SELF",
  ) {
    if (!(await this.users.findById(target))) throw new CommunityError(404, "USER_NOT_FOUND");
    if (group) {
      if (kind === "SELF" && eventRecordVisibility(event, group.type) === "PUBLIC") {
        if (groupBanIsActive(await this.groups.ban(group.id, target), Date.now()))
          throw new CommunityError(403, "GROUP_BANNED");
      } else await this.member(group, target);
    } else if (
      target !== event.adminUserId &&
      (kind === "SELF" ||
        !(await this.relationships.isFriend(event.adminUserId, target)) ||
        (await this.relationships.isBlocked(event.adminUserId, target)))
    )
      throw new CommunityError(403, "CONFIRMED_FRIEND_REQUIRED");
    const current = await this.events.userRegistration(table.id, target);
    if (current?.status === "ACCEPTED" || current?.status === "PENDING")
      throw new CommunityError(409, "REGISTRATION_ALREADY_ACTIVE");
    if (
      group?.type === "PUBLIC" &&
      hasPublicTableConflict(
        event,
        await this.events.allTables(event.id),
        await this.events.allRegistrations(event.id),
        table,
        target,
      )
    )
      throw new CommunityError(409, "TABLE_TIME_CONFLICT");
    return current;
  }
  /** Voluntary enrollment commits this Table's game choices with any initial PRIVATE preferences. */
  async join(
    userId: string,
    eventId: string,
    tableId: string,
    input?: JoinTableInput,
    linkInviter?: string,
  ) {
    const { group, own } = await this.context(userId, eventId, true, false, false, true);
    const availability = input?.availability;
    if (group?.type !== "PUBLIC" && !availability && !hasOtherAcceptedTable(own, tableId))
      throw new CommunityError(400, "EVENT_AVAILABILITY_REQUIRED");
    if (group?.type === "PUBLIC" && availability)
      throw new CommunityError(400, "EVENT_AVAILABILITY_NOT_REQUIRED");
    if (!input) throw new CommunityError(400, "TABLE_GAME_AVAILABILITY_REQUIRED");
    return this.register(userId, eventId, tableId, undefined, input, linkInviter);
  }
  private validateParticipation(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    input: JoinTableInput,
  ) {
    if (input.version !== event.version) throw new CommunityError(409, "EVENT_CHANGED");
    if (
      !eventOptionVotesAreComplete(
        table.games.map((game) => ({ id: String(game.gameId) })),
        input.gameVotes ?? {},
        table.gameVoteRequired,
      )
    )
      throw new CommunityError(400, "INVALID_JOIN_GAME_VOTES");
    const availability = input.availability;
    if (availability) {
      if (group?.type === "PUBLIC") throw new CommunityError(400, "INVALID_JOIN_AVAILABILITY");
      if (availability.version !== event.version) throw new CommunityError(409, "EVENT_CHANGED");
      if (!eventJoinAvailabilityIsComplete(event, availability))
        throw new CommunityError(400, "INVALID_JOIN_AVAILABILITY");
    }
  }
  async register(
    userId: string,
    eventId: string,
    tableId: string,
    target?: string,
    input?: JoinTableInput,
    linkInviter?: string,
  ) {
    const { event, group } = await this.context(
      userId,
      eventId,
      true,
      target !== undefined,
      false,
      target === undefined,
    );
    this.open(event, group, target === undefined);
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== eventId) throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (target === userId) throw new CommunityError(400, "USE_SELF_REGISTRATION");
    const user = target ?? userId,
      kind = target === undefined ? ("SELF" as const) : ("INVITATION" as const);
    const previous = await this.registrationTarget(event, group, table, user, kind);
    const availability = input?.availability;
    if (input) {
      if (target) throw new CommunityError(400, "INVALID_JOIN_AVAILABILITY");
      this.validateParticipation(event, group, table, input);
    }
    const seatIndex = await this.nextTableSeat(event, group, table);
    const at = new Date().toISOString();
    const row: TableRegistration = {
      id: randomUUID(),
      eventId,
      tableId,
      userId: user,
      kind,
      seatIndex,
      status: kind === "SELF" ? "ACCEPTED" : "PENDING",
      priorityAt: at,
      sequence: event.nextPriority++,
      version: (previous?.version ?? 0) + 1,
      gameVotes: input
        ? eventVotingChoices(
            table.games.map((game) => ({ id: String(game.gameId) })),
            input.gameVotes,
            table.gameVoteRequired,
          )
        : {},
      createdAt: at,
      updatedAt: at,
    };
    await this.events.saveRegistration(
      kind === "INVITATION" ? { ...row, inviterUserId: userId } : row,
    );
    if (availability)
      await this.events.saveVoter({
        eventId,
        userId,
        dateVotes: eventVotingChoices(event.dates, availability.dateVotes, event.dateVoteRequired),
        locationVotes: eventVotingChoices(
          event.locations,
          availability.locationVotes,
          event.locationVoteRequired,
        ),
        updatedAt: at,
      });
    event.version++;
    event.updatedAt = at;
    await this.events.save(event);
    if (kind === "INVITATION")
      await this.notifyTable("table_invitation", event, table, userId, [user]);
    else await this.notifyBooking(event, group, table, userId, linkInviter ? [linkInviter] : []);
    const plan = await this.saveSituation(event, group, userId);
    const allocated = await this.seatOrder(event, group, table, plan);
    return {
      ...row,
      seatIndex: allocated.rows.find((entry) => entry.id === row.id)?.seatIndex ?? null,
      eventVersion: event.version,
    };
  }
  private async nextTableSeat(event: EventRecord, group: GroupRecord | null, table: TableRecord) {
    const indexed = await this.materializeSeatOrder(event, group, table);
    const occupied = new Set(
      indexed.flatMap((row) => (typeof row.seatIndex === "number" ? [row.seatIndex] : [])),
    );
    let slot = 0;
    while (occupied.has(slot)) slot++;
    return slot < table.maxPlayers ? slot : null;
  }
  private async guestTable(userId: string, eventId: string, tableId: string, lock: boolean) {
    const { event, group } = await this.context(userId, eventId, lock, true);
    this.open(event, group);
    if (group?.type === "PUBLIC") throw new CommunityError(403, "GUESTS_REQUIRE_PRIVATE_GROUP");
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== eventId) throw new CommunityError(404, "TABLE_NOT_FOUND");
    return { event, group, table };
  }
  private async tableGuest(eventId: string, tableId: string, registrationId: string) {
    const row = await this.events.registration(registrationId);
    if (
      !row ||
      row.eventId !== eventId ||
      row.tableId !== tableId ||
      row.kind !== "GUEST" ||
      row.status !== "ACCEPTED" ||
      !row.guestName
    )
      throw new CommunityError(404, "GUEST_REGISTRATION_NOT_FOUND");
    return { ...row, guestName: row.guestName };
  }
  async addGuest(userId: string, eventId: string, tableId: string, input: AddTableGuestInput) {
    const { event, group, table } = await this.guestTable(userId, eventId, tableId, true);
    const previous = await this.events.registration(input.requestId);
    if (previous) {
      if (
        previous.eventId !== eventId ||
        previous.tableId !== tableId ||
        previous.kind !== "GUEST" ||
        previous.guestName !== input.name
      )
        throw new CommunityError(409, "GUEST_REQUEST_CONFLICT");
      const allocation = await this.seatOrder(event, group, table);
      return {
        ...visibleTableRegistration(previous),
        seatIndex: allocation.rows.find((row) => row.id === previous.id)?.seatIndex ?? null,
        eventVersion: event.version,
      };
    }
    const at = new Date().toISOString();
    const row: TableRegistration = {
      id: input.requestId,
      eventId,
      tableId,
      userId: `guest:${randomUUID()}`,
      kind: "GUEST",
      guestName: input.name,
      seatIndex: await this.nextTableSeat(event, group, table),
      status: "ACCEPTED",
      priorityAt: at,
      sequence: event.nextPriority++,
      version: 1,
      gameVotes: {},
      createdAt: at,
      updatedAt: at,
    };
    try {
      await this.events.saveRegistration(row, input.email);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000)
        throw new CommunityError(409, "GUEST_REQUEST_CONFLICT");
      throw error;
    }
    event.version++;
    event.updatedAt = at;
    await this.events.save(event);
    const plan = await this.saveSituation(event, group, userId);
    const allocation = await this.seatOrder(event, group, table, plan);
    return {
      ...row,
      seatIndex: allocation.rows.find((entry) => entry.id === row.id)?.seatIndex ?? null,
      eventVersion: event.version,
    };
  }
  private async currentGuestVotes(
    guest: TableRegistration & { guestName: string },
  ): Promise<TableGuestVotes> {
    const availability = await this.events.voter(guest.eventId, guest.userId);
    return {
      guestName: guest.guestName,
      gameVotes: guest.gameVotes,
      dateVotes: availability?.dateVotes ?? {},
      locationVotes: availability?.locationVotes ?? {},
    };
  }
  async guestVotes(
    userId: string,
    eventId: string,
    tableId: string,
    registrationId: string,
  ): Promise<TableGuestVotes> {
    await this.guestTable(userId, eventId, tableId, false);
    return this.currentGuestVotes(await this.tableGuest(eventId, tableId, registrationId));
  }
  async voteForGuest(
    userId: string,
    eventId: string,
    tableId: string,
    registrationId: string,
    input: ChangeEventVoteInput | SaveTableGuestVotesInput,
  ) {
    const { event, group } = await this.guestTable(userId, eventId, tableId, true);
    const guest = await this.tableGuest(eventId, tableId, registrationId);
    const votes = "votes" in input ? input.votes : [input];
    if (votes.some((vote) => vote.kind === "game" && vote.tableId !== tableId))
      throw new CommunityError(400, "INVALID_VOTE_OPTION");
    await this.recordVotes(event, group, userId, guest.userId, [guest], votes);
    return this.currentGuestVotes(await this.tableGuest(eventId, tableId, registrationId));
  }

  async registrationAction(
    userId: string,
    registrationId: string,
    input: DecideTableRegistrationInput,
    linkInviter?: string,
  ) {
    const initial = await this.events.registration(registrationId);
    if (!initial) throw new CommunityError(404, "REGISTRATION_NOT_FOUND");
    const { event, group } = await this.context(userId, initial.eventId, true);
    this.open(event, group);
    const row = await this.events.registration(registrationId);
    if (
      !row ||
      row.version !== input.version ||
      (row.status !== "PENDING" && row.status !== "ACCEPTED")
    )
      throw new CommunityError(409, "REGISTRATION_CHANGED");
    const own = row.userId === userId,
      admin = await this.manager(event, group, userId);
    if (input.action === "cancel" || (input.action === "remove" && own))
      this.open(event, group, true);
    let acceptedGameVotes = row.gameVotes;
    let status: TableRegistration["status"];
    if (input.action === "accept" || input.action === "decline") {
      if (!own || row.kind !== "INVITATION" || row.status !== "PENDING")
        throw new CommunityError(403, "INVITATION_RECIPIENT_REQUIRED");
      if (input.action === "accept") {
        if (group) await this.member(group, userId);
        else if (await this.relationships.isBlocked(event.adminUserId, userId))
          throw new CommunityError(403, "BLOCKED_PARTICIPANT");
        const table = await this.events.table(row.tableId);
        if (!table || table.eventId !== event.id) throw new CommunityError(404, "TABLE_NOT_FOUND");
        const participation = input.participation;
        if (!participation) throw new CommunityError(400, "TABLE_GAME_AVAILABILITY_REQUIRED");
        if (group?.type !== "PUBLIC" && !participation.availability)
          throw new CommunityError(400, "EVENT_AVAILABILITY_REQUIRED");
        this.validateParticipation(event, group, table, participation);
        acceptedGameVotes = eventVotingChoices(
          table.games.map((game) => ({ id: String(game.gameId) })),
          participation.gameVotes,
          table.gameVoteRequired,
        );
        if (
          group?.type === "PUBLIC" &&
          hasPublicTableConflict(
            event,
            await this.events.allTables(event.id),
            await this.events.allRegistrations(event.id),
            table,
            userId,
          )
        )
          throw new CommunityError(409, "TABLE_TIME_CONFLICT");
      }
      status = input.action === "accept" ? "ACCEPTED" : "DECLINED";
    } else {
      if (
        (input.action === "cancel" && (!own || row.status !== "ACCEPTED")) ||
        (input.action === "remove" && !admin)
      )
        throw new CommunityError(403, "REGISTRATION_ACTION_FORBIDDEN");
      status = "CANCELLED";
    }
    const table = await this.events.table(row.tableId);
    if (!table) throw new CommunityError(404, "TABLE_NOT_FOUND");
    const indexed = await this.materializeSeatOrder(event, group, table);
    const before = status === "CANCELLED" ? this.seatSnapshot(indexed) : undefined;
    const next = {
      ...row,
      seatIndex: indexed.find((entry) => entry.id === row.id)!.seatIndex,
      status,
      version: row.version + 1,
      updatedAt: new Date().toISOString(),
      ...(input.action === "accept" ? { gameVotes: acceptedGameVotes } : {}),
    };
    await this.events.saveRegistration(next);
    if (status === "CANCELLED" && row.status === "ACCEPTED") {
      const remaining = await this.events.userRegistrations(event.id, row.userId);
      await this.events.removePendingProposals(
        event.id,
        row.userId,
        remaining.some((entry) => entry.status === "ACCEPTED") ? row.tableId : undefined,
      );
    }
    const revoked =
      !own && row.kind === "INVITATION" && row.status === "PENDING" && status === "CANCELLED";
    if (revoked || (own && (input.action === "accept" || input.action === "decline")))
      await this.notifications.acknowledgeItems(
        row.userId,
        [notificationItemId(row.tableId, "invitation", undefined, "table")],
        input.attentionThrough ?? new Date().toISOString(),
        true,
      );
    if (input.action === "accept" && input.participation.availability)
      await this.events.saveVoter({
        eventId: event.id,
        userId,
        dateVotes: eventVotingChoices(
          event.dates,
          input.participation.availability.dateVotes,
          event.dateVoteRequired,
        ),
        locationVotes: eventVotingChoices(
          event.locations,
          input.participation.availability.locationVotes,
          event.locationVoteRequired,
        ),
        updatedAt: next.updatedAt,
      });
    event.version++;
    event.updatedAt = next.updatedAt;
    await this.events.save(event);
    if (input.action === "accept" || input.action === "decline") {
      const inviter =
        row.inviterUserId ??
        (await this.notifications.findTableInviter(
          row.userId,
          `/events/${event.id}/tables/${table.id}`,
          row.createdAt,
        ));
      const recipients = inviter ? [inviter] : [];
      if (input.action === "accept") {
        if (linkInviter) recipients.push(linkInviter);
        await this.notifyBooking(event, group, table, userId, recipients);
      } else if (recipients.length) {
        await this.notifyTable("table_invitation_declined", event, table, userId, recipients);
      }
    } else if (own && row.status === "ACCEPTED") {
      await this.notifyBookingWithdrawal(event, group, table, userId);
    } else if (revoked || row.status === "ACCEPTED") {
      await this.notifyTable(
        revoked ? "table_invitation_revoked" : "table_booking_removed",
        event,
        table,
        userId,
        [row.userId],
        undefined,
        { resourceHref: await this.eventRemovalNoticeHref(row.userId, event.id, table.id) },
      );
    }
    const plan = await this.saveSituation(event, group, userId);
    const allocated = await this.seatOrder(event, group, table, plan);
    if (before) await this.notifySeatChanges(event, table, userId, before, allocated.rows);
    return {
      ...visibleTableRegistration(next),
      seatIndex: allocated.rows.find((entry) => entry.id === next.id)?.seatIndex ?? null,
      eventVersion: event.version,
    };
  }
  async vote(userId: string, id: string, input: ChangeEventVoteInput) {
    const { event, group, own } = await this.context(userId, id, true);
    this.open(event, group);
    if (!own.some((row) => row.status === "ACCEPTED"))
      throw new CommunityError(403, "ACCEPTED_REGISTRATION_REQUIRED");
    await this.recordVotes(event, group, userId, userId, own, [input]);
    return this.response(
      event,
      group,
      userId,
      await this.events.userRegistrations(id, userId),
      true,
    );
  }
  private async recordVotes(
    event: EventRecord,
    group: GroupRecord | null,
    actor: string,
    participantId: string,
    registrations: TableRegistration[],
    votes: readonly ChangeEventVoteInput[],
  ) {
    const id = event.id;
    const at = new Date().toISOString();
    let table: TableRecord | null = null;
    let gameRegistration: TableRegistration | undefined;
    let availability: EventVoter | undefined;
    // Establish replacement positive choices before withdrawing the previous ones.
    const ordered = [
      ...votes.filter((vote) => vote.vote !== "NO"),
      ...votes.filter((vote) => vote.vote === "NO"),
    ];
    for (const input of ordered) {
      if ((input.vote as string) === "UNKNOWN") throw new CommunityError(400, "INVALID_VOTE");
      if (input.kind === "game") {
        if (!table) {
          table = await this.events.table(input.tableId);
          const current = registrations.find(
            (row) => row.tableId === input.tableId && row.status === "ACCEPTED",
          );
          if (current) {
            gameRegistration = {
              ...current,
              gameVotes: { ...current.gameVotes },
              version: current.version + 1,
              updatedAt: at,
            };
          }
        }
        if (!table || table.eventId !== id || table.id !== input.tableId || !gameRegistration)
          throw new CommunityError(403, "ACCEPTED_REGISTRATION_REQUIRED");
        if (!table.games.some((row) => row.gameId === input.gameId))
          throw new CommunityError(400, "INVALID_VOTE_OPTION");
        if (!eventOptionsRequireVote(table.games, table.gameVoteRequired))
          throw new CommunityError(409, "FIXED_OPTION");
        if (
          !eventAvailabilityVoteIsAllowed(
            table.games.map((game) => ({ id: String(game.gameId) })),
            gameRegistration.gameVotes,
            String(input.gameId),
            input.vote,
            table.gameVoteRequired,
          )
        )
          throw new CommunityError(409, "GAME_POSITIVE_AVAILABILITY_REQUIRED");
        gameRegistration.gameVotes[input.gameId] = input.vote;
      } else {
        if (group?.type === "PUBLIC") throw new CommunityError(409, "FIXED_OPTION");
        const options = input.kind === "date" ? event.dates : event.locations;
        if (!options.some((row) => row.id === input.optionId))
          throw new CommunityError(400, "INVALID_VOTE_OPTION");
        const requiresSingleVote =
          input.kind === "date" ? event.dateVoteRequired : event.locationVoteRequired;
        if (!eventOptionsRequireVote(options, requiresSingleVote))
          throw new CommunityError(409, "FIXED_OPTION");
        availability ??= (await this.events.voter(id, participantId)) ?? {
          eventId: id,
          userId: participantId,
          dateVotes: {},
          locationVotes: {},
          updatedAt: at,
        };
        const key = input.kind === "date" ? "dateVotes" : "locationVotes";
        if (
          !eventAvailabilityVoteIsAllowed(
            options,
            availability[key],
            input.optionId,
            input.vote,
            requiresSingleVote,
          )
        )
          throw new CommunityError(409, "EVENT_POSITIVE_AVAILABILITY_REQUIRED");
        availability = {
          ...availability,
          [key]: { ...availability[key], [input.optionId]: input.vote },
          updatedAt: at,
        };
      }
    }
    if (gameRegistration) await this.events.saveRegistration(gameRegistration);
    if (availability) await this.events.saveVoter(availability);
    event.version++;
    event.updatedAt = at;
    await this.events.save(event);
    await this.saveSituation(event, group, actor);
  }
  async transition(userId: string, id: string, input: ChangeEventStateInput) {
    const { event, group, own } = await this.context(userId, id, true, true);
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    if (input.action === "replan") {
      if (event.status !== "CONFIRMED") throw new CommunityError(409, "EVENT_NOT_CONFIRMED");
      const next: EventRecord = {
        ...event,
        status: "PLANNING",
        version: event.version + 1,
        planningGeneration: event.planningGeneration + 1,
        updatedAt: new Date().toISOString(),
      };
      delete next.lastNotifiedSituation;
      const removed: string[] = [];
      if (group) {
        const tables = await this.events.allTables(id);
        const users = new Set([
          ...(await this.events.allRegistrations(id))
            .filter((row) => row.kind !== "GUEST")
            .map((row) => row.userId),
          ...tables.flatMap((table) =>
            table.demonstratorUserId ? [table.demonstratorUserId] : [],
          ),
        ]);
        for (const target of users) {
          if (!groupBanIsActive(await this.groups.ban(group.id, target), Date.now())) continue;
          removed.push(target);
          await this.events.cancelUser(id, target, next.updatedAt);
          for (const table of tables) {
            if (table.demonstratorUserId !== target) continue;
            const { demonstratorUserId: _demo, ...rest } = table;
            await this.events.saveTable({ ...rest, updatedAt: next.updatedAt });
          }
        }
      }
      await this.events.save(next);
      if (removed.length) await this.notify("event_booking_access_lost", next, userId, removed);
      await this.notify(
        "event_replanning",
        next,
        userId,
        await this.notificationAudience(next, group, userId),
      );
      await this.saveSituation(next, group, userId);
      return this.response(next, group, userId, own, true);
    }
    if (event.status !== "PLANNING") throw new CommunityError(409, "EVENT_NOT_PLANNING");
    const tables = await this.events.allTables(id),
      registrations = await this.events.allRegistrations(id),
      plan = await this.agreement(event, group, tables, registrations);
    if (!plan.agreed) throw new CommunityError(409, "EVENT_NO_AGREEMENT");
    if (group)
      for (const participant of plan.participantIds) {
        if (isGuestParticipantId(participant)) continue;
        if (groupBanIsActive(await this.groups.ban(group.id, participant), Date.now()))
          throw new CommunityError(403, "GROUP_BANNED");
        if (eventRecordVisibility(event, group.type) === "PRIVATE")
          await this.member(group, participant);
      }
    if (!group)
      for (const participant of plan.participantIds)
        if (
          participant !== userId &&
          !isGuestParticipantId(participant) &&
          (await this.relationships.isBlocked(userId, participant))
        )
          throw new CommunityError(409, "BLOCKED_PARTICIPANT");
    const at = new Date().toISOString();
    const location = event.locations.find((row) => row.id === plan.locationId);
    if (!location) throw new CommunityError(409, "INVALID_EVENT_TIME");
    // Legacy plans keep their stored clock until explicitly edited; never reinterpret old snapshots.
    const scheduled = { ...event, timeZone: location.timeZone ?? event.timeZone };
    for (const stored of tables) {
      const { resultDraft: _draft, ...table } = stored;
      const included = plan.includedTables.find((row) => row.tableId === table.id);
      if (included) {
        const guestPlayers = registrations.flatMap((row) =>
          row.tableId === table.id &&
          row.kind === "GUEST" &&
          row.guestName &&
          isGuestParticipantId(row.userId) &&
          included.participantIds.includes(row.userId)
            ? [{ participantId: row.userId, name: row.guestName }]
            : [],
        );
        await this.events.saveTable({
          ...table,
          confirmed: {
            gameId: included.gameId,
            playerIds: included.participantIds,
            ...(guestPlayers.length ? { guestPlayers } : {}),
            ...this.tableInterval(
              scheduled,
              table,
              group?.type ?? null,
              plan.dateId,
              included.gameId,
            ),
          },
          updatedAt: at,
        });
      } else {
        const { confirmed: _previous, ...excluded } = table;
        await this.events.saveTable({ ...excluded, updatedAt: at });
      }
    }
    const next: EventRecord = {
      ...event,
      status: "CONFIRMED",
      timeZone: scheduled.timeZone,
      confirmed: { dateId: plan.dateId, locationId: plan.locationId, at },
      version: event.version + 1,
      updatedAt: at,
    };
    await this.events.save(next);
    const names = await this.games.namesByIds([
      ...new Set(plan.includedTables.map((row) => row.gameId)),
    ]);
    const byGame = new Map(names.map(({ id, name }) => [id, name]));
    const accepted = new Set(
      registrations.filter((row) => row.status === "ACCEPTED").map(({ userId }) => userId),
    );
    const date = event.dates.find((row) => row.id === plan.dateId)!;
    const audience = await this.notificationAudience(next, group, userId, tables, registrations);
    const notices = audience.flatMap((recipient) => {
      const seatedTables: string[] = [];
      const demonstratedTables: string[] = [];
      for (const table of tables) {
        const included = plan.includedTables.find((row) => row.tableId === table.id);
        if (!included) continue;
        const name = byGame.get(included.gameId) ?? `#${table.order + 1}`;
        if (included.participantIds.includes(recipient)) seatedTables.push(name);
        if (table.demonstratorUserId === recipient) demonstratedTables.push(name);
      }
      return this.notificationEvents(
        "event_confirmed",
        next,
        userId,
        [recipient],
        undefined,
        undefined,
        undefined,
        {
          details: {
            seatedTables,
            demonstratedTables,
            lacksSeat:
              accepted.has(recipient) && !seatedTables.length && !demonstratedTables.length,
            schedule: {
              at: eventLocalToIso(eventDateWall(next, date), next.timeZone),
              timeZone: next.timeZone,
              venue: location.name || location.address,
            },
          },
        },
      );
    });
    await this.notifications.notifyMany(notices);
    return this.response(next, group, userId, own, true);
  }
  private preserveSeatOrder(event: EventRecord, table: TableRecord) {
    return event.planningMode === "MANUAL" || table.seatOrderVersion === event.version;
  }
  /** Capture legacy/projected positions before a real roster mutation can change their order. */
  private async materializeSeatOrder(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
  ) {
    const { rows, stored } = await this.seatOrder(event, group, table);
    const indices = new Map(stored.map((row) => [row.id, row.seatIndex]));
    for (const row of rows)
      if (indices.get(row.id) !== row.seatIndex) {
        if (indices.get(row.id) !== undefined) {
          row.version++;
          row.updatedAt = new Date().toISOString();
        }
        await this.events.saveRegistration(row);
      }
    if (table.seatedCapacity !== undefined) {
      delete table.seatedCapacity;
      await this.events.saveTable(table);
    }
    return rows;
  }
  private async seatOrder(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
    proposal?: EventAgreement,
  ) {
    const rows = (await this.events.allRegistrations(event.id)).filter(
      (row) => row.tableId === table.id,
    );
    const plan = proposal ?? (await this.agreement(event, group));
    const selected = plan.agreed
      ? plan.includedTables.find((row) => row.tableId === table.id)?.participantIds
      : undefined;
    const projected = projectReservedPlaces(
      rows.map((row) => ({
        ...row,
        status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
      })),
      planningSeatCapacity(table, event.planningMode),
      selected,
      this.preserveSeatOrder(event, table),
    );
    const ids = [...projected.seated, ...projected.waiting].map((row) => row.id);
    return {
      stored: rows,
      rows: ids.map((id) => ({
        ...rows.find((row) => row.id === id)!,
        seatIndex: reservedSeatIndex(projected.seated, id),
      })),
      seatedCount: projected.seated.length,
    };
  }
  async seatOrderSnapshot(
    userId: string,
    eventId: string,
    tableId: string,
  ): Promise<TableSeatOrderSnapshot> {
    const { event, group } = await this.context(userId, eventId, true, true);
    this.open(event, group);
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== eventId) throw new CommunityError(404, "TABLE_NOT_FOUND");
    return this.seatOrderResponse(event, group, table);
  }
  private seatOrderKey(rows: readonly TableRegistration[], seatedCount: number) {
    return createHash("sha256")
      .update(
        JSON.stringify({
          seatedCount,
          rows: rows.map((row) => [
            row.id,
            row.version,
            row.status,
            Boolean(row.locked),
            row.seatIndex,
          ]),
        }),
      )
      .digest("hex");
  }
  private async seatOrderResponse(
    event: EventRecord,
    group: GroupRecord | null,
    table: TableRecord,
  ): Promise<TableSeatOrderSnapshot> {
    const { rows: registrations, seatedCount } = await this.seatOrder(event, group, table);
    if (registrations.length > 1000) throw new CommunityError(409, "ROSTER_TOO_LARGE");
    const profiles = await this.users.findByIds(
      registrations.filter((row) => row.kind !== "GUEST").map((row) => row.userId),
    );
    return {
      version: event.version,
      allocationKey: this.seatOrderKey(registrations, seatedCount),
      capacity: table.maxPlayers,
      seatedCount,
      registrations: registrations.map((row) => {
        const profile = profiles.find((profile) => profile.clerkId === row.userId);
        return {
          ...visibleTableRegistration(row),
          name: row.guestName ?? (profile ? publicUserName(profile) : null),
          username: profile?.username ?? null,
          avatarUrl: profile?.avatarUrl ?? null,
        };
      }),
    };
  }
  async reorderSeats(userId: string, eventId: string, tableId: string, input: TableSeatOrderInput) {
    const { event, group } = await this.context(userId, eventId, true, true);
    this.open(event, group);
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== eventId) throw new CommunityError(404, "TABLE_NOT_FOUND");
    const { rows: before, seatedCount: previousSeatedCount } = await this.seatOrder(
      event,
      group,
      table,
    );
    const snapshot = this.seatSnapshot(before);
    if (input.allocationKey !== this.seatOrderKey(before, previousSeatedCount))
      throw new CommunityError(409, "EVENT_CHANGED");
    const explicit = input.registrations.every((row) => row.seatIndex !== undefined);
    if (!explicit && input.registrations.some((row) => row.seatIndex !== undefined))
      throw new CommunityError(400, "INVALID_SEAT_ALLOCATION");
    if (
      !explicit &&
      before.some((row, index) => row.seatIndex !== (index < previousSeatedCount ? index : null))
    )
      throw new CommunityError(409, "EVENT_CHANGED");
    const requested = input.registrations.map((row, index) => ({
      ...row,
      seatIndex: explicit
        ? row.seatIndex!
        : index < (input.seatedCount ?? previousSeatedCount)
          ? index
          : null,
    }));
    const seatedCount = requested.filter((row) => row.seatIndex !== null).length;
    if (input.seatedCount !== undefined && input.seatedCount !== seatedCount)
      throw new CommunityError(400, "INVALID_SEAT_COUNT");
    const slots = requested.flatMap((row) => (row.seatIndex === null ? [] : [row.seatIndex]));
    if (new Set(slots).size !== slots.length || slots.some((index) => index >= table.maxPlayers))
      throw new CommunityError(400, "INVALID_SEAT_ALLOCATION");
    const ids = new Set(requested.map((row) => row.id));
    if (
      ids.size !== before.length ||
      requested.length !== before.length ||
      before.some((row) => !ids.has(row.id))
    )
      throw new CommunityError(409, "EVENT_CHANGED");
    const at = new Date().toISOString();
    for (const request of requested) {
      const row = before.find((row) => row.id === request.id)!;
      if (row.version !== request.version) throw new CommunityError(409, "EVENT_CHANGED");
      if (row.locked && request.locked && row.seatIndex !== request.seatIndex)
        throw new CommunityError(400, "LOCKED_SEAT_PROTECTED");
      if (request.locked && request.seatIndex === null)
        throw new CommunityError(400, "INVALID_SEAT_LOCK");
    }
    for (const [index, request] of requested.entries()) {
      const row = before.find((row) => row.id === request.id);
      if (!row) throw new CommunityError(409, "EVENT_CHANGED");
      row.priorityAt = at;
      row.sequence = index;
      row.locked = request.locked;
      row.seatIndex = request.seatIndex;
      row.version++;
      row.updatedAt = at;
      await this.events.saveRegistration(row);
    }
    delete table.seatedCapacity;
    table.seatOrderVersion = event.version + 1;
    await this.events.saveTable(table);
    event.version++;
    event.updatedAt = at;
    await this.events.save(event);
    const plan = await this.saveSituation(event, group, userId);
    const { rows } = await this.seatOrder(event, group, table, plan);
    await this.notifySeatChanges(event, table, userId, snapshot, rows);
    return this.seatOrderResponse(event, group, table);
  }
  async seats(
    userId: string,
    eventId: string,
    tableId: string,
    page: EventRecordPage,
    pending = false,
  ) {
    const { event, group, readOnly, sharedResultsOnly, outsideGroup, personalOnly } =
      await this.context(userId, eventId, false, false, true);
    if (sharedResultsOnly) throw new CommunityError(403, "EVENT_RESULTS_ONLY");
    const table = await this.events.table(tableId);
    if (
      !table ||
      table.eventId !== eventId ||
      (personalOnly && !isFrozenTableParticipant(table, userId))
    )
      throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (pending && (readOnly || !(await this.manager(event, group, userId))))
      throw new CommunityError(403, "EVENT_ADMIN_REQUIRED");
    const rows = await this.events.registrationsPage(
      tableId,
      pending ? "PENDING" : "ACCEPTED",
      page,
      personalOnly ? table.confirmed?.playerIds : undefined,
    );
    const profiles = await this.users.findByIds(
      rows
        .slice(0, page.limit)
        .filter((row) => row.kind !== "GUEST")
        .map((row) => row.userId),
    );
    const all = (await this.events.allRegistrations(eventId)).filter(
      (row) => row.tableId === tableId,
    );
    const plan = event.status === "PLANNING" ? await this.agreement(event, group) : null;
    const selected = plan?.agreed
      ? plan.includedTables.find((row) => row.tableId === tableId)?.participantIds
      : undefined;
    const base = projectReservedPlaces(
      all.map((row) => ({
        ...row,
        status: row.status === "ACCEPTED" ? ("ACCEPTED" as const) : ("PENDING" as const),
      })),
      planningSeatCapacity(table, event.planningMode),
      selected,
      this.preserveSeatOrder(event, table),
    );
    const seated = new Set(
      event.status === "PLANNING"
        ? base.seated.map((row) => row.userId)
        : (table.confirmed?.playerIds ?? []),
    );
    const items: TableSeatResponse[] = rows.slice(0, page.limit).map((row) => {
      const profile = profiles.find((value) => value.clerkId === row.userId);
      return {
        ...visibleTableRegistration(row),
        seatIndex: reservedSeatIndex(base.seated, row.id),
        name: row.guestName ?? (profile ? publicUserName(profile) : null),
        email: readOnly || outsideGroup ? null : (profile?.email ?? null),
        // Other players' ballots belong to the authorized Table-detail projection.
        gameVotes:
          !readOnly && row.status === "ACCEPTED" && row.userId === userId ? row.gameVotes : {},
        username: profile?.username ?? null,
        avatarUrl: profile?.avatarUrl ?? null,
        position:
          event.status !== "PLANNING" && table.confirmed?.playerIds.includes(row.userId)
            ? "FROZEN"
            : seated.has(row.userId)
              ? "SEATED"
              : "WAITING",
      };
    });
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > page.limit && last ? `${last.priorityAt}|${last.sequence}|${last.id}` : null,
    };
  }
  async membershipDeparted(groupId: string, target: string, reason: "BAN" | "LEFT") {
    const group = await this.groups.find(groupId);
    if (!group) throw new CommunityError(404, "GROUP_NOT_FOUND");
    for (const initial of await this.events.groupEvents(groupId)) {
      const event = await this.events.lock(initial.id);
      if (!event || event.status !== "PLANNING") continue;
      if (reason === "LEFT" && publicBookingIsClosed(event, group.type, Date.now())) continue;
      const tables = await this.events.allTables(event.id),
        rows = await this.events.userRegistrations(event.id, target);
      const independentPublicParticipation =
        reason === "LEFT" && eventRecordVisibility(event, group.type) === "PUBLIC";
      const removed = independentPublicParticipation
        ? rows.filter((row) => row.status === "PENDING")
        : rows;
      if (!removed.length && !tables.some((table) => table.demonstratorUserId === target)) continue;
      const at = new Date().toISOString();
      const before = new Map<string, ReadonlyMap<string, boolean>>();
      for (const table of tables)
        before.set(
          table.id,
          this.seatSnapshot(await this.materializeSeatOrder(event, group, table)),
        );
      if (independentPublicParticipation) {
        for (const row of removed)
          await this.events.saveRegistration({
            ...row,
            status: "CANCELLED",
            version: row.version + 1,
            updatedAt: at,
          });
      } else await this.events.cancelUser(event.id, target, at);
      for (const table of tables)
        if (table.demonstratorUserId === target) {
          const { demonstratorUserId: _demo, ...rest } = table;
          await this.events.saveTable({ ...rest, updatedAt: at });
        }
      const next: EventRecord = {
        ...event,
        status: "PLANNING",
        version: event.version + 1,
        planningGeneration: event.planningGeneration,
        updatedAt: at,
      };
      await this.events.save(next);
      if (
        removed.length &&
        (!independentPublicParticipation || !rows.some((row) => row.status === "ACCEPTED"))
      )
        await this.notify("event_booking_access_lost", next, group.adminUserId, [target]);
      const plan = await this.saveSituation(next, group, group.adminUserId);
      for (const table of tables) {
        const updated =
          table.demonstratorUserId === target ? await this.events.table(table.id) : table;
        if (!updated) continue;
        if (!removed.length)
          await this.notifyDemonstratorChange(
            next,
            updated,
            group.adminUserId,
            table.demonstratorUserId,
          );
        const { rows } = await this.seatOrder(next, group, updated, plan);
        await this.notifySeatChanges(next, table, target, before.get(table.id)!, rows);
      }
    }
  }
  private validateResult(table: TableRecord, result: Omit<TableResultsInput, "tableId">) {
    const roster = new Set(table.confirmed?.playerIds ?? []);
    if (
      !roster.size ||
      result.entries.length !== roster.size ||
      new Set(result.entries.map((entry) => entry.userId)).size !== roster.size ||
      result.entries.some(
        (entry) =>
          !roster.has(entry.userId) ||
          (entry.score !== null && normalizeMatchScore(entry.score) !== entry.score),
      )
    )
      throw new CommunityError(400, "RESULTS_REQUIRE_EVERY_PLAYER_ONCE");
    const ties = new Map<string, string[]>();
    for (const entry of result.entries)
      if (entry.score !== null)
        ties.set(entry.score, [...(ties.get(entry.score) ?? []), entry.userId]);
    const seen = new Set<string>();
    for (const tie of result.tieBreaks) {
      const people = ties.get(tie.score);
      if (
        !people ||
        people.length < 2 ||
        seen.has(tie.score) ||
        tie.orderedUserIds.length !== people.length ||
        new Set(tie.orderedUserIds).size !== people.length ||
        tie.orderedUserIds.some((user) => !people.includes(user))
      )
        throw new CommunityError(400, "INVALID_TIE_BREAK");
      seen.add(tie.score);
    }
  }
  async saveResult(userId: string, id: string, tableId: string, input: SaveTableResultInput) {
    const { event, group, own } = await this.context(userId, id, true, true);
    if (event.status !== "CONFIRMED") throw new CommunityError(409, "EVENT_NOT_CONFIRMED");
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    const table = await this.events.table(tableId);
    if (!table || table.eventId !== id) throw new CommunityError(404, "TABLE_NOT_FOUND");
    if (!table.confirmed) throw new CommunityError(409, "TABLE_NOT_CONFIRMED");
    if (table.results) throw new CommunityError(409, "TABLE_RESULTS_IMMUTABLE");
    const { version: _version, ...resultDraft } = input;
    this.validateResult(table, resultDraft);
    const at = new Date().toISOString();
    const saved = { ...table, resultDraft, updatedAt: at };
    await this.events.saveTable(saved);
    const next = { ...event, version: event.version + 1, updatedAt: at };
    await this.events.save(next);
    return {
      event: await this.response(next, group, userId, own, true),
      table: await this.tableResponse(next, group, saved, userId, undefined, true),
    };
  }
  private async notifyResults(
    event: EventRecord,
    actor: string,
    recipients: string[],
    tables: readonly TableRecord[],
  ) {
    const names = await this.confirmedGameNames(event, tables);
    const involved = new Set([
      ...recipients,
      ...tables.flatMap((table) => table.confirmed?.playerIds ?? []),
    ]);
    const notices = [...involved].flatMap((recipient) => {
      if (recipient === actor || isGuestParticipantId(recipient)) return [];
      const played = tables.filter((table) => table.confirmed?.playerIds.includes(recipient));
      if (!played.length)
        return this.notificationEvents("event_terminated", event, actor, [recipient]);
      const items = played.map(
        (table): NotificationItem => ({
          id: notificationItemId(table.id, "overview", undefined, "table"),
          revision: event.version,
          eventId: event.id,
          ...(event.groupId ? { groupId: event.groupId } : {}),
          tableIds: [table.id],
        }),
      );
      if (played.length === 1) {
        const table = played[0];
        const name = table.confirmed ? names.get(table.confirmed.gameId) : undefined;
        return this.notificationEvents(
          "event_results_available",
          event,
          actor,
          [recipient],
          table.id,
          items,
          table.order + 1,
          { details: { tableName: name ?? `#${table.order + 1}` } },
        );
      }
      return this.notificationEvents(
        "event_results_available",
        event,
        actor,
        [recipient],
        undefined,
        items,
      );
    });
    await this.notifications.notifyMany(notices);
  }
  async finalize(userId: string, id: string, input: FinalizeEventInput | FinalizeSavedEventInput) {
    const { event, group } = await this.context(userId, id, true, true);
    if (event.status !== "CONFIRMED") throw new CommunityError(409, "EVENT_NOT_CONFIRMED");
    if (event.version !== input.version) throw new CommunityError(409, "EVENT_CHANGED");
    if (
      input.shareResultsWithFriends &&
      (!group || eventRecordVisibility(event, group.type) === "PUBLIC")
    )
      throw new CommunityError(400, "EVENT_RESULTS_SHARING_NOT_AVAILABLE");
    const eventTables = await this.events.allTables(id);
    const tables = eventTables.filter((table) => table.confirmed);
    const savedResults =
      "results" in input
        ? input.results
        : tables.map((table) => {
            if (!table.resultDraft)
              throw new CommunityError(409, "EVERY_INCLUDED_TABLE_RESULT_REQUIRED");
            return { tableId: table.id, ...table.resultDraft };
          });
    if (
      !tables.length ||
      savedResults.length !== tables.length ||
      new Set(savedResults.map((row) => row.tableId)).size !== tables.length ||
      savedResults.some((row) => !tables.some((table) => table.id === row.tableId))
    )
      throw new CommunityError(400, "EVERY_INCLUDED_TABLE_RESULT_REQUIRED");
    const at = new Date().toISOString();
    // Stable physical-outcome order also defines sequential ratings when one person plays several tables.
    tables.sort(
      (a, b) =>
        (a.confirmed?.startsAt ?? "").localeCompare(b.confirmed?.startsAt ?? "") ||
        a.order - b.order,
    );
    for (const table of tables) {
      const result = savedResults.find((row) => row.tableId === table.id);
      if (!result || !table.confirmed || table.results)
        throw new CommunityError(409, "TABLE_RESULTS_IMMUTABLE");
      this.validateResult(table, result);
      const results = {
        lowerWins: result.lowerWins,
        entries: rankMatchResults(result),
        tieBreaks: result.tieBreaks,
        finalizedAt: at,
      };
      const { resultDraft: _draft, ...finished } = table;
      await this.events.saveTable({ ...finished, results, updatedAt: at });
      if (table.rankingEnabled && results.entries.some((entry) => entry.score !== null))
        await this.ratings.applyTableResult(event, table, results);
    }
    const next: EventRecord = {
      ...event,
      status: "TERMINATED",
      shareResultsWithFriends: input.shareResultsWithFriends ?? false,
      version: event.version + 1,
      updatedAt: at,
    };
    await this.events.cancelPending(id, at);
    await this.events.save(next);
    await this.notifyResults(
      next,
      userId,
      await this.notificationAudience(next, group, userId, eventTables),
      tables,
    );
    return this.response(
      next,
      group,
      userId,
      await this.events.userRegistrations(id, userId),
      true,
    );
  }
}
