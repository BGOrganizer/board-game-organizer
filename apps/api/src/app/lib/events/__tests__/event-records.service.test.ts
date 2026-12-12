import { randomUUID } from "node:crypto";
import type {
  BoardGame,
  CreatePlannedEventInput,
  EventProposal,
  EventRecord,
  EventVoter,
  GroupBan,
  GroupMembership,
  GroupRecord,
  JoinEventAvailability,
  JoinTableInput,
  PlannedEventResponse,
  TableRecord,
  TableRegistration,
} from "@board-game-organizer/schemas";
import {
  addTableGuestSchema,
  createPlannedEventSchema,
  editPlannedEventSchema,
  isGuestParticipantId,
  MAX_EVENT_OPTIONS,
  notificationItemId,
} from "@board-game-organizer/schemas";
import { MongoServerError } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationEvent } from "../../notifications/notifications.repository";
import type { StoredTableRegistration } from "../event-records.repository";
import { EventRecordsService } from "../event-records.service";

vi.mock("../../locations/community-location", () => ({
  verifyCommunityLocation: vi.fn(async (value) => value),
}));
const owner = "user_owner",
  guest = "user_guest",
  waiter = "user_waiter";
const id = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
const location = {
  id,
  name: "Club location",
  address: "Via Roma 1, Roma, Italia",
  latitude: 41.9,
  longitude: 12.5,
};
const body = (): CreatePlannedEventInput => ({
  groupId: null,
  name: "Evening event",
  dates: [{ id, day: "2027-01-03" }],
  locations: [location],
  timeZone: "UTC",
  startTime: "09:00",
  tables: [
    {
      id,
      name: "First table",
      minPlayers: 2,
      maxPlayers: 2,
      games: [{ gameId: 1 }],
      rankingEnabled: true,
    },
  ],
});
const privateBody = (): CreatePlannedEventInput => ({
  ...body(),
  groupId: other,
  dates: [
    { id, day: "2027-01-03" },
    { id: other, day: "2027-01-04" },
  ],
  locations: [location, { ...location, id: other, name: "Other venue" }],
});
const clone = <T>(value: T): T => structuredClone(value);
const joinChoices = (availability: JoinEventAvailability) => ({
  version: availability.version,
  gameVotes: { "1": "YES" as const },
  availability,
});
function setup(type: "PRIVATE" | "PUBLIC" | null = null) {
  const events = new Map<string, EventRecord>(),
    tables = new Map<string, TableRecord>(),
    registrations = new Map<string, StoredTableRegistration>(),
    votes = new Map<string, EventVoter>(),
    proposals = new Map<string, EventProposal>();
  const active = (eventId: string) =>
    [...registrations.values()].filter(
      (row) => row.eventId === eventId && (row.status === "PENDING" || row.status === "ACCEPTED"),
    );
  const group = type
    ? ({
        id: other,
        type,
        adminUserId: owner,
        approved: { name: "Club group", location },
      } as GroupRecord)
    : null;
  const removePendingProposals = vi.fn(
    async (eventId: string, userId: string, tableId?: string) => {
      for (const row of proposals.values())
        if (
          row.eventId === eventId &&
          row.userId === userId &&
          row.status === "PENDING" &&
          (!tableId || (row.payload.kind === "game" && row.payload.tableId === tableId))
        )
          proposals.delete(row.id);
    },
  );
  const repo = {
    removePendingProposals,
    proposal: vi.fn(async (key: string) => clone(proposals.get(key) ?? null)),
    proposalRequest: vi.fn(async (eventId: string, userId: string, clientRequestId: string) =>
      clone(
        [...proposals.values()].find(
          (p) =>
            p.eventId === eventId && p.userId === userId && p.clientRequestId === clientRequestId,
        ) ?? null,
      ),
    ),
    duplicateProposal: vi.fn(async (eventId: string, userId: string, payloadKey: string) =>
      clone(
        [...proposals.values()].find(
          (p) =>
            p.eventId === eventId &&
            p.userId === userId &&
            p.payloadKey === payloadKey &&
            p.status === "PENDING",
        ) ?? null,
      ),
    ),
    ownProposedGames: vi.fn(async (eventId: string, tableId: string, userId: string) =>
      [...proposals.values()]
        .filter(
          (p) =>
            p.eventId === eventId &&
            p.userId === userId &&
            p.payload.kind === "game" &&
            p.payload.tableId === tableId,
        )
        .map((p) => (p.payload.kind === "game" ? p.payload.gameId : 0)),
    ),
    gameProposals: vi.fn(async (eventId: string, tableId: string, gameId: number) =>
      clone(
        [...proposals.values()].filter(
          (p) =>
            p.eventId === eventId &&
            p.payload.kind === "game" &&
            p.payload.tableId === tableId &&
            p.payload.gameId === gameId,
        ),
      ),
    ),
    choiceProposals: vi.fn(async (eventId: string, payloadKey: string) =>
      clone(
        [...proposals.values()].filter((p) => p.eventId === eventId && p.payloadKey === payloadKey),
      ),
    ),
    proposalReviewPage: vi.fn(
      async (eventId: string, kind: string, page: { limit: number; cursor?: string }) => {
        const grouped = new Map<string, EventProposal[]>();
        for (const p of proposals.values())
          if (p.eventId === eventId && p.payload.kind === kind)
            grouped.set(p.payloadKey, [...(grouped.get(p.payloadKey) ?? []), p]);
        return clone(
          [...grouped.values()]
            .map((members) => ({
              members,
              representative: [...members].sort(
                (a, b) =>
                  Number(b.status === "PENDING") * 2 +
                    Number(b.status === "ACCEPTED") -
                    (Number(a.status === "PENDING") * 2 + Number(a.status === "ACCEPTED")) ||
                  `${b.createdAt}|${b.id}`.localeCompare(`${a.createdAt}|${a.id}`),
              )[0],
            }))
            .filter(
              (r) =>
                !page.cursor ||
                `${r.representative.createdAt}|${r.representative.id}` < page.cursor,
            )
            .sort((a, b) =>
              `${b.representative.createdAt}|${b.representative.id}`.localeCompare(
                `${a.representative.createdAt}|${a.representative.id}`,
              ),
            )
            .slice(0, page.limit + 1),
        );
      },
    ),
    proposalBatch: vi.fn(async (eventId: string, reviewBatchId: string) =>
      clone(
        [...proposals.values()].filter(
          (p) => p.eventId === eventId && p.reviewBatchId === reviewBatchId,
        ),
      ),
    ),
    gameProposalPage: vi.fn(
      async (eventId: string, tableId: string, page: { limit: number; cursor?: string }) => {
        const grouped = new Map<number, EventProposal[]>();
        for (const p of proposals.values())
          if (p.eventId === eventId && p.payload.kind === "game" && p.payload.tableId === tableId)
            grouped.set(p.payload.gameId, [...(grouped.get(p.payload.gameId) ?? []), p]);
        return clone(
          [...grouped.values()]
            .map((members) => ({
              members,
              representative: [...members].sort(
                (a, b) =>
                  Number(b.status === "PENDING") * 2 +
                    Number(b.status === "ACCEPTED") -
                    (Number(a.status === "PENDING") * 2 + Number(a.status === "ACCEPTED")) ||
                  `${b.createdAt}|${b.id}`.localeCompare(`${a.createdAt}|${a.id}`),
              )[0],
            }))
            .filter(
              (r) =>
                r.representative.status !== "ACCEPTED" &&
                (!page.cursor ||
                  `${r.representative.createdAt}|${r.representative.id}` < page.cursor),
            )
            .sort((a, b) =>
              `${b.representative.createdAt}|${b.representative.id}`.localeCompare(
                `${a.representative.createdAt}|${a.representative.id}`,
              ),
            )
            .slice(0, page.limit + 1),
        );
      },
    ),
    saveProposal: vi.fn(async (row: EventProposal) => {
      proposals.set(row.id, clone(row));
      return row;
    }),
    proposals: vi.fn(
      async (
        eventId: string,
        userId: string | null,
        page: {
          kind: string;
          limit: number;
          cursor?: string;
          tableId?: string;
          clientRequestId?: string;
        },
      ) =>
        clone(
          [...proposals.values()]
            .filter(
              (p) =>
                p.eventId === eventId &&
                (userId === null || p.userId === userId) &&
                p.payload.kind === page.kind &&
                (!page.tableId ||
                  (p.payload.kind === "game" && p.payload.tableId === page.tableId)) &&
                (!page.clientRequestId || p.clientRequestId === page.clientRequestId) &&
                (page.kind !== "game" || page.clientRequestId || p.status !== "ACCEPTED") &&
                (!page.cursor || `${p.createdAt}|${p.id}` < page.cursor),
            )
            .sort((a, b) => `${b.createdAt}|${b.id}`.localeCompare(`${a.createdAt}|${a.id}`))
            .slice(0, page.limit + 1),
        ),
    ),
    find: vi.fn(async (key: string) => clone(events.get(key) ?? null)),
    lock: vi.fn(async (key: string) => clone(events.get(key) ?? null)),
    create: vi.fn(async (row: EventRecord) => {
      events.set(row.id, clone(row));
    }),
    remove: vi.fn(async (eventId: string) => {
      events.delete(eventId);
      for (const map of [tables, registrations, votes])
        for (const [key, row] of map) if (row.eventId === eventId) map.delete(key);
    }),
    save: vi.fn(async (row: EventRecord) => {
      events.set(row.id, clone(row));
    }),
    table: vi.fn(async (key: string) =>
      clone(tables.get(key)?.removedAt ? null : (tables.get(key) ?? null)),
    ),
    storedTable: vi.fn(async (key: string) => clone(tables.get(key) ?? null)),
    saveTable: vi.fn(async (row: TableRecord) => {
      tables.set(row.id, clone(row));
    }),
    hasSocialAssignment: vi.fn(async (eventId: string, userId: string, confirmedOnly: boolean) =>
      [...tables.values()].some(
        (row) =>
          row.eventId === eventId &&
          !row.removedAt &&
          (confirmedOnly
            ? row.confirmed &&
              (row.confirmed.playerIds.includes(userId) || row.demonstratorUserId === userId)
            : row.demonstratorUserId === userId),
      ),
    ),
    allTables: vi.fn(async (eventId: string) =>
      clone(
        [...tables.values()]
          .filter((row) => row.eventId === eventId && !row.removedAt)
          .sort((a, b) => a.order - b.order),
      ),
    ),
    participants: vi.fn(
      async (
        event: EventRecord,
        page: { limit: number; cursor?: string },
        pendingViewerId?: string,
      ) => {
        const byUser = new Map<string, Set<string>>();
        for (const table of tables.values())
          if (table.eventId === event.id && !table.removedAt) {
            const ids = [
              ...active(event.id)
                .filter(
                  (row) =>
                    row.tableId === table.id &&
                    (row.status === "ACCEPTED" ||
                      (event.status !== "TERMINATED" &&
                        row.status === "PENDING" &&
                        row.kind === "INVITATION" &&
                        (!pendingViewerId || row.userId === pendingViewerId))),
                )
                .map((row) => row.userId),
              ...(event.status === "PLANNING" ? [] : (table.confirmed?.playerIds ?? [])),
              ...(table.demonstratorUserId && (event.status === "PLANNING" || table.confirmed)
                ? [table.demonstratorUserId]
                : []),
            ];
            for (const userId of ids)
              byUser.set(userId, new Set([...(byUser.get(userId) ?? []), table.id]));
          }
        return [...byUser.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .filter(([userId]) => !page.cursor || userId > page.cursor)
          .slice(0, page.limit + 1)
          .map(([userId, ids]) => ({ userId, tableIds: [...ids] }));
      },
    ),
    allRegistrations: vi.fn(async (eventId: string) => clone(active(eventId))),
    acceptedTableUsers: vi.fn(async (tableId: string) =>
      [...registrations.values()]
        .filter((row) => row.tableId === tableId && row.status === "ACCEPTED")
        .map((row) => row.userId),
    ),
    userRegistrations: vi.fn(async (eventId: string, userId: string) =>
      clone(active(eventId).filter((row) => row.userId === userId)),
    ),
    userRegistration: vi.fn(async (tableId: string, userId: string) =>
      clone(
        [...registrations.values()].find(
          (row) => row.tableId === tableId && row.userId === userId,
        ) ?? null,
      ),
    ),
    registration: vi.fn(async (key: string) => clone(registrations.get(key) ?? null)),
    saveRegistration: vi.fn(async (row: StoredTableRegistration, _guestEmail?: string) => {
      for (const old of registrations.values())
        if (old.tableId === row.tableId && old.userId === row.userId) registrations.delete(old.id);
      registrations.set(row.id, clone(row));
    }),
    retainChoiceVotes: vi.fn(async () => undefined),
    retainGameVotes: vi.fn(async () => undefined),
    voter: vi.fn(async (eventId: string, userId: string) =>
      clone(votes.get(`${eventId}|${userId}`) ?? null),
    ),
    allVotes: vi.fn(async (eventId: string) =>
      clone([...votes.values()].filter((row) => row.eventId === eventId)),
    ),
    saveVoter: vi.fn(async (row: EventVoter) => {
      votes.set(`${row.eventId}|${row.userId}`, clone(row));
    }),
    counts: vi.fn(async (event: EventRecord, rows: TableRecord[]) => ({
      tableCount: rows.length,
      participantCount: new Set(
        event.status === "PLANNING"
          ? active(event.id)
              .filter((row) => row.status === "ACCEPTED")
              .map((row) => row.userId)
          : rows.flatMap((table) => table.confirmed?.playerIds ?? []),
      ).size,
    })),
    cancelUser: vi.fn(async (eventId: string, userId: string, at: string) => {
      for (const row of active(eventId))
        if (row.userId === userId)
          registrations.set(row.id, {
            ...row,
            status: "CANCELLED",
            version: row.version + 1,
            updatedAt: at,
          });
      await removePendingProposals(eventId, userId);
    }),
    cancelPending: vi.fn(async (eventId: string) => {
      for (const row of active(eventId))
        if (row.status === "PENDING")
          registrations.set(row.id, { ...row, status: "CANCELLED", version: row.version + 1 });
    }),
    removeTable: vi.fn(async (tableId: string, at: string) => {
      const row = tables.get(tableId);
      if (row) tables.set(tableId, { ...row, removedAt: at });
      for (const entry of registrations.values())
        if (entry.tableId === tableId)
          registrations.set(entry.id, { ...entry, status: "CANCELLED" });
    }),
    registrationsPage: vi.fn(async (tableId: string, status: string) =>
      clone(
        [...registrations.values()].filter(
          (row) => row.tableId === tableId && row.status === status,
        ),
      ),
    ),
    groupEvents: vi.fn(async (groupId: string) =>
      clone(
        [...events.values()].filter(
          (row) => row.groupId === groupId && row.status !== "TERMINATED",
        ),
      ),
    ),
    list: vi.fn(async () => clone([...events.values()])),
    personalTables: vi.fn(async () => clone([...tables.values()])),
    invitationCandidates: vi.fn(
      async () =>
        [] as Array<{
          clerkId: string;
          name: string;
          email: string;
          username?: string;
          avatarUrl?: string;
        }>,
    ),
  };
  const groups = {
    find: vi.fn(async () => clone(group)),
    lock: vi.fn(async () => clone(group)),
    managerIds: vi.fn(async () => [owner]),
    memberIds: vi.fn(async (): Promise<string[]> => []),
    membership: vi.fn(
      async (_groupId: string, _userId: string): Promise<Partial<GroupMembership> | null> => ({
        status: "ACCEPTED",
      }),
    ),
    ban: vi.fn<(_groupId: string, _userId: string) => Promise<GroupBan | null>>(async () => null),
  };
  const games = {
    namesByIds: vi.fn(
      async (ids: number[]): Promise<Pick<BoardGame, "id" | "name" | "image">[]> =>
        ids.map((id) => ({ id, name: `Game ${id}` })),
    ),
    findByIds: vi.fn(async (ids: number[]) =>
      ids.map((value) => ({ id: value, name: `Game ${value}`, maxPlayMinutes: 60 })),
    ),
  };
  const users = {
    findById: vi.fn(async (userId: string) => ({ clerkId: userId, name: userId })),
    findByIds: vi.fn(async (ids: string[]) =>
      ids.map((userId) => ({ clerkId: userId, name: userId })),
    ),
  };
  const relationships = {
    isFriend: vi.fn(async (_a: string, _b: string) => true),
    isBlocked: vi.fn(async (_a: string, _b: string) => false),
    getBlockedUserIds: vi.fn(async (_userId: string): Promise<string[]> => []),
  };
  const notifications = {
      notifyMany: vi.fn(async (_rows: NotificationEvent[]) => []),
      retargetItems: vi.fn(async () => undefined),
      acknowledgeItems: vi.fn(async () => ({ modifiedCount: 1 })),
      findTableInviter: vi.fn<
        (recipientUserId: string, href: string, from: string) => Promise<string | undefined>
      >(async () => undefined),
    },
    ratings = {
      applyTableResult: vi.fn(async () => undefined),
      forTable: vi.fn(async () => []),
      currentForPlayers: vi.fn(async (ids: string[]) =>
        ids.map((userId) => ({ userId, score: 0, provisional: true })),
      ),
      tableStats: vi.fn(
        async () => new Map<string, { gamesPlayed: number; gamesWon: number; nd: number }>(),
      ),
    };
  const service = new EventRecordsService(
    repo as never,
    groups as never,
    games as never,
    users as never,
    relationships as never,
    notifications as never,
    ratings as never,
  );
  const create = async (visibility?: "PRIVATE" | "PUBLIC") => {
    const input = { ...body(), ...(visibility ? { visibility } : {}) };
    if (type) input.groupId = other;
    if (type === "PUBLIC") {
      input.endsAt = "2027-01-03T18:00:00Z";
      input.bookingClosesAt = "2027-01-02T08:00:00Z";
    }
    return service.create(owner, input);
  };
  const yes = async (eventId: string, userId: string, tableId = id) => {
    const event = events.get(eventId)!,
      table = tables.get(tableId)!;
    if (event.dates.length > 1)
      await service.vote(userId, eventId, { kind: "date", optionId: id, vote: "YES" });
    if (event.locations.length > 1)
      await service.vote(userId, eventId, { kind: "location", optionId: id, vote: "YES" });
    if (table.games.length > 1)
      await service.vote(userId, eventId, { kind: "game", tableId, gameId: 1, vote: "YES" });
  };
  const participation = (eventId: string, tableId: string): JoinTableInput => {
    const event = events.get(eventId)!,
      table = tables.get(tableId)!;
    return {
      version: event.version,
      gameVotes: Object.fromEntries(
        table.games.length > 1
          ? table.games.map((game) => [String(game.gameId), "YES" as const])
          : [],
      ),
      ...(type !== "PUBLIC"
        ? {
            availability: {
              version: event.version,
              dateVotes: Object.fromEntries(
                event.dates.length > 1 ? event.dates.map((row) => [row.id, "YES" as const]) : [],
              ),
              locationVotes: Object.fromEntries(
                event.locations.length > 1
                  ? event.locations.map((row) => [row.id, "YES" as const])
                  : [],
              ),
            },
          }
        : {}),
    };
  };
  const accept = async (row: TableRegistration) =>
    service.registrationAction(row.userId, row.id, {
      action: "accept",
      version: row.version,
      participation: participation(row.eventId, row.tableId),
    });
  const confirm = async (eventId: string) =>
    service.transition(owner, eventId, {
      action: "confirm",
      version: events.get(eventId)!.version,
    });
  return {
    service,
    events,
    tables,
    registrations,
    votes,
    proposals,
    repo,
    groups,
    games,
    users,
    relationships,
    notifications,
    ratings,
    create,
    yes,
    accept,
    participation,
    confirm,
  };
}
it("issues a typed Event edit to managers, accepted seated and waiting players and demonstrators, excluding actor and pending invitees", async () => {
  const f = setup("PUBLIC");
  const event = await f.create();
  await f.service.join(owner, event.id, id, f.participation(event.id, id));
  await f.service.join(guest, event.id, id, f.participation(event.id, id));
  await f.service.join(waiter, event.id, id, f.participation(event.id, id));
  await f.service.register(owner, event.id, id, "pending-invitee");
  f.groups.managerIds.mockResolvedValue([owner, "moderator"]);
  const table = f.tables.get(id);
  const current = f.events.get(event.id);
  if (!table || !current) throw new Error("Missing notification fixture");
  f.tables.set(id, { ...table, demonstratorUserId: "demonstrator" });
  f.notifications.notifyMany.mockClear();
  const { groupId: _group, ...input } = body();
  await f.service.update(owner, event.id, {
    ...input,
    endsAt: current.endsAt,
    bookingClosesAt: current.bookingClosesAt,
    planningMode: "MANUAL",
    version: current.version,
    removedTableIds: [],
    tables: [{ ...input.tables[0], demonstratorUserId: "demonstrator" }],
  });
  const notices = f.notifications.notifyMany.mock.calls
    .flatMap(
      ([rows]) => rows as Array<{ kind: string; recipientUserId: string; formatVersion: number }>,
    )
    .filter((row) => row.kind === "event_planning_mode_changed");
  expect(notices.map((row) => row.recipientUserId).sort()).toEqual(
    [guest, waiter, "moderator", "demonstrator"].sort(),
  );
  expect(notices.every((row) => row.formatVersion === 2)).toBe(true);
});

function sentNotices(fixture: ReturnType<typeof setup>, kind: NotificationEvent["kind"]) {
  return fixture.notifications.notifyMany.mock.calls.flatMap(([rows]) =>
    rows.filter((row) => row.kind === kind),
  );
}

describe("Event and Table lifecycle notices", () => {
  it("announces a new group Event to all its members and separately assigns a demonstrator", async () => {
    const f = setup("PUBLIC");
    f.groups.memberIds.mockResolvedValue([owner, guest, waiter]);
    const input = {
      ...body(),
      groupId: other,
      endsAt: "2027-01-03T18:00:00Z",
      bookingClosesAt: "2027-01-02T08:00:00Z",
    };
    const event = await f.service.create(owner, {
      ...input,
      tables: [{ ...input.tables[0], demonstratorUserId: guest }],
    });
    expect(sentNotices(f, "event_group_published")).toEqual(
      [owner, guest, waiter].map((recipientUserId) =>
        expect.objectContaining({
          recipientUserId,
          resourceHref: `/events/${event.id}`,
          details: { groupName: "Club group" },
        }),
      ),
    );
    expect(sentNotices(f, "table_demonstrator_assigned")).toEqual([
      expect.objectContaining({
        recipientUserId: guest,
        resourceHref: `/events/${event.id}/tables/${id}`,
      }),
    ]);
    const { groupId: _group, ...fields } = input;
    await f.service.update(owner, event.id, {
      ...fields,
      version: event.version,
      removedTableIds: [],
      tables: [{ ...input.tables[0], demonstratorUserId: waiter }],
    });
    expect(sentNotices(f, "table_demonstrator_removed")).toEqual([
      expect.objectContaining({ recipientUserId: guest }),
    ]);
    expect(sentNotices(f, "table_demonstrator_assigned")).toHaveLength(2);
    expect(sentNotices(f, "table_demonstrator_assigned").at(-1)).toMatchObject({
      recipientUserId: waiter,
    });
  });

  it("notifies remaining participants, invited people, and other managers when an Event is deleted", async () => {
    const f = setup("PRIVATE");
    f.groups.managerIds.mockResolvedValue([owner, "moderator"]);
    const event = await f.create();
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    await f.service.register(owner, event.id, id, waiter);
    await f.service.remove(owner, event.id, { version: f.events.get(event.id)!.version });
    expect(f.events.has(event.id)).toBe(false);
    expect(sentNotices(f, "event_cancelled")).toEqual(
      ["moderator", guest, waiter].map((recipientUserId) =>
        expect.objectContaining({ recipientUserId, resourceHref: `/events/${event.id}` }),
      ),
    );
  });

  it("notifies a waiting invitee when a manager revokes consent or deletes their Table", async () => {
    const f = setup("PRIVATE");
    const input = privateBody();
    const event = await f.service.create(owner, {
      ...input,
      tables: [input.tables[0], { ...input.tables[0], id: other }],
    });
    const revoked = await f.service.register(owner, event.id, id, guest);
    const pending = await f.service.register(owner, event.id, other, waiter);
    await f.service.registrationAction(owner, revoked.id, {
      action: "remove",
      version: revoked.version,
    });
    expect(sentNotices(f, "table_invitation_revoked")).toEqual([
      expect.objectContaining({ recipientUserId: guest, tableNumber: 1 }),
    ]);
    expect(f.notifications.acknowledgeItems).toHaveBeenCalledWith(
      guest,
      [notificationItemId(id, "invitation", undefined, "table")],
      expect.any(String),
      true,
    );
    await f.service.removeTable(owner, event.id, other, {
      version: f.events.get(event.id)!.version,
    });
    expect(f.registrations.get(pending.id)?.status).toBe("CANCELLED");
    expect(sentNotices(f, "event_table_removed")).toEqual([
      expect.objectContaining({
        recipientUserId: waiter,
        details: { previous: ["#2"], inviteRevoked: true },
      }),
    ]);
  });

  it("falls back to the Event list after revoking the last standalone invitation", async () => {
    const f = setup();
    const event = await f.create();
    const invite = await f.service.register(owner, event.id, id, guest);
    await f.service.registrationAction(owner, invite.id, {
      action: "remove",
      version: invite.version,
    });
    expect(sentNotices(f, "table_invitation_revoked")).toEqual([
      expect.objectContaining({ recipientUserId: guest, resourceHref: "/events", tableNumber: 1 }),
    ]);
  });
});

describe("table notification writers", () => {
  it("uses the first available cover for a grouped notice about newly added games", async () => {
    const f = setup("PRIVATE");
    const event = await f.service.create(owner, privateBody());
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    f.games.namesByIds.mockResolvedValueOnce([
      { id: 1, name: "Already at the table", image: "https://example.test/1.jpg" },
      { id: 2, name: "First addition without cover" },
      { id: 3, name: "Second addition with cover", image: "https://example.test/3.jpg" },
      { id: 4, name: "Third addition with cover", image: "https://example.test/4.jpg" },
    ]);
    const { tables, ...fields } = body();
    await f.service.update(owner, event.id, {
      ...fields,
      version: f.participation(event.id, id).version,
      removedTableIds: [],
      tables: [{ ...tables[0], games: [1, 2, 3, 4].map((gameId) => ({ gameId })) }],
    });
    expect(sentNotices(f, "table_game_added")).toEqual([
      expect.objectContaining({ gameId: 3, recipientUserId: guest }),
    ]);
  });

  it.each(["PRIVATE", "PUBLIC"] as const)(
    "notifies only the changed %s Table's managers, accepted players, waitlist and demonstrator",
    async (groupType) => {
      const f = setup(groupType);
      const publicGroup = groupType === "PUBLIC";
      const { tables: original, ...fields } = body();
      const first = {
        ...original[0],
        ...(publicGroup ? { demonstratorUserId: "demo-on-first" } : {}),
      };
      const second = {
        ...original[0],
        id: other,
        ...(publicGroup
          ? { demonstratorUserId: "demo-on-second", startsAt: "2027-01-03T14:00:00Z" }
          : {}),
      };
      const schedule = publicGroup
        ? { endsAt: "2027-01-03T18:00:00Z", bookingClosesAt: "2027-01-02T08:00:00Z" }
        : {};
      const event = await f.service.create(owner, {
        ...fields,
        ...schedule,
        groupId: other,
        tables: [first, second],
      });
      for (const userId of [guest, waiter, "third-player"]) {
        await f.service.join(userId, event.id, id, f.participation(event.id, id));
      }
      await f.service.join("other-table-player", event.id, other, f.participation(event.id, other));
      await f.service.register(owner, event.id, id, "pending-only");
      f.groups.managerIds.mockResolvedValue([owner, "moderator"]);
      f.notifications.notifyMany.mockClear();
      await f.service.update(owner, event.id, {
        ...fields,
        ...schedule,
        version: f.events.get(event.id)!.version,
        removedTableIds: [],
        tables: [
          {
            ...first,
            games: [...first.games, { gameId: 2 }],
            maxPlayers: 3,
            allowParticipantGames: !publicGroup,
            rankingEnabled: false,
          },
          second,
        ],
      });
      for (const kind of [
        "table_game_added",
        "table_ranking_disabled",
        "table_player_count_changed",
      ] as const) {
        const notices = sentNotices(f, kind);
        expect(notices.map((row) => row.recipientUserId).sort()).toEqual(
          [
            guest,
            waiter,
            "third-player",
            "moderator",
            ...(publicGroup ? ["demo-on-first"] : []),
          ].sort(),
        );
        for (const notice of notices)
          expect(notice).toMatchObject({
            actorUserId: owner,
            formatVersion: 2,
            resourceName: event.name,
            resourceHref: `/events/${event.id}/tables/${id}`,
            tableNumber: 1,
          });
      }
      expect(sentNotices(f, "table_game_added")[0]).toMatchObject({
        attentionItems: [expect.objectContaining({ id: notificationItemId(id, "game", 2) })],
      });
      expect(
        sentNotices(f, "table_game_proposals_enabled")
          .map((row) => row.recipientUserId)
          .sort(),
      ).toEqual(publicGroup ? [] : [guest, waiter, "third-player", "moderator"].sort());
    },
  );

  it("targets a personal invitation and its reply to the respective recipients and keeps the inviter private", async () => {
    const f = setup("PUBLIC");
    const moderator = "inviting-moderator";
    f.groups.membership.mockImplementation(async (_groupId, userId) => ({
      status: "ACCEPTED",
      role: userId === moderator ? "MODERATOR" : "MEMBER",
    }));
    f.groups.managerIds.mockResolvedValue([owner, moderator]);
    const input = body();
    const event = await f.service.create(owner, {
      ...input,
      groupId: other,
      endsAt: "2027-01-03T18:00:00Z",
      bookingClosesAt: "2027-01-02T08:00:00Z",
      tables: [{ ...input.tables[0], demonstratorUserId: "demonstrator" }],
    });
    await f.service.join(waiter, event.id, id, f.participation(event.id, id));
    f.notifications.notifyMany.mockClear();
    const invitation = await f.service.register(moderator, event.id, id, guest);
    expect(sentNotices(f, "table_invitation")).toEqual([
      expect.objectContaining({ recipientUserId: guest, actorUserId: moderator, tableNumber: 1 }),
    ]);
    expect(invitation).not.toHaveProperty("inviterUserId");
    expect(f.registrations.get(invitation.id)?.inviterUserId).toBe(moderator);
    expect((await f.service.detail(guest, event.id)).myRegistrations[0]).not.toHaveProperty(
      "inviterUserId",
    );
    expect((await f.service.tableDetail(guest, event.id, id)).myRegistration).not.toHaveProperty(
      "inviterUserId",
    );
    expect(
      (await f.service.seats(moderator, event.id, id, { limit: 10 }, true)).items[0],
    ).not.toHaveProperty("inviterUserId");
    expect(
      (await f.service.seatOrderSnapshot(moderator, event.id, id)).registrations.find(
        (row) => row.id === invitation.id,
      ),
    ).not.toHaveProperty("inviterUserId");
    const accepted = await f.service.registrationAction(
      guest,
      invitation.id,
      {
        action: "accept",
        version: invitation.version,
        participation: f.participation(event.id, id),
      },
      moderator,
    );
    expect(accepted).not.toHaveProperty("inviterUserId");
    expect(f.notifications.findTableInviter).not.toHaveBeenCalled();
    const attentionItems = [
      expect.objectContaining({ id: notificationItemId(id, "participant", guest, "table") }),
    ];
    expect(sentNotices(f, "table_invitation_accepted")).toEqual([
      expect.objectContaining({ recipientUserId: moderator, actorUserId: guest, attentionItems }),
    ]);
    const bookings = sentNotices(f, "event_booking_confirmed");
    expect(bookings.map((row) => row.recipientUserId).sort()).toEqual(
      [owner, moderator, waiter, "demonstrator"].sort(),
    );
    expect(bookings).toEqual(
      bookings.map(() => expect.objectContaining({ actorUserId: guest, attentionItems })),
    );
    expect(f.notifications.acknowledgeItems).toHaveBeenCalledWith(
      guest,
      [notificationItemId(id, "invitation", undefined, "table")],
      expect.any(String),
      true,
    );
  });

  it.each(["legacy-inviter", undefined])(
    "resolves a historical invitation decline only when its original sender is known: %s",
    async (sender) => {
      const f = setup("PRIVATE");
      const event = await f.create();
      const invite = await f.service.register(owner, event.id, id, guest);
      delete f.registrations.get(invite.id)?.inviterUserId;
      f.notifications.findTableInviter.mockResolvedValue(sender);
      f.notifications.notifyMany.mockClear();
      await f.service.registrationAction(guest, invite.id, {
        action: "decline",
        version: invite.version,
      });
      expect(f.notifications.findTableInviter).toHaveBeenCalledWith(
        guest,
        `/events/${event.id}/tables/${id}`,
        invite.createdAt,
      );
      expect(sentNotices(f, "table_invitation_declined")).toEqual(
        sender ? [expect.objectContaining({ recipientUserId: sender, actorUserId: guest })] : [],
      );
      expect(sentNotices(f, "event_booking_confirmed")).toEqual([]);
      expect(sentNotices(f, "event_booking_removed")).toEqual([]);
    },
  );

  it("distinguishes direct and link bookings, withdrawal and administrative removal", async () => {
    const f = setup("PRIVATE");
    const event = await f.create();
    const signup = await f.service.join(guest, event.id, id, f.participation(event.id, id));
    expect(sentNotices(f, "table_invitation_accepted")).toEqual([]);
    expect(
      sentNotices(f, "event_booking_confirmed")
        .map((row) => row.recipientUserId)
        .sort(),
    ).toEqual([owner]);
    const linkBooking = await f.service.join(
      waiter,
      event.id,
      id,
      f.participation(event.id, id),
      "link-issuer",
    );
    expect(sentNotices(f, "table_invitation_accepted")).toEqual([
      expect.objectContaining({ recipientUserId: "link-issuer", actorUserId: waiter }),
    ]);
    f.notifications.notifyMany.mockClear();
    await f.service.registrationAction(guest, signup.id, {
      action: "cancel",
      version: signup.version,
    });
    const withdrawals = sentNotices(f, "event_booking_removed");
    expect(withdrawals.map((row) => row.recipientUserId).sort()).toEqual([owner, waiter]);
    for (const withdrawal of withdrawals) {
      expect(withdrawal).toMatchObject({ actorUserId: guest, tableNumber: 1 });
      expect(withdrawal).not.toHaveProperty("attentionItems");
    }
    f.notifications.notifyMany.mockClear();
    await f.service.registrationAction(owner, linkBooking.id, {
      action: "remove",
      version: linkBooking.version,
    });
    const removals = sentNotices(f, "table_booking_removed");
    expect(removals).toEqual([
      expect.objectContaining({ recipientUserId: waiter, actorUserId: owner }),
    ]);
    expect(removals[0]).toHaveProperty("tableNumber", 1);
  });

  it("notifies remaining players at each accepted Table when the organizer withdraws from the Event", async () => {
    const f = setup("PRIVATE");
    const moderator = "moderator";
    f.groups.membership.mockImplementation(async (_groupId, userId) => ({
      status: "ACCEPTED",
      role: userId === moderator ? "MODERATOR" : "MEMBER",
    }));
    f.groups.managerIds.mockResolvedValue([owner, moderator]);
    const input = body();
    const pendingTable = randomUUID();
    const event = await f.service.create(owner, {
      ...input,
      groupId: other,
      tables: [
        input.tables[0],
        { ...input.tables[0], id: other },
        { ...input.tables[0], id: pendingTable },
      ],
    });
    for (const [tableId, player] of [
      [id, guest],
      [other, waiter],
    ]) {
      await f.service.join(owner, event.id, tableId, f.participation(event.id, tableId));
      await f.service.join(player, event.id, tableId, f.participation(event.id, tableId));
    }
    await f.service.register(moderator, event.id, pendingTable, owner);
    f.notifications.notifyMany.mockClear();
    const current = f.events.get(event.id);
    if (!current) throw new Error("Missing Event fixture");
    await f.service.removeParticipant(owner, event.id, owner, { version: current.version });
    expect(await f.repo.userRegistrations(event.id, owner)).toEqual([]);
    const notices = sentNotices(f, "event_booking_removed");
    expect(notices).toHaveLength(4);
    expect(notices).toEqual(
      expect.arrayContaining(
        [
          [id, 1, guest],
          [id, 1, moderator],
          [other, 2, waiter],
          [other, 2, moderator],
        ].map(([tableId, tableNumber, recipientUserId]) =>
          expect.objectContaining({
            actorUserId: owner,
            recipientUserId,
            tableNumber,
            resourceHref: `/events/${event.id}/tables/${tableId}`,
          }),
        ),
      ),
    );
  });
});

describe("automatic table titles", () => {
  it("uses event order before confirmation, preserves old names and keeps gaps after removal", async () => {
    const f = setup("PRIVATE");
    const input = { ...body(), groupId: other };
    const { name: _legacyInput, ...table } = input.tables[0];
    input.tables = [table, { ...table, id: other, name: "Ignored old-client input" }];
    const created = await f.service.create(owner, input);
    expect(created.nextTableOrder).toBe(2);
    expect(f.tables.get(id)).not.toHaveProperty("name");
    expect(f.tables.get(other)).not.toHaveProperty("name");

    const original = f.tables.get(id);
    if (!original) throw new Error("Missing original table");
    f.tables.set(id, { ...original, name: "Historical title" });
    const { groupId: _groupId, ...editable } = input;
    const addedId = randomUUID();
    const edited = await f.service.update(owner, created.id, {
      ...editable,
      version: created.version,
      removedTableIds: [other],
      tables: [
        { ...table, id: addedId },
        { ...table, name: "Ignored rename" },
      ],
    });
    expect(edited.nextTableOrder).toBe(3);
    expect(f.tables.get(id)?.name).toBe("Historical title");
    expect(f.tables.get(other)).toHaveProperty("removedAt");
    expect(f.tables.get(addedId)).not.toHaveProperty("name");
    expect(edited.cardSummary?.tables).toMatchObject([
      { tableId: id, name: "Table #1", order: 0 },
      { tableId: addedId, name: "Table #3", order: 2 },
    ]);
    const first = await f.service.tables(owner, edited.id, { limit: 1, query: "tavolo" });
    expect(first).toMatchObject({ items: [{ id, name: "Table #1" }], nextCursor: "0" });
    const second = await f.service.tables(owner, edited.id, {
      limit: 1,
      cursor: first.nextCursor ?? undefined,
      query: "Table #3",
    });
    expect(second).toMatchObject({ items: [{ id: addedId, name: "Table #3" }], nextCursor: null });
    expect(
      await f.service.tables(owner, edited.id, { limit: 1, query: "Historical title" }),
    ).toEqual({ items: [], nextCursor: null });
  });

  it("uses the confirmed catalog title and restores the numbered title on replan", async () => {
    const f = setup("PRIVATE");
    const event = await f.service.create(owner, { ...body(), groupId: other });
    await f.service.register(owner, event.id, id);
    await f.accept(await f.service.register(owner, event.id, id, guest));
    const confirmed = await f.confirm(event.id);
    expect(confirmed.cardSummary?.tables).toMatchObject([
      { name: "Game 1", order: 0, confirmedGameName: "Game 1" },
    ]);
    expect(confirmed).not.toHaveProperty("nextTableOrder");
    expect(await f.service.tableDetail(owner, event.id, id)).toMatchObject({
      name: "Game 1",
      confirmedGameName: "Game 1",
    });
    expect(await f.service.tables(owner, event.id, { limit: 1, query: "game 1" })).toMatchObject({
      items: [{ id, name: "Game 1" }],
      nextCursor: null,
    });
    expect(await f.service.activityResource(owner, event.id, id)).toMatchObject({
      name: "Game 1",
      eventContext: event.name,
    });

    await f.service.transition(owner, event.id, { action: "replan", version: confirmed.version });
    expect(f.tables.get(id)?.confirmed?.gameId).toBe(1);
    const planned = await f.service.tableDetail(owner, event.id, id);
    expect(planned.name).toBe("Table #1");
    expect(planned).not.toHaveProperty("confirmedGameName");
    expect(await f.service.tables(owner, event.id, { limit: 1, query: "game 1" })).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(await f.service.activityResource(owner, event.id, id)).toMatchObject({
      name: "Table #1",
      tableOrder: 0,
    });
  });
});

describe("Event participant source and event-only removal", () => {
  it("keeps an administrator-only Event empty until explicit accepted attendance exists", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    expect(await f.service.participants(owner, e.id, { limit: 20 })).toMatchObject({
      items: [],
      nextCursor: null,
      eventVersion: e.version,
    });
    expect(f.users.findByIds).toHaveBeenCalledWith([]);
  });
  it("source-pages pending invitations and demonstration without inventing consent, seats or management attendance", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    f.tables.set(id, { ...f.tables.get(id)!, demonstratorUserId: waiter });
    const invitation = await f.service.register(owner, e.id, id, guest);
    const ordinary = await f.service.participants(owner, e.id, { limit: 20, view: "member" });
    expect(ordinary.items.map((row) => row.userId)).toEqual([waiter]);
    expect(ordinary.items[0]).toMatchObject({
      accepted: false,
      demonstrator: true,
      pendingInvitation: false,
      position: null,
      canRemove: false,
    });
    const first = await f.service.participants(owner, e.id, { limit: 1, view: "review" });
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      userId: guest,
      accepted: false,
      pendingInvitation: true,
      position: null,
      canRemove: false,
    });
    const second = await f.service.participants(owner, e.id, {
      limit: 1,
      view: "review",
      cursor: first.nextCursor!,
    });
    expect(second.items.map((row) => row.userId)).toEqual([waiter]);
    await expect(
      f.service.participants(guest, e.id, { limit: 20, view: "review" }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    expect(
      (await f.service.participants(guest, e.id, { limit: 20 })).items.some(
        (row) => row.userId === guest && row.pendingInvitation,
      ),
    ).toBe(true);
    await f.accept(invitation);
    await f.service.join(waiter, e.id, id, f.participation(e.id, id));
    const combined = await f.service.participants(owner, e.id, { limit: 20, view: "review" });
    expect(combined.items.filter((row) => row.userId === waiter)).toHaveLength(1);
    expect(combined.items.find((row) => row.userId === waiter)).toMatchObject({
      accepted: true,
      demonstrator: true,
      position: "SEATED",
    });
    expect(combined.items.some((row) => row.userId === owner)).toBe(false);
    f.groups.membership.mockImplementation(async (_group, user) => ({
      status: "ACCEPTED",
      role: user === guest ? "MODERATOR" : "MEMBER",
    }));
    expect(
      (await f.service.participants(guest, e.id, { limit: 20, view: "review" })).items,
    ).toHaveLength(2);
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MEMBER" });
    await expect(
      f.service.participants(guest, e.id, { limit: 20, view: "review" }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
  });
  it("does not leak another attendee's hidden pending queue through Event role flags", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    await f.service.join(guest, e.id, id, f.participation(e.id, id));
    await f.service.join(waiter, e.id, id, f.participation(e.id, id));
    const secondId = randomUUID();
    f.tables.set(secondId, { ...f.tables.get(id)!, id: secondId, order: 1 });
    const example = [...f.registrations.values()][0];
    for (const [index, userId] of ["peer-one", "peer-two", guest].entries()) {
      const row = {
        ...example,
        id: randomUUID(),
        tableId: secondId,
        userId,
        sequence: index + 100,
        kind: index === 2 ? ("INVITATION" as const) : ("SELF" as const),
        status: index === 2 ? ("PENDING" as const) : ("ACCEPTED" as const),
      };
      f.registrations.set(row.id, row);
    }
    const other = (await f.service.participants(waiter, e.id, { limit: 20 })).items.find(
      (row) => row.userId === guest,
    );
    expect(other).toMatchObject({
      accepted: true,
      pendingInvitation: false,
      waiting: false,
      position: "SEATED",
    });
    const own = (await f.service.participants(guest, e.id, { limit: 20 })).items.find(
      (row) => row.userId === guest,
    );
    expect(own).toMatchObject({
      accepted: true,
      pendingInvitation: true,
      waiting: true,
      position: "SEATED",
    });
  });
  it("deduplicates accepted people, includes queues, hides pending identities and does not invent manager attendance", async () => {
    const f = setup("PRIVATE"),
      event = await f.create();
    for (const user of [owner, guest, waiter])
      await f.service.join(user, event.id, id, f.participation(event.id, id));
    const pending = await f.service.register(owner, event.id, id, "pending-person");
    const page = await f.service.participants(owner, event.id, { limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.items.find((row) => row.userId === guest)).toMatchObject({
      position: "SEATED",
      canRemove: true,
      canBanGroup: false,
    });
    expect(page.items.some((row) => row.userId === pending.userId)).toBe(false);
    const second = await f.service.participants(owner, event.id, {
      limit: 2,
      cursor: page.nextCursor ?? "",
    });
    expect(second.items).toEqual([
      expect.objectContaining({ userId: waiter, position: "WAITING" }),
    ]);
    expect(f.users.findByIds.mock.calls.at(-1)?.[0]).toEqual([waiter]);
    expect(second.items[0]).not.toHaveProperty("email");
    expect(second.items[0]).not.toHaveProperty("gameVotes");
  });
  it("projects current Group roles, not Event authorship, without granting the reader management", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    for (const user of [owner, guest, waiter])
      await f.service.join(user, e.id, id, f.participation(e.id, id));
    f.events.set(e.id, { ...f.events.get(e.id)!, adminUserId: waiter });
    f.groups.membership.mockImplementation(async (_id, user) => ({
      status: "ACCEPTED",
      role: user === guest ? "MODERATOR" : "MEMBER",
    }));
    const page = await f.service.participants(waiter, e.id, { limit: 20 });
    expect(page.items.find((row) => row.userId === owner)?.managementRole).toBe("admin");
    expect(page.items.find((row) => row.userId === guest)?.managementRole).toBe("moderator");
    expect(page.items.find((row) => row.userId === waiter)?.managementRole).toBeNull();
    expect(page.items.every((row) => !row.canRemove && !row.canBanGroup)).toBe(true);
  });
  it.each(["demoted", "departed", "pending", "banned"])(
    "does not retain a moderator label after %s",
    async (state) => {
      const f = setup("PRIVATE"),
        e = await f.create();
      await f.service.join(guest, e.id, id, f.participation(e.id, id));
      f.groups.membership.mockImplementation(async (_id, user) =>
        user !== guest
          ? { status: "ACCEPTED", role: "MEMBER" }
          : state === "departed"
            ? null
            : {
                status: state === "pending" ? "PENDING" : "ACCEPTED",
                role: state === "demoted" ? "MEMBER" : "MODERATOR",
              },
      );
      if (state === "banned")
        f.groups.ban.mockImplementation(async (_id, user) =>
          user === guest
            ? {
                id,
                groupId: other,
                userId: guest,
                adminUserId: owner,
                until: null,
                createdAt: "2027-01-01T00:00:00Z",
                updatedAt: "2027-01-01T00:00:00Z",
              }
            : null,
        );
      const page = await f.service.participants(owner, e.id, { limit: 20 });
      expect(page.items[0]).toMatchObject({ userId: guest, managementRole: null });
    },
  );
  it("labels only an attending standalone creator as admin", async () => {
    const f = setup(),
      e = await f.create();
    await f.service.join(owner, e.id, id, f.participation(e.id, id));
    const invitation = await f.service.register(owner, e.id, id, guest);
    await f.accept(invitation);
    const page = await f.service.participants(owner, e.id, { limit: 20 });
    expect(page.items.find((row) => row.userId === owner)?.managementRole).toBe("admin");
    expect(page.items.find((row) => row.userId === guest)?.managementRole).toBeNull();
  });
  it("denies PUBLIC nonmember roster reads and protects creator/peer Group bans separately from Event removal", async () => {
    const f = setup("PUBLIC"),
      event = await f.create();
    f.groups.membership.mockResolvedValue(null);
    await expect(f.service.participants(guest, event.id, { limit: 20 })).rejects.toMatchObject({
      status: 403,
      message: "GROUP_MEMBER_REQUIRED",
    });
    expect(f.repo.participants).not.toHaveBeenCalled();
    const p = setup("PRIVATE"),
      e = await p.create();
    for (const user of [owner, guest, waiter])
      await p.service.join(user, e.id, id, p.participation(e.id, id));
    p.groups.membership.mockImplementation(async (_id, user) => ({
      status: "ACCEPTED",
      role: user === owner ? "MEMBER" : "MODERATOR",
    }));
    const list = await p.service.participants(guest, e.id, { limit: 20 });
    expect(list.items.find((row) => row.userId === owner)).toMatchObject({
      canRemove: true,
      canBanGroup: false,
    });
    expect(list.items.find((row) => row.userId === waiter)?.canBanGroup).toBe(false);
  });
  it("removes every active target registration only from this Event and permits explicit rejoining", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    await f.service.join(guest, e.id, id, f.participation(e.id, id));
    f.tables.set(other, { ...f.tables.get(id)!, id: other, order: 1 });
    await f.service.register(owner, e.id, other, guest);
    const version = f.events.get(e.id)!.version;
    const saved = await f.service.removeParticipant(owner, e.id, guest, { version });
    expect(saved.version).toBe(version + 1);
    expect(await f.repo.userRegistrations(e.id, guest)).toEqual([]);
    expect(f.registrations.size).toBe(2);
    expect([...f.registrations.values()].every((row) => row.status === "CANCELLED")).toBe(true);
    expect(f.repo.cancelUser).toHaveBeenCalledWith(e.id, guest, expect.any(String));
    expect(f.notifications.notifyMany.mock.calls.flatMap(([rows]) => rows as unknown[])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ recipientUserId: guest, kind: "event_participation_removed" }),
      ]),
    );
    await f.service.join(guest, e.id, id, f.participation(e.id, id));
    expect((await f.repo.userRegistrations(e.id, guest))[0].status).toBe("ACCEPTED");
  });
  it("rejects stale versions, non-managers, pending-only targets and nonplanning changes before cancellation", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    await f.service.register(owner, e.id, id, guest);
    const version = f.events.get(e.id)!.version;
    await expect(
      f.service.removeParticipant(owner, e.id, guest, { version: version - 1 }),
    ).rejects.toMatchObject({ message: "EVENT_CHANGED" });
    await expect(
      f.service.removeParticipant(guest, e.id, owner, { version }),
    ).rejects.toMatchObject({ message: "EVENT_ADMIN_REQUIRED" });
    await expect(
      f.service.removeParticipant(owner, e.id, guest, { version }),
    ).rejects.toMatchObject({ message: "EVENT_PARTICIPANT_NOT_FOUND" });
    for (const status of ["CONFIRMED", "TERMINATED"] as const) {
      f.events.set(e.id, { ...f.events.get(e.id)!, status });
      await expect(
        f.service.removeParticipant(owner, e.id, guest, { version }),
      ).rejects.toMatchObject({ message: "EVENT_NOT_PLANNING" });
    }
    const p = setup("PUBLIC"),
      publicEvent = await p.create();
    p.events.set(publicEvent.id, {
      ...p.events.get(publicEvent.id)!,
      bookingClosesAt: "2020-01-01T00:00:00Z",
    });
    await expect(
      p.service.removeParticipant(owner, publicEvent.id, guest, { version: 1 }),
    ).rejects.toMatchObject({ message: "EVENT_PARTICIPANT_NOT_FOUND" });
    expect(f.repo.cancelUser).not.toHaveBeenCalled();
    expect(p.repo.cancelUser).not.toHaveBeenCalled();
  });
  it("allows manager removal after cutoff but still forbids the manager's own departure", async () => {
    const f = setup("PUBLIC"),
      event = await f.create();
    await f.service.join(owner, event.id, id, f.participation(event.id, id));
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    vi.setSystemTime(new Date(event.bookingClosesAt!));
    const saved = await f.service.removeParticipant(owner, event.id, guest, {
      version: f.events.get(event.id)!.version,
    });
    expect(f.repo.cancelUser).toHaveBeenCalledWith(event.id, guest, expect.any(String));
    await expect(
      f.service.removeParticipant(owner, event.id, owner, { version: saved.version }),
    ).rejects.toMatchObject({ code: "EVENT_BOOKING_CLOSED" });
    expect(f.repo.cancelUser).toHaveBeenCalledTimes(1);
  });
  it("retains genuine frozen attendance even when mutable registrations are absent", async () => {
    const f = setup("PRIVATE"),
      e = await f.create();
    f.events.set(e.id, { ...f.events.get(e.id)!, status: "TERMINATED" });
    f.tables.set(id, {
      ...f.tables.get(id)!,
      confirmed: { gameId: 1, playerIds: [guest, waiter], startsAt: "2027-01-03T09:00:00Z" },
    });
    const list = await f.service.participants(owner, e.id, { limit: 20 });
    expect(list.items).toHaveLength(2);
    expect(list.items.every((row) => row.position === "FROZEN" && !row.canRemove)).toBe(true);
  });
});
async function resultFixture() {
  const f = setup("PRIVATE"),
    created = await f.create();
  const event = { ...f.events.get(created.id)!, status: "CONFIRMED" as const, version: 10 };
  f.events.set(event.id, event);
  const included = {
    ...f.tables.get(id)!,
    confirmed: { gameId: 1, playerIds: [owner, guest], startsAt: "2027-01-03T09:00:00Z" },
  };
  f.tables.set(id, included);
  f.tables.set(other, { ...included, id: other, order: 1, confirmed: undefined });
  f.notifications.notifyMany.mockClear();
  return { ...f, event };
}
it("allows public observers only explicit enrollment, never manager/voting powers or draft/email disclosure", async () => {
  const f = setup("PUBLIC"),
    event = await f.create();
  f.groups.membership.mockResolvedValue(null as never);
  const view = await f.service.detail(guest, event.id);
  expect(view).toMatchObject({
    role: "viewer",
    readOnly: true,
    myRegistrations: [],
    canEdit: false,
    canInvite: false,
    canRegister: true,
    canVote: false,
    canConfirm: false,
    canReplan: false,
    canFinalize: false,
  });
  expect(view.agreement).toBeUndefined();
  expect(view.myVotes).toBeUndefined();
  const stored = f.events.get(event.id),
    table = f.tables.get(id);
  if (!stored || !table) throw new Error("Missing public fixture");
  f.events.set(event.id, { ...stored, status: "TERMINATED" });
  f.tables.set(id, {
    ...table,
    confirmed: { gameId: 1, playerIds: [owner, waiter], startsAt: "2027-01-03T09:00:00.000Z" },
    resultDraft: {
      lowerWins: false,
      entries: [
        { userId: owner, score: "2" },
        { userId: waiter, score: "1" },
      ],
      tieBreaks: [],
    },
    results: {
      lowerWins: false,
      entries: [
        { userId: owner, score: "2", rank: 1 },
        { userId: waiter, score: "1", rank: 2 },
      ],
      tieBreaks: [],
      finalizedAt: "2027-01-03T15:00:00.000Z",
    },
  });
  f.users.findByIds.mockImplementation(async (ids) =>
    ids.map((userId) => ({
      clerkId: userId,
      name: "private@example.test",
      email: "private@example.test",
      username: "safe",
    })),
  );
  const publicTable = await f.service.tableDetail(guest, event.id, id);
  expect(publicTable.resultDraft).toBeUndefined();
  expect(
    publicTable.resultProfiles?.every((row) => row.email === null && row.name === "safe"),
  ).toBe(true);
  expect(JSON.stringify(publicTable)).not.toContain("private@example.test");
  f.events.set(event.id, stored);
  f.tables.set(id, table);
  expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({
    readOnly: true,
    canRegister: true,
    canInvite: false,
    canLeave: false,
    canRespond: false,
    myRegistration: null,
  });
  expect(
    (await f.service.tables(guest, event.id, { limit: 10, query: "" })).items[0].readOnly,
  ).toBe(true);
  await expect(
    f.service.vote(guest, event.id, { kind: "game", tableId: id, gameId: 1, vote: "YES" }),
  ).rejects.toMatchObject({ message: "GROUP_MEMBER_REQUIRED" });
  await expect(
    f.service.transition(guest, event.id, { version: event.version, action: "confirm" }),
  ).rejects.toMatchObject({ message: "GROUP_MEMBER_REQUIRED" });
  await expect(
    f.service.saveResult(guest, event.id, id, {
      version: event.version,
      lowerWins: false,
      entries: [],
      tieBreaks: [],
    }),
  ).rejects.toMatchObject({ message: "GROUP_MEMBER_REQUIRED" });
  f.events.set(event.id, { ...stored, adminUserId: guest });
  await expect(
    f.service.seats(guest, event.id, id, { limit: 10, query: "" }, true),
  ).rejects.toMatchObject({ message: "EVENT_ADMIN_REQUIRED" });
  f.events.set(event.id, stored);
  f.relationships.isBlocked.mockResolvedValue(true);
  await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({ status: 404 });
  f.relationships.isBlocked.mockResolvedValue(false);
  f.groups.ban.mockResolvedValue({ until: null } as never);
  await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({
    message: "GROUP_BANNED",
  });
  f.groups.ban.mockResolvedValue(null);
  expect(await f.service.join(guest, event.id, id, f.participation(event.id, id))).toMatchObject({
    status: "ACCEPTED",
    kind: "SELF",
    gameVotes: {},
  });
  expect(await f.service.detail(guest, event.id)).toMatchObject({
    role: "participant",
    readOnly: false,
    canManage: false,
  });
  expect(await f.groups.membership(other, guest)).toBeNull();
});
it("retains PRIVATE detail authorization and excludes its activities even for its own administrator", async () => {
  const f = setup("PRIVATE"),
    event = await f.create();
  await expect(f.service.activityResource(owner, event.id, id, true)).rejects.toMatchObject({
    status: 404,
  });
  f.groups.membership.mockResolvedValue(null as never);
  await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({
    message: "GROUP_MEMBER_REQUIRED",
  });
});
const draftScores = () => ({
  lowerWins: false,
  entries: [
    { userId: owner, score: "2" },
    { userId: guest, score: "1" },
  ],
  tieBreaks: [],
});
it("persists editable admin-only provisional scores, ignores excluded tables, then finalizes saved results atomically", async () => {
  const f = await resultFixture();
  await expect(f.service.finalize(owner, f.event.id, { version: 10 })).rejects.toMatchObject({
    message: "EVERY_INCLUDED_TABLE_RESULT_REQUIRED",
  });
  expect((await f.service.detail(owner, f.event.id)).resultsReady).toBe(false);
  const saved = await f.service.saveResult(owner, f.event.id, id, {
    ...draftScores(),
    version: 10,
  });
  expect(saved.event).toMatchObject({ status: "CONFIRMED", version: 11, resultsReady: true });
  expect(saved.table.resultDraft).toEqual(draftScores());
  expect(f.tables.get(id)?.results).toBeUndefined();
  expect(f.ratings.applyTableResult).not.toHaveBeenCalled();
  expect(f.notifications.notifyMany).not.toHaveBeenCalled();
  expect((await f.service.tableDetail(guest, f.event.id, id)).resultDraft).toBeUndefined();
  const edited = { ...draftScores(), lowerWins: true };
  await f.service.saveResult(owner, f.event.id, id, { ...edited, version: 11 });
  const ended = await f.service.finalize(owner, f.event.id, { version: 12 });
  expect(ended.status).toBe("TERMINATED");
  expect(f.tables.get(id)?.results).toMatchObject({
    lowerWins: true,
    entries: expect.arrayContaining([expect.objectContaining({ userId: guest, rank: 1 })]),
  });
  expect(f.tables.get(id)?.resultDraft).toBeUndefined();
  expect(f.tables.get(other)?.results).toBeUndefined();
  expect(f.ratings.applyTableResult).toHaveBeenCalledOnce();
  expect(sentNotices(f, "event_results_available")).toEqual([
    expect.objectContaining({
      recipientUserId: guest,
      resourceHref: `/events/${f.event.id}/tables/${id}`,
      details: { tableName: "Game 1" },
    }),
  ]);
  await expect(
    f.service.saveResult(owner, f.event.id, id, { ...edited, version: ended.version }),
  ).rejects.toMatchObject({ message: "EVENT_NOT_CONFIRMED" });
});
it("rejects non-admin, excluded, stale and malformed provisional result writes without side effects", async () => {
  const f = await resultFixture(),
    input = { ...draftScores(), version: 10 };
  await expect(f.service.saveResult(guest, f.event.id, id, input)).rejects.toMatchObject({
    message: "EVENT_ADMIN_REQUIRED",
  });
  await expect(f.service.saveResult(owner, f.event.id, other, input)).rejects.toMatchObject({
    message: "TABLE_NOT_CONFIRMED",
  });
  await expect(
    f.service.saveResult(owner, f.event.id, id, { ...input, version: 9 }),
  ).rejects.toMatchObject({ message: "EVENT_CHANGED" });
  await expect(
    f.service.saveResult(owner, f.event.id, id, { ...input, entries: [input.entries[0]] }),
  ).rejects.toMatchObject({ message: "RESULTS_REQUIRE_EVERY_PLAYER_ONCE" });
  await expect(
    f.service.saveResult(owner, f.event.id, id, {
      ...input,
      tieBreaks: [{ score: "2", orderedUserIds: [owner, guest] }],
    }),
  ).rejects.toMatchObject({ message: "INVALID_TIE_BREAK" });
  f.repo.table.mockResolvedValueOnce(null);
  await expect(f.service.saveResult(owner, f.event.id, id, input)).rejects.toMatchObject({
    message: "TABLE_NOT_FOUND",
  });
  const stored = f.tables.get(id);
  if (!stored) throw new Error("Missing included Table fixture");
  f.repo.table.mockResolvedValueOnce({ ...stored, eventId: other });
  await expect(f.service.saveResult(owner, f.event.id, id, input)).rejects.toMatchObject({
    message: "TABLE_NOT_FOUND",
  });
  f.tables.set(id, {
    ...stored,
    results: {
      ...draftScores(),
      entries: [
        { userId: owner, score: "2", rank: 1 },
        { userId: guest, score: "1", rank: 2 },
      ],
      finalizedAt: "2027-01-03T10:00:00Z",
    },
  });
  await expect(f.service.saveResult(owner, f.event.id, id, input)).rejects.toMatchObject({
    message: "TABLE_RESULTS_IMMUTABLE",
  });
  expect(f.tables.get(id)?.resultDraft).toBeUndefined();
  expect(f.events.get(f.event.id)?.version).toBe(10);
  expect(f.ratings.applyTableResult).not.toHaveBeenCalled();
});
it("does not finalize when one of several included tables lacks a saved result", async () => {
  const f = await resultFixture();
  f.tables.set(other, { ...f.tables.get(other)!, confirmed: f.tables.get(id)!.confirmed });
  const saved = await f.service.saveResult(owner, f.event.id, id, {
    ...draftScores(),
    version: 10,
  });
  expect(saved.event.resultsReady).toBe(false);
  await expect(f.service.finalize(owner, f.event.id, { version: 11 })).rejects.toMatchObject({
    message: "EVERY_INCLUDED_TABLE_RESULT_REQUIRED",
  });
  expect(f.ratings.applyTableResult).not.toHaveBeenCalled();
  expect(f.tables.get(id)?.results).toBeUndefined();
});
it("projects only own source seats into Event summaries, matching Table reads without persisting positions", async () => {
  const f = setup(),
    event = await f.create();
  expect(event.myRegistrations).toEqual([]);
  for (const [sequence, userId] of [owner, guest, waiter].entries()) {
    f.registrations.set(userId, {
      id: userId,
      eventId: event.id,
      tableId: id,
      userId,
      kind: "SELF",
      status: "ACCEPTED",
      sequence,
      priorityAt: event.createdAt,
      version: 1,
      gameVotes: {},
      createdAt: event.createdAt,
      updatedAt: event.createdAt,
    });
  }
  for (const userId of [owner, guest, waiter]) {
    const detail = await f.service.detail(userId, event.id);
    const table = await f.service.tableDetail(userId, event.id, id);
    expect(detail.myRegistrations).toHaveLength(1);
    expect(detail.myRegistrations[0]).toMatchObject({ userId, position: table.myPosition });
    expect(detail.myRegistrations[0].position).toBe(userId === waiter ? "WAITING" : "SEATED");
  }
  expect([...f.registrations.values()].every((row) => !("position" in row))).toBe(true);
});
it("uses immutable frozen rosters and leaves missing Table evidence unknown", async () => {
  const f = setup(),
    event = await f.create();
  const registration: TableRegistration = {
    id,
    eventId: event.id,
    tableId: id,
    userId: guest,
    kind: "SELF",
    status: "ACCEPTED",
    sequence: 9,
    priorityAt: event.createdAt,
    version: 1,
    gameVotes: {},
    createdAt: event.createdAt,
    updatedAt: event.createdAt,
  };
  f.registrations.set(id, registration);
  f.events.set(event.id, { ...f.events.get(event.id)!, status: "CONFIRMED" });
  f.tables.set(id, {
    ...f.tables.get(id)!,
    confirmed: { gameId: 1, playerIds: [guest], startsAt: "2027-01-03T09:00:00Z" },
  });
  expect((await f.service.detail(guest, event.id)).myRegistrations[0].position).toBe("FROZEN");
  f.tables.set(id, {
    ...f.tables.get(id)!,
    confirmed: { gameId: 1, playerIds: [owner], startsAt: "2027-01-03T09:00:00Z" },
  });
  expect((await f.service.detail(guest, event.id)).myRegistrations[0].position).toBe("WAITING");
  f.tables.delete(id);
  expect((await f.service.detail(guest, event.id)).myRegistrations[0].position).toBeUndefined();
});

it("keeps notifications unread after successful and rejected votes", async () => {
  const f = setup("PRIVATE"),
    input = privateBody();
  input.tables[0].games.push({ gameId: 2 });
  const event = await f.service.create(owner, input);
  await f.service.join(owner, event.id, id, {
    ...f.participation(event.id, id),
    gameVotes: { "1": "YES", "2": "NO" },
  });
  await f.service.vote(owner, event.id, {
    kind: "date",
    optionId: id,
    vote: "YES",
  });
  expect(f.notifications.acknowledgeItems).not.toHaveBeenCalled();
  await expect(
    f.service.vote(owner, event.id, {
      kind: "game",
      tableId: id,
      gameId: 1,
      vote: "NO",
    }),
  ).rejects.toMatchObject({ code: "GAME_POSITIVE_AVAILABILITY_REQUIRED" });
  expect(f.notifications.acknowledgeItems).not.toHaveBeenCalled();
});
it.each([null, "PRIVATE", "PUBLIC"] as const)(
  "deletes planning Event/Table atomically through creator/version guards (%s)",
  async (type) => {
    const s = setup(type),
      input = body();
    input.groupId = type ? other : null;
    input.tables.push({ ...input.tables[0], id: other, name: "Second table" });
    if (type === "PUBLIC") {
      input.endsAt = "2027-01-03T18:00:00Z";
      input.bookingClosesAt = "2027-01-02T08:00:00Z";
    }
    const event = await s.service.create(owner, input);
    const invitation = await s.service.register(owner, event.id, id, guest);
    await s.accept(invitation);
    const version = s.events.get(event.id)!.version;
    await expect(s.service.remove(guest, event.id, { version })).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    await expect(s.service.removeTable(guest, event.id, id, { version })).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    for (const action of [
      () => s.service.remove(owner, event.id, { version: version + 1 }),
      () => s.service.removeTable(owner, event.id, id, { version: version + 1 }),
    ])
      await expect(action()).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    await expect(
      s.service.removeTable(owner, event.id, "missing", { version }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    const result = await s.service.removeTable(owner, event.id, id, { version });
    expect(result.tableCount).toBe(1);
    expect(result.version).toBe(version + 1);
    expect(s.tables.get(id)?.removedAt).toBeTruthy();
    expect(
      [...s.registrations.values()]
        .filter((row) => row.tableId === id)
        .every((row) => row.status === "CANCELLED"),
    ).toBe(true);
    expect(s.tables.get(other)?.removedAt).toBeUndefined();
    await expect(
      s.service.removeTable(owner, event.id, other, { version: result.version }),
    ).rejects.toMatchObject({ code: "EVENT_TABLE_LIMIT" });
    expect(await s.service.remove(owner, event.id, { version: result.version })).toEqual({
      id: event.id,
      groupId: input.groupId,
    });
    expect(s.events.has(event.id)).toBe(false);
    expect(s.tables.size).toBe(0);
    expect(s.registrations.size).toBe(0);
    expect(s.ratings.applyTableResult).not.toHaveBeenCalled();
  },
);
it.each(["CONFIRMED", "TERMINATED"] as const)(
  "never deletes immutable/non-planning %s Event or Table",
  async (status) => {
    const s = setup(),
      event = await s.create();
    s.events.set(event.id, { ...s.events.get(event.id)!, status });
    await expect(
      s.service.remove(owner, event.id, { version: event.version }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_PLANNING" });
    await expect(
      s.service.removeTable(owner, event.id, id, { version: event.version }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_PLANNING" });
    expect(s.repo.remove).not.toHaveBeenCalled();
    expect(s.repo.removeTable).not.toHaveBeenCalled();
  },
);
it("permits authorized Planning deletion at the exact public cutoff", async () => {
  const s = setup("PUBLIC"),
    event = await s.create();
  s.tables.set(other, { ...s.tables.get(id)!, id: other, order: 1 });
  vi.setSystemTime(new Date(event.bookingClosesAt!));
  const saved = await s.service.removeTable(owner, event.id, id, { version: event.version });
  expect(s.tables.get(id)?.removedAt).toBeDefined();
  await expect(s.service.remove(owner, event.id, { version: saved.version })).resolves.toEqual({
    id: event.id,
    groupId: other,
  });
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("projects social access in lists and details for confirmed participants and respects bilateral blocks", async () => {
  const f = setup("PRIVATE");
  const event = await f.create();
  expect(event.socialAccess).toMatchObject({ role: "admin", canChat: true, canReadWall: false });
  await f.service.join(guest, event.id, id, f.participation(event.id, id));
  f.events.set(event.id, { ...f.events.get(event.id)!, status: "CONFIRMED" });
  const allowed = { role: "participant", canChat: true, canReadWall: true, canPost: false };
  expect((await f.service.list(guest, { limit: 20 })).items[0].socialAccess).toMatchObject(allowed);
  expect((await f.service.detail(guest, event.id)).socialAccess).toMatchObject(allowed);
  f.relationships.getBlockedUserIds.mockResolvedValue([owner]);
  f.relationships.isBlocked.mockImplementation(
    async (viewer, target) => viewer === guest && target === owner,
  );
  const denied = { canChat: false, canReadWall: false, canPost: false };
  expect((await f.service.list(guest, { limit: 20 })).items[0].socialAccess).toMatchObject(denied);
  expect((await f.service.detail(guest, event.id)).socialAccess).toMatchObject(denied);
});

describe("creation correlation without client identity authority", () => {
  it.each([undefined, false, true])(
    "derives reduction from player preference on create and edit despite legacy flag=%s",
    async (allowBestReduction) => {
      const f = setup();
      const input = { ...body(), playerPreference: "BEST" as const, allowBestReduction };
      const created = await f.service.create(owner, input);
      expect(created.allowBestReduction).toBe(true);
      expect(f.events.get(created.id)?.allowBestReduction).toBe(true);
      const { groupId: _group, ...fields } = input;
      const players = await f.service.update(owner, created.id, {
        ...fields,
        playerPreference: "MORE_PLAYERS",
        allowBestReduction: true,
        version: created.version,
        removedTableIds: [],
      });
      expect(players.allowBestReduction).toBe(false);
      const best = await f.service.update(owner, created.id, {
        ...fields,
        version: players.version,
        removedTableIds: [],
      });
      expect(best.allowBestReduction).toBe(true);
      expect(f.events.get(created.id)?.allowBestReduction).toBe(true);
    },
  );
  it("persists and returns the optional correlation on create/read/list and keeps it immutable across planning edits", async () => {
    const f = setup();
    const clientRequestId = "99999999-9999-4999-8999-999999999999";
    const input = { ...body(), clientRequestId };
    const created = await f.service.create(owner, input);
    expect(created.clientRequestId).toBe(clientRequestId);
    expect(created.id).not.toBe(clientRequestId);
    expect(f.events.get(created.id)).toMatchObject({
      id: created.id,
      clientRequestId,
      adminUserId: owner,
    });
    expect((await f.service.detail(owner, created.id)).clientRequestId).toBe(clientRequestId);
    expect((await f.service.list(owner, { limit: 20 })).items[0].clientRequestId).toBe(
      clientRequestId,
    );
    const { groupId: _group, clientRequestId: _request, ...fields } = input;
    await f.service.update(owner, created.id, {
      ...fields,
      name: "Edited event",
      version: created.version,
      tables: [],
      removedTableIds: [],
    });
    expect(f.events.get(created.id)).toMatchObject({
      clientRequestId,
      name: "Edited event",
      version: 2,
    });
    expect(created.myRegistrations).toEqual([]);
    expect(created.participantCount).toBe(0);
  });
});

describe("atomic invitation acceptance", () => {
  it("returns only the exact committed parent epoch, separately from the stored registration version", async () => {
    const f = setup();
    const event = await f.create();
    const invite = await f.service.register(owner, event.id, id, guest);
    expect(invite.eventVersion).toBe(f.events.get(event.id)?.version);
    expect(invite.eventVersion).toBe(event.version + 1);
    expect(f.registrations.get(invite.id)).not.toHaveProperty("eventVersion");
    const accepted = await f.accept(invite);
    expect(accepted.eventVersion).toBe(f.events.get(event.id)?.version);
    expect(accepted.eventVersion).toBe(invite.eventVersion + 1);
    expect(accepted.version).toBe(invite.version + 1);
    expect(f.registrations.get(invite.id)).not.toHaveProperty("eventVersion");
    const cancelled = await f.service.registrationAction(guest, invite.id, {
      action: "cancel",
      version: accepted.version,
    });
    expect(cancelled.eventVersion).toBe(f.events.get(event.id)?.version);
    expect(cancelled.eventVersion).toBe(accepted.eventVersion + 1);
    expect(f.registrations.get(invite.id)).not.toHaveProperty("eventVersion");
  });
  it.each([false, true])(
    "rejects missing/foreign invitation Tables before writes: foreign=%s",
    async (foreign) => {
      const f = setup(),
        event = await f.create(),
        invite = await f.service.register(owner, event.id, id, guest);
      f.repo.table.mockResolvedValueOnce(foreign ? { ...f.tables.get(id)!, eventId: other } : null);
      f.repo.saveRegistration.mockClear();
      await expect(f.accept(invite)).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
      expect(f.repo.saveRegistration).not.toHaveBeenCalled();
      expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
    },
  );
  it.each([null, "PRIVATE", "PUBLIC"] as const)(
    "requires valid current choices before any acceptance write: %s",
    async (type) => {
      const f = setup(type),
        event = await f.create(),
        invite = await f.service.register(owner, event.id, id, guest);
      const choices = f.participation(event.id, id);
      const invalid: Array<{ input: JoinTableInput | undefined; code: string }> = [
        { input: undefined, code: "TABLE_GAME_AVAILABILITY_REQUIRED" },
        { input: { ...choices, version: choices.version - 1 }, code: "EVENT_CHANGED" },
        { input: { ...choices, gameVotes: { "1": "NO" } }, code: "INVALID_JOIN_GAME_VOTES" },
        { input: { ...choices, gameVotes: { "2": "YES" } }, code: "INVALID_JOIN_GAME_VOTES" },
        {
          input: { ...choices, gameVotes: { "1": "YES", "2": "NO" } },
          code: "INVALID_JOIN_GAME_VOTES",
        },
      ];
      if (type !== "PUBLIC") {
        const availability = choices.availability!;
        invalid.push(
          { input: { ...choices, availability: undefined }, code: "EVENT_AVAILABILITY_REQUIRED" },
          {
            input: {
              ...choices,
              availability: { ...availability, version: availability.version - 1 },
            },
            code: "EVENT_CHANGED",
          },
          {
            input: {
              ...choices,
              availability: { ...availability, dateVotes: { [id]: "UNKNOWN" as never } },
            },
            code: "INVALID_JOIN_AVAILABILITY",
          },
          {
            input: { ...choices, availability: { ...availability, locationVotes: { [id]: "NO" } } },
            code: "INVALID_JOIN_AVAILABILITY",
          },
          {
            input: { ...choices, availability: { ...availability, dateVotes: { [other]: "YES" } } },
            code: "INVALID_JOIN_AVAILABILITY",
          },
        );
      } else
        invalid.push({
          input: {
            ...choices,
            availability: {
              version: choices.version,
              dateVotes: { [id]: "YES" },
              locationVotes: { [id]: "YES" },
            },
          },
          code: "INVALID_JOIN_AVAILABILITY",
        });
      const before = structuredClone(f.events.get(event.id));
      f.repo.saveRegistration.mockClear();
      f.repo.saveVoter.mockClear();
      f.repo.save.mockClear();
      for (const { input, code } of invalid)
        await expect(
          f.service.registrationAction(guest, invite.id, {
            action: "accept",
            version: invite.version,
            participation: input as JoinTableInput,
          }),
        ).rejects.toMatchObject({ code });
      expect(f.repo.saveRegistration).not.toHaveBeenCalled();
      expect(f.repo.saveVoter).not.toHaveBeenCalled();
      expect(f.repo.save).not.toHaveBeenCalled();
      expect(f.events.get(event.id)).toEqual(before);
      expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
      expect(f.registrations.get(invite.id)?.gameVotes).toEqual({});
    },
  );
  it.each([null, "PRIVATE", "PUBLIC"] as const)(
    "accepts with choices without changing invitation priority or creating another registration: %s",
    async (type) => {
      const f = setup(type),
        event = await f.create(),
        invite = await f.service.register(owner, event.id, id, guest);
      const participation = f.participation(event.id, id);
      participation.gameVotes = { "1": "IF_NEEDED" };
      const accepted = await f.service.registrationAction(guest, invite.id, {
        action: "accept",
        version: invite.version,
        participation,
      });
      expect(accepted).toMatchObject({
        id: invite.id,
        status: "ACCEPTED",
        version: invite.version + 1,
        priorityAt: invite.priorityAt,
        sequence: invite.sequence,
        gameVotes: {},
      });
      expect(f.registrations.size).toBe(1);
      if (type !== "PUBLIC")
        expect(f.repo.saveVoter).toHaveBeenLastCalledWith(
          expect.objectContaining({
            eventId: event.id,
            userId: guest,
            dateVotes: participation.availability!.dateVotes,
            locationVotes: participation.availability!.locationVotes,
          }),
        );
      else expect(f.repo.saveVoter).not.toHaveBeenCalled();
    },
  );
  it("still requires date/location choices for PRIVATE invitations when another Table is already accepted", async () => {
    const f = setup("PRIVATE"),
      input = body();
    input.groupId = other;
    input.tables.push({ ...input.tables[0], id: other, name: "Second table" });
    const event = await f.service.create(owner, input);
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    const invite = await f.service.register(owner, event.id, other, guest);
    const choices = f.participation(event.id, other);
    delete choices.availability;
    await expect(
      f.service.registrationAction(guest, invite.id, {
        action: "accept",
        version: invite.version,
        participation: choices,
      }),
    ).rejects.toMatchObject({ code: "EVENT_AVAILABILITY_REQUIRED" });
    expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
  });
});

describe("unified event core — real consent, no synthetic Match writes", () => {
  it.each([null, "PRIVATE"] as const)(
    "reads only authorized %s Table candidates with source paging and no extra profile disclosure",
    async (type) => {
      const f = setup(type),
        event = await f.create();
      f.repo.invitationCandidates.mockResolvedValue([
        { clerkId: guest, name: "Guest", email: "guest@example.test" },
        {
          clerkId: waiter,
          name: "Waiter",
          email: "waiter@example.test",
          username: "waiter",
          avatarUrl: "https://example.test/avatar.png",
        },
      ]);
      const first = await f.service.invitationCandidates(owner, event.id, id, {
        limit: 1,
        query: "play",
      });
      expect(first).toEqual({
        items: [
          {
            id: guest,
            name: "Guest",
            username: null,
            invitationBlockReason: null,
            email: type ? null : "guest@example.test",
            avatarUrl: null,
          },
        ],
        nextCursor: guest,
        eventVersion: event.version,
      });
      expect(f.repo.invitationCandidates).toHaveBeenCalledWith(
        type ? expect.objectContaining({ id: other }) : null,
        owner,
        id,
        { limit: 1, query: "play" },
      );
      f.repo.invitationCandidates.mockResolvedValue([
        {
          clerkId: waiter,
          name: "Waiter",
          email: "waiter@example.test",
          username: "waiter",
          avatarUrl: "https://example.test/avatar.png",
        },
      ]);
      const second = await f.service.invitationCandidates(owner, event.id, id, {
        limit: 1,
        cursor: guest,
      });
      expect(second.items[0]).toMatchObject({
        id: waiter,
        username: "waiter",
        avatarUrl: "https://example.test/avatar.png",
      });
      expect(second.nextCursor).toBeNull();
      expect(second.eventVersion).toBe(event.version);
      await expect(
        f.service.invitationCandidates(guest, event.id, id, { limit: 20 }),
      ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
      await expect(
        f.service.invitationCandidates(owner, event.id, other, { limit: 20 }),
      ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
      for (const username of ["handle", undefined]) {
        f.repo.invitationCandidates.mockResolvedValue([
          { clerkId: guest, name: "", email: "guest@example.test", username },
        ]);
        expect(
          (await f.service.invitationCandidates(owner, event.id, id, { limit: 20 })).items[0].name,
        ).toBe(username ?? guest);
      }
      f.repo.invitationCandidates.mockResolvedValue([]);
      expect(
        (await f.service.invitationCandidates(owner, event.id, id, { limit: 20 })).items,
      ).toEqual([]);
      f.events.set(event.id, { ...f.events.get(event.id)!, status: "CONFIRMED" });
      await expect(
        f.service.invitationCandidates(owner, event.id, id, { limit: 20 }),
      ).rejects.toMatchObject({ code: "EVENT_NOT_PLANNING" });
      expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    },
  );
  it("creates, replaces, and removes a named guest demonstrator without an account or duty", async () => {
    const f = setup("PUBLIC");
    const fields = {
      ...body(),
      groupId: other,
      visibility: "PUBLIC" as const,
      endsAt: "2027-01-03T18:00:00Z",
      bookingClosesAt: "2027-01-02T08:00:00Z",
    };
    const plannedTable = { ...fields.tables[0], demonstratorGuestName: "  Arianna  " };
    const created = await f.service.create(
      owner,
      createPlannedEventSchema.parse({ ...fields, tables: [plannedTable] }),
    );
    expect(f.tables.get(id)).toMatchObject({ demonstratorGuestName: "Arianna" });
    expect(f.tables.get(id)).not.toHaveProperty("demonstratorUserId");
    expect(f.registrations.size).toBe(0);
    expect(f.notifications.notifyMany).not.toHaveBeenCalled();

    const shown = await f.service.tableDetail(owner, created.id, id);
    expect(shown).toMatchObject({
      demonstratorGuestName: "Arianna",
      demonstratorName: "Arianna",
      demonstratorAvatarUrl: null,
      myRegistration: null,
    });
    expect(shown).not.toHaveProperty("demonstratorUserId");
    expect(f.users.findByIds).not.toHaveBeenCalled();
    expect(f.groups.membership).not.toHaveBeenCalled();
    expect((await f.service.detail(owner, created.id)).myDemonstrator).toBe(false);

    const { tables: _tables, groupId: _groupId, ...editFields } = fields;
    const edit = (version: number, table: (typeof fields.tables)[number]) =>
      f.service.update(
        owner,
        created.id,
        editPlannedEventSchema.parse({
          ...editFields,
          version,
          tables: [table],
          removedTableIds: [],
        }),
      );
    const registered = await edit(created.version, {
      ...fields.tables[0],
      demonstratorUserId: guest,
    });
    expect(f.tables.get(id)?.demonstratorUserId).toBe(guest);
    expect(f.tables.get(id)).not.toHaveProperty("demonstratorGuestName");
    expect(f.groups.membership).toHaveBeenCalledWith(other, guest);

    const renamed = await edit(registered.version, {
      ...fields.tables[0],
      demonstratorGuestName: "Bruno",
    });
    expect(f.tables.get(id)?.demonstratorGuestName).toBe("Bruno");
    expect(f.tables.get(id)).not.toHaveProperty("demonstratorUserId");

    await edit(renamed.version, fields.tables[0]);
    expect(f.tables.get(id)).not.toHaveProperty("demonstratorGuestName");
    expect((await f.service.tableDetail(owner, created.id, id)).demonstratorName).toBeNull();
    expect(f.registrations.size).toBe(0);
    expect(f.groups.membership).not.toHaveBeenCalledWith(other, "Bruno");
  });
  it("keeps conflicting PUBLIC invitees visible with the write policy's reason, including non-playing demonstrators", async () => {
    const f = setup("PUBLIC"),
      input = {
        ...body(),
        groupId: other,
        endsAt: "2027-01-03T18:00:00Z",
        bookingClosesAt: "2027-01-02T08:00:00Z",
      };
    const adjacentId = "33333333-3333-4333-8333-333333333333";
    input.tables.push(
      {
        ...input.tables[0],
        id: other,
        name: "Overlapping",
        startsAt: "2027-01-03T08:30:00Z",
        demonstratorUserId: "demo",
      },
      {
        ...input.tables[0],
        id: adjacentId,
        name: "Adjacent",
        startsAt: "2027-01-03T09:00:00Z",
        demonstratorUserId: "adjacent",
      },
    );
    const event = await f.service.create(owner, input);
    await f.service.register(owner, event.id, other, "pending");
    const accepted = await f.service.register(owner, event.id, other, "accepted");
    await f.accept(accepted);
    const cancelled = await f.service.register(owner, event.id, other, "cancelled");
    await f.service.registrationAction(owner, cancelled.id, {
      action: "remove",
      version: cancelled.version,
    });
    const candidates = ["demo", "pending", "accepted", "adjacent", "cancelled", "free"];
    f.repo.invitationCandidates.mockResolvedValue(
      candidates.map((clerkId) => ({ clerkId, name: clerkId, email: `${clerkId}@example.test` })),
    );
    f.repo.allTables.mockClear();
    f.repo.allRegistrations.mockClear();
    const writes = f.repo.saveRegistration.mock.calls.length;
    const page = await f.service.invitationCandidates(owner, event.id, id, { limit: 2 });
    expect(page.items.map((row) => [row.id, row.invitationBlockReason])).toEqual([
      ["demo", "TABLE_TIME_CONFLICT"],
      ["pending", "TABLE_TIME_CONFLICT"],
    ]);
    expect(page.nextCursor).toBe("pending");
    expect(f.repo.allTables).toHaveBeenCalledOnce();
    expect(f.repo.allRegistrations).toHaveBeenCalledOnce();
    const all = await f.service.invitationCandidates(owner, event.id, id, { limit: 20 });
    expect(all.items.map((row) => [row.id, row.invitationBlockReason])).toEqual([
      ["demo", "TABLE_TIME_CONFLICT"],
      ["pending", "TABLE_TIME_CONFLICT"],
      ["accepted", "TABLE_TIME_CONFLICT"],
      ["adjacent", null],
      ["cancelled", null],
      ["free", null],
    ]);
    expect(
      all.items.every(
        (row) => row.email === null && !("presence" in row) && !("conflictingTableId" in row),
      ),
    ).toBe(true);
    expect(f.repo.saveRegistration.mock.calls).toHaveLength(writes);
    await expect(f.service.register(owner, event.id, id, "demo")).rejects.toMatchObject({
      code: "TABLE_TIME_CONFLICT",
    });
  });
  it("requires explicit current game votes and protects the final positive game under the Event lock", async () => {
    const f = setup(),
      input = body();
    input.tables[0].games.push({ gameId: 2 });
    const event = await f.service.create(owner, input);
    await expect(f.service.join(owner, event.id, id)).rejects.toMatchObject({
      code: "EVENT_AVAILABILITY_REQUIRED",
    });
    for (const gameVotes of [
      {},
      { "1": "NO", "2": "NO" },
      { "1": "UNKNOWN", "2": "YES" },
      { "3": "YES" },
    ])
      await expect(
        f.service.join(owner, event.id, id, {
          ...f.participation(event.id, id),
          gameVotes,
        } as never),
      ).rejects.toMatchObject({ code: "INVALID_JOIN_GAME_VOTES" });
    await expect(
      f.service.join(owner, event.id, id, {
        ...f.participation(event.id, id),
        version: event.version + 1,
        gameVotes: { "1": "YES" },
      }),
    ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    const row = await f.service.join(owner, event.id, id, {
      ...f.participation(event.id, id),
      gameVotes: { "1": "YES", "2": "NO" },
    });
    expect(row.gameVotes).toEqual({ "1": "YES", "2": "NO" });
    await expect(
      f.service.vote(owner, event.id, { kind: "game", tableId: id, gameId: 1, vote: "NO" }),
    ).rejects.toMatchObject({ code: "GAME_POSITIVE_AVAILABILITY_REQUIRED" });
    await f.service.vote(owner, event.id, {
      kind: "game",
      tableId: id,
      gameId: 1,
      vote: "IF_NEEDED",
    });
    const table = f.tables.get(id)!;

    await f.service.vote(owner, event.id, { kind: "game", tableId: id, gameId: 2, vote: "YES" });
    await f.service.vote(owner, event.id, { kind: "game", tableId: id, gameId: 1, vote: "NO" });
    await expect(
      f.service.vote(owner, event.id, { kind: "game", tableId: id, gameId: 2, vote: "NO" }),
    ).rejects.toMatchObject({ code: "GAME_POSITIVE_AVAILABILITY_REQUIRED" });
    await expect(
      f.service.vote(owner, event.id, {
        kind: "game",
        tableId: id,
        gameId: 2,
        vote: "UNKNOWN",
      } as never),
    ).rejects.toMatchObject({ code: "INVALID_VOTE" });
    f.tables.set(id, { ...table, games: table.games.slice(0, 1) });
    await expect(
      f.service.vote(owner, event.id, { kind: "game", tableId: id, gameId: 1, vote: "NO" }),
    ).rejects.toMatchObject({ code: "FIXED_OPTION" });
  });
  it("reuses existing PRIVATE participation on another Table without replacing Event preferences", async () => {
    const f = setup("PRIVATE"),
      event = await f.create();
    f.tables.set(other, { ...f.tables.get(id)!, id: other, order: 1 });
    const pending = await f.service.register(owner, event.id, id, guest);
    await expect(f.service.join(guest, event.id, other)).rejects.toMatchObject({
      code: "EVENT_AVAILABILITY_REQUIRED",
    });
    await f.service.registrationAction(guest, pending.id, {
      action: "decline",
      version: pending.version,
    });
    await f.service.join(
      guest,
      event.id,
      id,
      joinChoices({
        version: f.events.get(event.id)!.version,
        dateVotes: { [id]: "YES" },
        locationVotes: { [id]: "IF_NEEDED" },
      }),
    );
    const previous = clone(f.votes.get(`${event.id}|${guest}`));
    const second = await f.service.join(guest, event.id, other, {
      version: f.events.get(event.id)!.version,
      gameVotes: { "1": "IF_NEEDED" },
    });
    expect(second).toMatchObject({ status: "ACCEPTED", tableId: other, userId: guest });
    expect(f.votes.get(`${event.id}|${guest}`)).toEqual(previous);
    expect(f.repo.saveVoter).toHaveBeenCalledTimes(1);
  });
  it("rejects removing the final positive date/venue, allowing positive switches and another current alternative", async () => {
    const f = setup("PRIVATE"),
      event = await f.service.create(owner, privateBody());
    await f.service.join(
      guest,
      event.id,
      id,
      joinChoices({
        version: event.version,
        dateVotes: { [id]: "YES", [other]: "NO" },
        locationVotes: { [id]: "IF_NEEDED", [other]: "NO" },
      }),
    );
    for (const kind of ["date", "location"] as const) {
      await expect(
        f.service.vote(guest, event.id, { kind, optionId: id, vote: "NO" }),
      ).rejects.toMatchObject({ code: "EVENT_POSITIVE_AVAILABILITY_REQUIRED" });
      await f.service.vote(guest, event.id, { kind, optionId: id, vote: "IF_NEEDED" });
      await f.service.vote(guest, event.id, { kind, optionId: id, vote: "YES" });
    }

    for (const kind of ["date", "location"] as const) {
      await f.service.vote(guest, event.id, { kind, optionId: other, vote: "IF_NEEDED" });
      await f.service.vote(guest, event.id, { kind, optionId: id, vote: "NO" });
      await expect(
        f.service.vote(guest, event.id, { kind, optionId: other, vote: "NO" }),
      ).rejects.toMatchObject({ code: "EVENT_POSITIVE_AVAILABILITY_REQUIRED" });
    }
    expect(f.votes.get(`${event.id}|${guest}`)).toMatchObject({
      dateVotes: { [id]: "NO", [other]: "IF_NEEDED" },
      locationVotes: { [id]: "NO", [other]: "IF_NEEDED" },
    });
    await expect(
      f.service.vote(guest, event.id, { kind: "game", tableId: id, gameId: 1, vote: "NO" }),
    ).rejects.toMatchObject({ code: "FIXED_OPTION" });
  });
  it("updates PRIVATE Event availability with a second Table join, enforcing the same complete positive choices", async () => {
    const f = setup("PRIVATE"),
      event = await f.service.create(owner, privateBody());
    f.tables.set(other, { ...f.tables.get(id)!, id: other, order: 1 });
    await f.service.join(
      guest,
      event.id,
      id,
      joinChoices({
        version: event.version,
        dateVotes: { [id]: "YES", [other]: "NO" },
        locationVotes: { [id]: "IF_NEEDED", [other]: "NO" },
      }),
    );
    const availability = {
      version: f.events.get(event.id)!.version,
      dateVotes: { [id]: "IF_NEEDED" as const, [other]: "NO" as const },
      locationVotes: { [id]: "YES" as const, [other]: "NO" as const },
    };
    await expect(
      f.service.join(
        guest,
        event.id,
        other,
        joinChoices({ ...availability, dateVotes: { [id]: "NO" } }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_JOIN_AVAILABILITY" });
    expect(f.repo.saveVoter).toHaveBeenCalledTimes(1);
    const row = await f.service.join(guest, event.id, other, {
      ...joinChoices(availability),
      gameVotes: { "1": "IF_NEEDED" },
    });
    expect(row).toMatchObject({
      status: "ACCEPTED",
      tableId: other,
      gameVotes: {},
    });
    expect(f.votes.get(`${event.id}|${guest}`)).toMatchObject({
      dateVotes: availability.dateVotes,
      locationVotes: availability.locationVotes,
    });
    expect(f.repo.saveVoter).toHaveBeenCalledTimes(2);
  });
  it("requires complete current PRIVATE availability before voluntary enrollment writes", async () => {
    const f = setup("PRIVATE"),
      event = await f.service.create(owner, privateBody());
    const availability = {
      version: event.version,
      dateVotes: { [id]: "YES" as const, [other]: "NO" as const },
      locationVotes: { [id]: "IF_NEEDED" as const, [other]: "NO" as const },
    };
    await expect(f.service.join(guest, event.id, id)).rejects.toMatchObject({
      code: "EVENT_AVAILABILITY_REQUIRED",
    });
    for (const value of [
      { ...availability, dateVotes: {} },
      { ...availability, locationVotes: {} },
      { ...availability, dateVotes: { [id]: "NO" as const } },
      { ...availability, locationVotes: { [other]: "YES" as const } },
    ])
      await expect(
        f.service.join(guest, event.id, id, joinChoices(value as JoinEventAvailability)),
      ).rejects.toMatchObject({
        code: "INVALID_JOIN_AVAILABILITY",
      });
    await expect(
      f.service.join(
        guest,
        event.id,
        id,
        joinChoices({ ...availability, version: event.version + 1 }),
      ),
    ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    await expect(
      f.service.join(guest, event.id, id, {
        ...joinChoices(availability),
        availability: { ...availability, version: availability.version + 1 },
      }),
    ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    expect(f.repo.saveVoter).not.toHaveBeenCalled();
    const row = await f.service.join(guest, event.id, id, joinChoices(availability));
    expect(row).toMatchObject({
      userId: guest,
      kind: "SELF",
      status: "ACCEPTED",
      gameVotes: {},
    });
    expect(f.votes.get(`${event.id}|${guest}`)).toMatchObject({
      dateVotes: availability.dateVotes,
      locationVotes: availability.locationVotes,
    });
    expect(f.events.get(event.id)?.version).toBe(event.version + 1);
    await f.service.vote(guest, event.id, { kind: "date", optionId: id, vote: "IF_NEEDED" });
    expect(f.votes.get(`${event.id}|${guest}`)?.dateVotes[id]).toBe("IF_NEEDED");
    await expect(
      f.service.vote(guest, event.id, { kind: "date", optionId: id, vote: "UNKNOWN" } as never),
    ).rejects.toMatchObject({ code: "INVALID_VOTE" });
  });
  it("preserves fixed PUBLIC enrollment, rejecting irrelevant preferences and forged invitation preferences", async () => {
    for (const type of ["PUBLIC"] as const) {
      const f = setup(type),
        event = await f.create(),
        availability = {
          version: event.version,
          dateVotes: { [id]: "YES" as const },
          locationVotes: { [id]: "YES" as const },
        };
      await expect(
        f.service.join(owner, event.id, id, joinChoices(availability)),
      ).rejects.toMatchObject({
        code: "EVENT_AVAILABILITY_NOT_REQUIRED",
      });
      expect(
        (
          await f.service.join(owner, event.id, id, {
            version: event.version,
            gameVotes: { "1": "YES" },
          })
        ).status,
      ).toBe("ACCEPTED");
      expect(f.repo.saveVoter).not.toHaveBeenCalled();
    }
    const f = setup("PRIVATE"),
      event = await f.create();
    await expect(
      f.service.register(
        owner,
        event.id,
        id,
        guest,
        joinChoices({
          version: event.version,
          dateVotes: { [id]: "YES" },
          locationVotes: { [id]: "YES" },
        }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_JOIN_AVAILABILITY" });
  });
  it.each([null, "PRIVATE"] as const)(
    "reads current %s Table rankings from the immutable roster/selected game, not pending users or legacy Matches",
    async (type) => {
      const f = setup(type),
        event = await f.create();
      await f.accept(await f.service.register(owner, event.id, id, guest));
      await f.accept(await f.service.register(owner, event.id, id, waiter));
      await f.yes(event.id, guest);
      await f.yes(event.id, waiter);
      await f.confirm(event.id);
      f.ratings.currentForPlayers.mockResolvedValue([
        { userId: guest, score: 100, provisional: false },
        { userId: waiter, score: 200, provisional: true },
      ]);
      f.ratings.tableStats.mockResolvedValue(
        new Map([[waiter, { gamesPlayed: 3, gamesWon: 1, nd: 1 }]]),
      );
      const first = await f.service.tableLeaderboard(owner, event.id, id, { limit: 1 });
      expect(first).toMatchObject({
        gameId: 1,
        scope: type ? "GROUP" : "GLOBAL",
        nextCursor: "1",
        items: [
          {
            userId: waiter,
            score: 200,
            name: waiter,
            avatarUrl: null,
            gamesPlayed: 3,
            gamesWon: 1,
            nd: 1,
            provisional: true,
          },
        ],
      });
      expect(f.ratings.currentForPlayers).toHaveBeenCalledWith(
        [guest, waiter],
        1,
        type ? other : null,
      );
      expect(f.ratings.tableStats).toHaveBeenCalledWith([waiter], 1, type ? other : null);
      f.users.findByIds.mockResolvedValue([]);
      const second = await f.service.tableLeaderboard(owner, event.id, id, {
        limit: 1,
        cursor: "1",
      });
      expect(second).toMatchObject({
        nextCursor: null,
        items: [{ userId: guest, gamesPlayed: 0, gamesWon: 0, nd: 0, name: guest }],
      });
      const frozen = f.events.get(event.id)!;
      f.events.set(event.id, { ...frozen, status: "TERMINATED" });
      f.ratings.currentForPlayers.mockResolvedValue([
        { userId: waiter, score: 250, provisional: false },
        { userId: guest, score: 250, provisional: false },
      ]);
      expect(
        (await f.service.tableLeaderboard(owner, event.id, id, { limit: 20 })).items.map(
          (row) => row.userId,
        ),
      ).toEqual([guest, waiter]);
      expect(f.ratings.applyTableResult).not.toHaveBeenCalled();
    },
  );
  it("never serves planning/excluded/mismatched Table rankings and preserves Event/Group read guards", async () => {
    const f = setup(),
      event = await f.create();
    await expect(
      f.service.tableLeaderboard(owner, event.id, id, { limit: 20 }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_CONFIRMED" });
    await expect(
      f.service.tableLeaderboard(owner, event.id, other, { limit: 20 }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    f.tables.set(id, { ...f.tables.get(id)!, eventId: other });
    await expect(
      f.service.tableLeaderboard(owner, event.id, id, { limit: 20 }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    await expect(
      f.service.tableLeaderboard("outsider", event.id, id, { limit: 20 }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_FOUND" });
    const g = setup("PRIVATE"),
      grouped = await g.create();
    g.groups.membership.mockResolvedValue(null as never);
    await expect(
      g.service.tableLeaderboard("outsider", grouped.id, id, { limit: 20 }),
    ).rejects.toMatchObject({ code: "GROUP_MEMBER_REQUIRED" });
    expect(f.ratings.currentForPlayers).not.toHaveBeenCalled();
    expect(g.ratings.currentForPlayers).not.toHaveBeenCalled();
  });
  it("projects the authorized parent Event schedule in list/detail Table responses without guessing a Table start", async () => {
    const f = setup("PRIVATE"),
      event = await f.create();
    const stored = f.events.get(event.id);
    if (!stored) throw new Error("Missing Event fixture");
    const secondLocation = {
      ...location,
      id: other,
      name: "Other venue",
      timeZone: "America/New_York",
    };
    stored.dates.push({ id: other, day: "2027-01-04", startTime: "16:45" });
    stored.locations.push(secondLocation);
    const table = f.tables.get(id);
    if (!table) throw new Error("Missing Table fixture");
    table.startsAt = "2027-01-04T23:00:00Z";
    const proposed = {
      localStartsAt: "2027-01-03T09:00",
      location: stored.locations[0],
      dateCount: 2,
      locationCount: 2,
      timeZone: stored.timeZone,
      dates: stored.dates.map((row) => ({
        id: row.id,
        localStartsAt: `${row.day}T${row.startTime ?? stored.startTime}`,
      })),
      locations: stored.locations,
    };
    expect((await f.service.tableDetail(owner, event.id, id)).eventSchedule).toEqual(proposed);
    expect((await f.service.tables(owner, event.id, { limit: 20 })).items[0].eventSchedule).toEqual(
      proposed,
    );
    stored.status = "CONFIRMED";
    stored.confirmed = { dateId: other, locationId: other, at: stored.updatedAt };
    expect((await f.service.tableDetail(owner, event.id, id)).eventSchedule).toEqual({
      localStartsAt: "2027-01-04T16:45",
      location: secondLocation,
      dateCount: 1,
      locationCount: 1,
      timeZone: stored.timeZone,
      dates: [{ id: other, localStartsAt: "2027-01-04T16:45" }],
      locations: [secondLocation],
    });
    f.groups.membership.mockResolvedValue(null as never);
    await expect(f.service.tableDetail("outsider", event.id, id)).rejects.toMatchObject({
      code: "GROUP_MEMBER_REQUIRED",
    });
  });
  it("projects approved Group identity and complete accepted/pending totals separately from seat/queue counts", async () => {
    const f = setup("PRIVATE"),
      event = await f.create();
    await f.service.register(owner, event.id, id);
    await f.service.register(owner, event.id, id, guest);
    await f.service.register(waiter, event.id, id);
    await f.service.register(owner, event.id, id, "user_pending_waiter");
    const detail = await f.service.tableDetail(owner, event.id, id);
    expect(detail).toMatchObject({
      groupName: "Club group",
      acceptedCount: 2,
      pendingRegistrationCount: 2,
      seatedCount: 1,
      pendingCount: 1,
      waitingCount: 2,
    });
    const list = await f.service.tables(owner, event.id, { limit: 20 });
    expect(list.items[0]).toMatchObject({
      groupName: "Club group",
      acceptedCount: 2,
      pendingRegistrationCount: 2,
    });
    const solo = setup(),
      soloEvent = await solo.create();
    expect(await solo.service.tableDetail(owner, soloEvent.id, id)).toMatchObject({
      groupName: null,
      managementRole: "admin",
      acceptedCount: 0,
      pendingRegistrationCount: 0,
    });
  });
  it.each([
    "2027-01-03T07:59:00Z",
    "2027-01-03T21:01:00Z",
    "2027-01-03T22:00:00Z",
    "2027-01-04T08:30:00Z",
  ])(
    "rejects public table starts or full durations outside the inclusive event interval: %s",
    async (startsAt) => {
      const f = setup("PUBLIC"),
        input = {
          ...body(),
          groupId: other,
          endsAt: "2027-01-03T22:00:00Z",
          bookingClosesAt: "2027-01-02T08:00:00Z",
        };
      input.tables[0].startsAt = startsAt;
      await expect(f.service.create(owner, input)).rejects.toMatchObject({
        status: 400,
        code: "TABLE_OUTSIDE_EVENT",
      });
      expect(f.events.size).toBe(0);
    },
  );
  it.each([undefined, "2027-01-03T08:00:00Z", "2027-01-03T21:00:00Z"])(
    "accepts default/event-start/latest full-duration public table starts: %s",
    async (startsAt) => {
      const f = setup("PUBLIC"),
        input = {
          ...body(),
          groupId: other,
          endsAt: "2027-01-03T22:00:00Z",
          bookingClosesAt: "2027-01-02T22:59:59Z",
        };
      input.tables[0].startsAt = startsAt;
      await f.service.create(owner, input);
      expect(f.tables.get(id)?.startsAt).toBe(
        new Date(startsAt ?? "2027-01-03T08:00:00Z").toISOString(),
      );
    },
  );
  it.each(["2027-01-03T07:59:00Z", "2027-01-02T23:30:00Z"])(
    "rejects event-day cutoffs in the verified venue zone, even before event start: %s",
    async (bookingClosesAt) => {
      const f = setup("PUBLIC");
      await expect(
        f.service.create(owner, {
          ...body(),
          groupId: other,
          endsAt: "2027-01-03T22:00:00Z",
          bookingClosesAt,
        }),
      ).rejects.toMatchObject({ code: "EVENT_CUTOFF_BEFORE_START_REQUIRED" });
      expect(f.events.size).toBe(0);
      expect(f.tables.size).toBe(0);
    },
  );
  it("accepts same-day public ends and prior-day cutoffs, rejecting overnight writes in the venue zone atomically", async () => {
    const f = setup("PUBLIC"),
      input = {
        ...body(),
        groupId: other,
        endsAt: "2027-01-03T22:59:00Z",
        bookingClosesAt: "2027-01-02T22:59:59Z",
      };
    const event = await f.service.create(owner, input);
    expect(event.endsAt).toBe(input.endsAt.replace("00Z", "00.000Z"));
    const { groupId: _group, ...fields } = input;
    await expect(
      f.service.update(owner, event.id, {
        ...fields,
        endsAt: "2027-01-03T23:30:00Z",
        version: event.version,
        tables: [],
        removedTableIds: [],
      }),
    ).rejects.toMatchObject({ code: "EVENT_END_SAME_DAY_REQUIRED" });
    expect(f.events.get(event.id)?.version).toBe(event.version);
    const fresh = setup("PUBLIC");
    await expect(
      fresh.service.create(owner, { ...input, endsAt: "2027-01-03T23:30:00Z" }),
    ).rejects.toMatchObject({ code: "EVENT_END_SAME_DAY_REQUIRED" });
    expect(fresh.events.size).toBe(0);
    await expect(
      fresh.service.create(owner, { ...input, endsAt: "2027-01-03T08:00:00Z" }),
    ).rejects.toMatchObject({ code: "EVENT_END_AFTER_START_REQUIRED" });
    await expect(
      fresh.service.create(owner, { ...input, bookingClosesAt: "2027-01-03T08:00:00Z" }),
    ).rejects.toMatchObject({ code: "EVENT_CUTOFF_BEFORE_START_REQUIRED" });
  });
  it("exposes aggregate votes only on details, counts each accepted event participant once and excludes pending ballots", async () => {
    const f = setup("PRIVATE"),
      input = privateBody();
    input.tables[0].games.push({ gameId: 2 });
    input.tables[0].maxPlayers = 4;
    input.tables.push({ ...input.tables[0], id: other, name: "Second table" });
    const event = await f.service.create(owner, input);
    await f.service.register(owner, event.id, id);
    await f.service.register(guest, event.id, id);
    await f.service.register(owner, event.id, other);
    const invitation = await f.service.register(owner, event.id, id, waiter);
    f.registrations.set(invitation.id, { ...invitation, gameVotes: { "1": "YES" } });
    f.votes.set(`${event.id}|${waiter}`, {
      eventId: event.id,
      userId: waiter,
      dateVotes: { [id]: "YES" },
      locationVotes: { [id]: "YES" },
      updatedAt: event.createdAt,
    });
    await f.yes(event.id, owner);
    const detail = await f.service.detail(owner, event.id);
    expect(detail.voteCounts?.dates[id]).toEqual({ YES: 1, NO: 0, IF_NEEDED: 0, UNKNOWN: 1 });
    expect(detail.voteCounts?.locations[id]).toEqual({ YES: 1, NO: 0, IF_NEEDED: 0, UNKNOWN: 1 });
    for (const viewer of [detail, await f.service.detail(guest, event.id)]) {
      for (const group of [viewer.voteVoters?.dates[id], viewer.voteVoters?.locations[id]]) {
        expect(group?.YES).toHaveLength(1);
        expect(group?.YES[0]).toMatchObject({ userId: owner, role: "admin" });
        expect(group?.YES[0]).not.toHaveProperty("email");
        expect(group?.NO).toEqual([]);
      }
    }
    expect((await f.service.detail(waiter, event.id)).voteVoters).toBeUndefined();
    expect((await f.service.tableDetail(owner, event.id, id)).gameVoteCounts?.["1"]).toEqual({
      YES: 1,
      NO: 0,
      IF_NEEDED: 0,
      UNKNOWN: 1,
    });
    expect(
      (await f.service.tableDetail(owner, event.id, other)).gameVoteCounts?.["1"].UNKNOWN,
    ).toBe(1);
    expect((await f.service.list(owner, { limit: 20 })).items[0].voteCounts).toBeUndefined();
    expect((await f.service.list(owner, { limit: 20 })).items[0].voteVoters).toBeUndefined();
    expect(
      (await f.service.tables(owner, event.id, { limit: 20 })).items[0].gameVoteCounts,
    ).toBeUndefined();
    await expect(f.service.seats(guest, event.id, id, { limit: 20 }, true)).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    expect((await f.service.tableDetail(waiter, event.id, id)).myRegistration).toMatchObject({
      userId: waiter,
      name: waiter,
      avatarUrl: null,
      status: "PENDING",
    });
    expect(JSON.stringify(await f.service.tableDetail(guest, event.id, id))).not.toContain(waiter);
  });
  it("groups explicit game votes only for same-Table players and current managers", async () => {
    const f = setup("PRIVATE"),
      input = { ...privateBody(), planningMode: "MANUAL" as const };
    input.tables[0].games.push({ gameId: 2 });
    input.tables.push({ ...input.tables[0], id: other, name: "Second table" });
    const event = await f.service.create(owner, input);
    // Keep the owner and moderator as nonplaying managers of this Table.
    const first = await f.service.register(guest, event.id, id);
    await f.service.register("seated-player", event.id, id);
    const queued = await f.service.register(waiter, event.id, id);
    const invited = await f.service.register(owner, event.id, id, "pending-player");
    await f.service.register("another-table-player", event.id, other);
    f.registrations.set(first.id, { ...first, gameVotes: { "1": "YES", "2": "NO", "3": "NO" } });
    f.registrations.set(queued.id, { ...queued, gameVotes: { "1": "IF_NEEDED", "2": "UNKNOWN" } });
    f.registrations.set(invited.id, { ...invited, gameVotes: { "1": "YES" } });
    f.groups.membership.mockImplementation(async (_id, userId) => ({
      status: "ACCEPTED",
      ...(userId === "mod" ? { role: "MODERATOR" } : {}),
    }));
    f.users.findByIds.mockImplementation(async (ids) =>
      ids
        .filter((id) => id !== waiter)
        .map((id) => ({
          clerkId: id,
          name: "hidden@example.test",
          email: "hidden@example.test",
          username: "player",
          avatarUrl: "https://images.example.test/player.png",
        })),
    );
    const firstIdentity = {
      userId: guest,
      name: "player",
      username: "player",
      avatarUrl: "https://images.example.test/player.png",
      role: "acceptedParticipant",
    };
    const queuedIdentity = {
      userId: waiter,
      name: null,
      username: null,
      avatarUrl: null,
      role: "waitingParticipant",
    };
    const breakdown = {
      "1": { YES: [firstIdentity], IF_NEEDED: [queuedIdentity], NO: [] },
      "2": { YES: [], IF_NEEDED: [], NO: [firstIdentity] },
    };
    for (const userId of [owner, "mod", guest, waiter]) {
      const table = await f.service.tableDetail(userId, event.id, id);
      expect(table.gameVoteVoters).toEqual(breakdown);
      if (userId === waiter) expect(table.myPosition).toBe("WAITING");
    }
    for (const userId of ["onlooker", "pending-player", "another-table-player"]) {
      const table = await f.service.tableDetail(userId, event.id, id);
      expect(table.gameVoteVoters).toBeUndefined();
      expect(table.gameVoteCounts?.["1"]).toEqual({
        YES: 1,
        IF_NEEDED: 1,
        NO: 0,
        UNKNOWN: 1,
      });
    }
    expect(
      (await f.service.tables(owner, event.id, { limit: 20 })).items[0].gameVoteVoters,
    ).toBeUndefined();
    expect(
      (await f.service.seats("onlooker", event.id, id, { limit: 20 })).items.find(
        (row) => row.userId === guest,
      )?.gameVotes,
    ).toEqual({});
    const pendingSeats = await f.service.seats(owner, event.id, id, { limit: 20 }, true);
    expect(pendingSeats.items.map((row) => row.gameVotes)).toEqual([{}]);

    await f.service.vote(guest, event.id, {
      kind: "game",
      tableId: id,
      gameId: 1,
      vote: "IF_NEEDED",
    });
    const changed = (await f.service.tableDetail(waiter, event.id, id)).gameVoteVoters?.["1"];
    expect(changed).toEqual({
      YES: [],
      IF_NEEDED: expect.arrayContaining([firstIdentity, queuedIdentity]),
      NO: [],
    });
    expect(changed?.IF_NEEDED).toHaveLength(2);

    // An Event ballot sees a seat at any of its Tables. The game ballot stays Table-specific.
    await f.yes(event.id, guest);
    await f.yes(event.id, waiter);
    const optionsBefore = (await f.service.detail(owner, event.id)).voteVoters;
    for (const tally of [optionsBefore?.dates[id], optionsBefore?.locations[id]])
      expect(tally?.YES).toEqual(expect.arrayContaining([firstIdentity, queuedIdentity]));
    await f.service.register(waiter, event.id, other);
    const optionsAfter = (await f.service.detail(owner, event.id)).voteVoters;
    expect(optionsAfter?.dates[id].YES).toContainEqual({
      ...queuedIdentity,
      role: "acceptedParticipant",
    });
    expect(
      (await f.service.tableDetail(owner, event.id, id)).gameVoteVoters?.["1"].YES,
    ).toContainEqual(queuedIdentity);

    f.groups.managerIds.mockResolvedValue([owner, waiter]);
    expect(
      (await f.service.tableDetail(owner, event.id, id)).gameVoteVoters?.["1"].YES,
    ).toContainEqual({ ...queuedIdentity, role: "moderator" });
    f.groups.managerIds.mockResolvedValue([owner]);
    const table = f.tables.get(id);
    if (!table) throw new Error("Missing fixture table");
    f.tables.set(id, { ...table, demonstratorUserId: waiter });
    expect(
      (await f.service.tableDetail(owner, event.id, id)).gameVoteVoters?.["1"].YES,
    ).toContainEqual({ ...queuedIdentity, role: "demonstrator" });

    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MEMBER" });
    expect((await f.service.tableDetail("mod", event.id, id)).gameVoteVoters).toBeUndefined();
  });

  it("keeps private options independent and confirms the voted time in the chosen venue's zone", async () => {
    const f = setup("PRIVATE"),
      input = body();
    input.groupId = other;
    input.dates = [
      { id, day: "2027-06-03", startTime: "18:15" },
      { id: other, day: "2027-06-03", startTime: "22:30" },
    ];
    input.locations.push({
      ...location,
      id: other,
      name: "New York venue",
      latitude: 40.71,
      longitude: -74.01,
      timeZone: "America/New_York",
    });
    const event = await f.service.create(owner, input);
    expect(event.dates).toEqual(input.dates);
    expect(event.locations).toHaveLength(2);
    expect(event.participantCount).toBe(0);
    for (const user of [owner, guest]) {
      await f.service.register(user, event.id, id);
      await f.service.vote(user, event.id, { kind: "date", optionId: other, vote: "YES" });
      await f.service.vote(user, event.id, { kind: "location", optionId: other, vote: "YES" });
      // The single game is accepted by registration, not a synthetic ballot.
    }
    const ready = await f.service.detail(owner, event.id);
    expect(ready.agreement).toMatchObject({ agreed: true, dateId: other, locationId: other });
    expect(f.events.get(event.id)?.status).toBe("PLANNING");
    await f.confirm(event.id);
    expect(f.tables.get(id)?.confirmed?.startsAt).toBe("2027-06-04T02:30:00.000Z");
    expect(f.events.get(event.id)?.timeZone).toBe("America/New_York");
    expect(f.events.get(event.id)?.startTime).toBe("09:00");
  });
  it("requires fresh option identity for edited private clocks and retains unchanged date/location IDs", async () => {
    const f = setup("PRIVATE"),
      input = { ...body(), groupId: other };
    input.dates = [
      { id, day: "2027-01-03", startTime: "09:00" },
      { id: other, day: "2027-01-03", startTime: "20:00" },
    ];
    const event = await f.service.create(owner, input);
    const { groupId: _group, ...fields } = input;
    const edit = {
      ...fields,
      version: event.version,
      removedTableIds: [],
      tables: [],
      dates: [input.dates[0], { ...input.dates[1], startTime: "21:00" }],
    };
    await expect(f.service.update(owner, event.id, edit)).rejects.toMatchObject({
      code: "OPTION_ID_REUSED",
    });
    const fresh = "33333333-3333-4333-8333-333333333333";
    edit.dates[1].id = fresh;
    const updated = await f.service.update(owner, event.id, edit);
    expect(updated.dates).toEqual(edit.dates);
    expect(f.repo.retainChoiceVotes).toHaveBeenCalledWith(event.id, [id, fresh], [id]);
  });
  it("rejects duplicate effective clocks, repeated identities and oversized private proposals before writes", async () => {
    for (const patch of [
      {
        dates: [
          { id, day: "2027-01-03" },
          { id: other, day: "2027-01-03", startTime: "09:00" },
        ],
      },
      {
        dates: [
          { id, day: "2027-01-03" },
          { id, day: "2027-01-04" },
        ],
      },
      { locations: [location, location] },
      {
        dates: Array.from({ length: 21 }, (_, n) => ({
          id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, "0")}`,
          day: `2027-01-${String(n + 1).padStart(2, "0")}`,
        })),
      },
      {
        locations: Array.from({ length: 21 }, (_, n) => ({
          ...location,
          id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, "0")}`,
        })),
      },
    ]) {
      const f = setup("PRIVATE");
      await expect(
        f.service.create(owner, { ...body(), groupId: other, ...patch }),
      ).rejects.toMatchObject({ code: "INVALID_EVENT_OPTIONS" });
      expect(f.repo.create).not.toHaveBeenCalled();
    }
    const f = setup("PRIVATE");
    await expect(
      f.service.create(owner, {
        ...body(),
        groupId: other,
        dates: [{ id, day: "2027-03-28", startTime: "02:30" }],
        locations: [
          {
            ...location,
            id: other,
            latitude: 40.71,
            longitude: -74.01,
            timeZone: "America/New_York",
          },
          location,
        ],
      }),
    ).rejects.toMatchObject({ code: "INVALID_EVENT_TIME" });
    expect(f.repo.create).not.toHaveBeenCalled();
  });
  it("never lets per-option clocks bypass the registered public schedule lock", async () => {
    const f = setup("PUBLIC"),
      event = await f.create();
    await f.service.register(owner, event.id, id);
    const { groupId: _group, ...fields } = body();
    await expect(
      f.service.update(owner, event.id, {
        ...fields,
        endsAt: event.endsAt,
        bookingClosesAt: event.bookingClosesAt,
        dates: [{ id: other, day: event.dates[0].day, startTime: "10:00" }],
        version: f.events.get(event.id)!.version,
        removedTableIds: [],
        tables: [],
      }),
    ).rejects.toMatchObject({ code: "PUBLIC_SCHEDULE_HAS_REGISTRATIONS" });
  });
  it.each(["PUBLIC"] as const)(
    "refuses additional dates and locations before any write: %s",
    async (type) => {
      for (const dimension of ["dates", "locations"] as const) {
        const f = setup(type),
          input = body();
        if (type) input.groupId = other;
        if (dimension === "dates") input.dates.push({ id: other, day: "2027-01-04" });
        else input.locations.push({ ...location, id: other, address: "Another verified address" });
        await expect(f.service.create(owner, input)).rejects.toMatchObject({
          code: "EVENT_FIXED_SCHEDULE_REQUIRED",
        });
        expect(f.repo.create).not.toHaveBeenCalled();
        expect(f.events.size).toBe(0);
      }
    },
  );
  it("derives the persisted clock from coordinates rather than a caller timezone on create and edit", async () => {
    const f = setup();
    const event = await f.service.create(owner, { ...body(), timeZone: "Pacific/Honolulu" });
    expect(event.timeZone).toBe("Europe/Rome");
    expect(event.locations[0].timeZone).toBe("Europe/Rome");
    expect(f.events.get(event.id)?.timeZone).toBe("Europe/Rome");
    const { groupId: _group, ...fields } = body();
    const next = await f.service.update(owner, event.id, {
      ...fields,
      timeZone: "Pacific/Honolulu",
      tables: [],
      version: event.version,
      removedTableIds: [],
    });
    expect(next.timeZone).toBe("Europe/Rome");
    expect(next.dates[0].id).toBe(id);
  });
  it("creates explicit empty tables, leaves organizer unseated, and rejects non-member access", async () => {
    const f = setup(),
      event = await f.create();
    expect(event.status).toBe("PLANNING");
    expect(event.participantCount).toBe(0);
    expect(event.canVote).toBe(false);
    expect(event.myRegistrations).toEqual([]);
    expect(f.registrations.size).toBe(0);
    expect(event).not.toHaveProperty("nextPriority");
    expect(event).not.toHaveProperty("lastNotifiedSituation");
    await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({ status: 404 });
    await expect(f.confirm(event.id)).rejects.toMatchObject({ code: "EVENT_NO_AGREEMENT" });
  });
  it("pending reserves an actual seat but cannot vote/count, including against a consenting waiter", async () => {
    const f = setup(),
      event = await f.create();
    await f.service.register(owner, event.id, id);
    const invited = await f.service.register(owner, event.id, id, guest);
    const waiting = await f.accept(await f.service.register(owner, event.id, id, waiter));
    await expect(
      f.service.vote(guest, event.id, { kind: "date", optionId: id, vote: "YES" }),
    ).rejects.toMatchObject({ code: "ACCEPTED_REGISTRATION_REQUIRED" });
    await f.yes(event.id, owner);
    await f.yes(event.id, waiter);
    expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(false);
    expect(await f.service.tableDetail(owner, event.id, id)).toMatchObject({
      seatedCount: 1,
      pendingCount: 1,
      waitingCount: 1,
    });
    await f.service.registrationAction(guest, invited.id, {
      action: "decline",
      version: invited.version,
    });
    expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(true);
    expect(waiting.priorityAt).toBe(invited.priorityAt); // sequence, NOT acceptance time, breaks same-clock ties.
    expect(f.registrations.get(waiting.id)?.sequence).toBeGreaterThan(invited.sequence);
    await f.confirm(event.id);
    expect(f.tables.get(id)?.confirmed?.playerIds).toEqual([owner, waiter]);
    expect(f.registrations.get(invited.id)?.status).toBe("DECLINED");
  });
  it("never conflates voting with acceptance; duplicate response/stale versions cannot change consent", async () => {
    const f = setup(),
      event = await f.create(),
      invite = await f.service.register(owner, event.id, id, guest);
    await expect(
      f.service.registrationAction(owner, invite.id, {
        action: "accept",
        version: 1,
        participation: f.participation(event.id, id),
      }),
    ).rejects.toMatchObject({ code: "INVITATION_RECIPIENT_REQUIRED" });
    await expect(
      f.service.registrationAction(guest, invite.id, {
        action: "accept",
        version: 99,
        participation: f.participation(event.id, id),
      }),
    ).rejects.toMatchObject({ code: "REGISTRATION_CHANGED" });
    const accepted = await f.accept(invite);
    expect(accepted.priorityAt).toBe(invite.priorityAt);
    expect(accepted.sequence).toBe(invite.sequence);
    await expect(f.accept(invite)).rejects.toMatchObject({ code: "REGISTRATION_CHANGED" });
    await expect(
      f.service.vote(guest, event.id, { kind: "game", tableId: id, gameId: 1, vote: "YES" }),
    ).rejects.toMatchObject({ code: "FIXED_OPTION" });
    expect(f.registrations.get(invite.id)?.status).toBe("ACCEPTED");
  });
  it("preserves votes, waiters and excluded tables when returning to PLANNING", async () => {
    const f = setup("PRIVATE"),
      input = privateBody();
    input.tables.push({ ...input.tables[0], id: other, name: "Excluded table" });
    const event = await f.service.create(owner, input);
    await f.service.register(owner, event.id, id);
    await f.accept(await f.service.register(owner, event.id, id, guest));
    await f.yes(event.id, owner);
    await f.yes(event.id, guest);
    const before = clone([...f.registrations.values()]);
    await f.confirm(event.id);
    expect(f.tables.has(other)).toBe(true);
    expect(f.tables.get(other)?.confirmed).toBeUndefined();
    await f.service.transition(owner, event.id, {
      action: "replan",
      version: f.events.get(event.id)!.version,
    });
    expect([...f.registrations.values()]).toEqual(before);
    expect(f.votes.size).toBe(2);
    expect(f.tables.size).toBe(2);
    expect((await f.service.detail(guest, event.id)).canVote).toBe(true);
  });
  it("requires every included result; all-ND produces no rating call", async () => {
    const f = setup(),
      event = await f.create();
    await f.service.register(owner, event.id, id);
    await f.accept(await f.service.register(owner, event.id, id, guest));
    await f.yes(event.id, owner);
    await f.yes(event.id, guest);
    await f.confirm(event.id);
    const version = f.events.get(event.id)!.version;
    await expect(
      f.service.finalize(owner, event.id, { version, results: [] }),
    ).rejects.toMatchObject({ code: "EVERY_INCLUDED_TABLE_RESULT_REQUIRED" });
    const result = await f.service.finalize(owner, event.id, {
      version,
      results: [
        {
          tableId: id,
          lowerWins: false,
          entries: [
            { userId: owner, score: null },
            { userId: guest, score: null },
          ],
          tieBreaks: [],
        },
      ],
    });
    expect(result.status).toBe("TERMINATED");
    expect(f.ratings.applyTableResult).not.toHaveBeenCalled();
    expect(f.tables.get(id)?.results?.entries.every((row) => row.score === null)).toBe(true);
    await expect(
      f.service.finalize(owner, event.id, { version, results: [] }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CONFIRMED" });
    await expect(
      f.service.transition(owner, event.id, { version: version + 1, action: "replan" }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CONFIRMED" });
  });
  it("requires friends only for ungrouped invitations, and never allows anonymous self-enrollment", async () => {
    const f = setup(),
      event = await f.create();
    f.relationships.isFriend.mockResolvedValue(false);
    await expect(f.service.register(owner, event.id, id, guest)).rejects.toMatchObject({
      code: "CONFIRMED_FRIEND_REQUIRED",
    });
    await expect(f.service.register(guest, event.id, id)).rejects.toMatchObject({ status: 404 });
    const g = setup("PRIVATE"),
      grouped = await g.create();
    g.relationships.isFriend.mockResolvedValue(false);
    expect((await g.service.register(guest, grouped.id, id)).status).toBe("ACCEPTED");
  });
  it("blocks globally blocked invite acceptance and confirmation for non-group events", async () => {
    const f = setup(),
      event = await f.create(),
      invite = await f.service.register(owner, event.id, id, guest);
    f.relationships.isBlocked.mockResolvedValue(true);
    await expect(f.accept(invite)).rejects.toMatchObject({ code: "EVENT_NOT_FOUND" });
  });
});
describe("public scheduling, deadline and membership consequences", () => {
  it("keeps explicit consent after cutoff, blocks SELF/leaving and permits Planning invitations", async () => {
    const f = setup("PUBLIC"),
      event = await f.create();
    await f.service.register(owner, event.id, id);
    const invite = await f.service.register(owner, event.id, id, guest);
    expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(false);
    await f.accept(invite);
    expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(true);
    await expect(
      f.service.vote(guest, event.id, { kind: "date", optionId: id, vote: "NO" }),
    ).rejects.toMatchObject({ code: "FIXED_OPTION" });
    vi.setSystemTime(new Date("2027-01-02T08:00:00Z"));
    const late = await f.service.register(owner, event.id, id, waiter);
    expect(late.status).toBe("PENDING");
    expect((await f.service.tableDetail(waiter, event.id, id)).canRespond).toBe(true);
    await f.service.registrationAction(waiter, late.id, {
      action: "decline",
      version: late.version,
    });
    await f.accept(await f.service.register(owner, event.id, id, waiter));
    await expect(f.service.register(owner, event.id, id)).rejects.toMatchObject({
      code: "EVENT_BOOKING_CLOSED",
    });
    expect((await f.service.detail(owner, event.id)).canEdit).toBe(true);
    await expect(
      f.service.registrationAction(guest, invite.id, { action: "cancel", version: 2 }),
    ).rejects.toMatchObject({ code: "EVENT_BOOKING_CLOSED" });
    await expect(
      f.service.registrationAction(guest, invite.id, { action: "decline", version: 2 }),
    ).rejects.toMatchObject({ code: "INVITATION_RECIPIENT_REQUIRED" });
    expect(f.registrations.get(invite.id)?.status).toBe("ACCEPTED");
    expect(f.events.get(event.id)?.status).toBe("PLANNING");
    await f.confirm(event.id);
    expect(f.events.get(event.id)?.status).toBe("CONFIRMED");
  });
  it.each(["PRIVATE", "PUBLIC"] as const)(
    "preserves Confirmed snapshots and personal read access on %s Group ban, revoking it on replan",
    async (type) => {
      const f = setup(type),
        event = await f.create();
      await f.service.register(owner, event.id, id);
      await f.accept(await f.service.register(owner, event.id, id, guest));
      await f.yes(event.id, owner);
      await f.yes(event.id, guest);
      await f.confirm(event.id);
      const frozen = clone(f.events.get(event.id));
      const roster = clone(f.tables.get(id));
      const ban: GroupBan = {
        id,
        groupId: other,
        userId: guest,
        adminUserId: owner,
        until: null,
        memberAccessThrough: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      f.groups.membership.mockImplementation(async (_group, target) => ({
        status: target === guest ? "LEFT" : "ACCEPTED",
      }));
      f.groups.ban.mockImplementation(async (_group, target) => (target === guest ? ban : null));
      await f.service.membershipDeparted(other, guest, "BAN");
      expect(f.events.get(event.id)).toEqual(frozen);
      expect(f.tables.get(id)).toEqual(roster);
      expect(await f.service.detail(guest, event.id)).toMatchObject({
        personalAccessOnly: true,
        role: "participant",
        readOnly: true,
        groupId: null,
        groupName: null,
        canManage: false,
        canEdit: false,
        tableCount: 1,
      });
      expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({
        personalAccessOnly: true,
        groupId: null,
        myPosition: "FROZEN",
        canInvite: false,
      });
      await expect(f.service.participants(guest, event.id, { limit: 20 })).rejects.toMatchObject({
        code: "EVENT_PERSONAL_ACCESS_ONLY",
      });
      await expect(f.service.activityResource(guest, event.id, id, true)).rejects.toMatchObject({
        code: "EVENT_NOT_FOUND",
      });
      expect(await f.service.activityResource(guest, event.id, id)).toMatchObject({
        href: `/events/${event.id}/tables/${id}`,
      });
      expect(await f.service.activityResource(guest, event.id)).not.toHaveProperty("groupId");
      const outsideTable = { ...f.tables.get(id)!, id: other, order: 1, confirmed: undefined };
      f.tables.set(other, outsideTable);
      expect(await f.service.tables(guest, event.id, { limit: 2 })).toMatchObject({
        items: [{ id, personalAccessOnly: true, groupId: null }],
        nextCursor: null,
      });
      expect(await f.service.seats(guest, event.id, id, { limit: 1 })).toMatchObject({
        items: [{ userId: owner, position: "FROZEN", email: null, gameVotes: {} }],
        nextCursor: expect.any(String),
      });
      expect(f.repo.registrationsPage).toHaveBeenLastCalledWith(
        id,
        "ACCEPTED",
        { limit: 1 },
        roster?.confirmed?.playerIds,
      );
      expect(await f.service.tableLeaderboard(guest, event.id, id, { limit: 1 })).toMatchObject({
        scope: "GLOBAL",
        items: [{ userId: guest, globalRating: { userId: guest } }],
      });
      await expect(f.service.seats(guest, event.id, other, { limit: 2 })).rejects.toMatchObject({
        code: "TABLE_NOT_FOUND",
      });
      await expect(
        f.service.tableLeaderboard(guest, event.id, other, { limit: 2 }),
      ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
      await expect(f.service.activityResource(guest, event.id, other)).rejects.toMatchObject({
        code: "TABLE_NOT_FOUND",
      });
      f.tables.delete(other);
      f.relationships.isBlocked.mockImplementation(
        async (viewer, target) => viewer === guest && target === owner,
      );
      await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({
        code: "EVENT_NOT_FOUND",
      });
      f.relationships.isBlocked.mockResolvedValue(false);
      await expect(
        f.service.remove(guest, event.id, { version: frozen!.version }),
      ).rejects.toMatchObject({ code: "GROUP_BANNED" });
      ban.until = "2026-01-01T00:00:00Z";
      expect((await f.service.detail(guest, event.id)).personalAccessOnly).toBe(true);
      ban.until = null;
      ban.revokedAt = new Date().toISOString();
      expect((await f.service.detail(guest, event.id)).personalAccessOnly).toBe(true);
      delete ban.revokedAt;
      await f.service.transition(owner, event.id, { action: "replan", version: frozen!.version });
      expect(f.events.get(event.id)?.status).toBe("PLANNING");
      expect([...f.registrations.values()].find((row) => row.userId === guest)?.status).toBe(
        "CANCELLED",
      );
      await expect(f.service.detail(guest, event.id)).rejects.toMatchObject({
        code: "GROUP_BANNED",
      });
      f.groups.ban.mockResolvedValue(null);
      expect([...f.registrations.values()].find((row) => row.userId === guest)?.status).toBe(
        "CANCELLED",
      );
    },
  );
});
describe("singleton consent", () => {
  it.each([null, "PRIVATE"] as const)(
    "requires new votes only on replaced singleton choices in %s events with participants",
    async (type) => {
      const f = setup(type);
      const initial = await f.create();
      await f.service.join(owner, initial.id, id, f.participation(initial.id, id));
      await f.accept(await f.service.register(owner, initial.id, id, guest));
      const { groupId: _group, ...fields } = body();
      const before = f.events.get(initial.id)!;
      const planning = await f.service.update(owner, initial.id, {
        ...fields,
        version: before.version,
        dates: [{ id: other, day: before.dates[0].day, startTime: "10:00" }],
        locations: [{ ...location, id: other, address: "Via Roma 2, Roma, Italia" }],
        tables: [{ ...fields.tables[0], games: [{ gameId: 2 }] }],
        removedTableIds: [],
      });
      expect(planning).toMatchObject({ dateVoteRequired: true, locationVoteRequired: true });
      expect((await f.service.tableDetail(owner, initial.id, id)).gameVoteRequired).toBe(true);
      expect(planning.agreement?.agreed).toBe(false);
      expect(f.repo.retainChoiceVotes).toHaveBeenLastCalledWith(initial.id, [], []);
      expect(f.repo.retainGameVotes).toHaveBeenLastCalledWith(id, []);
      const poll = [
        { kind: "date", optionId: other },
        { kind: "location", optionId: other },
        { kind: "game", gameId: 2, tableId: id },
      ] as const;
      for (const [index, option] of poll.entries()) {
        await f.service.vote(owner, initial.id, { ...option, vote: "YES" });
        await f.service.vote(guest, initial.id, { ...option, vote: "NO" });
        const current = await f.service.detail(guest, initial.id);
        expect(current.myRegistrations[0]?.status).toBe("ACCEPTED");
        expect(current.agreement?.agreed).toBe(false);
        expect(
          (await f.service.tableDetail(owner, initial.id, id)).cardSummary?.blockers,
        ).toContain(["DATE_AGREEMENT", "LOCATION_AGREEMENT", "GAME_AGREEMENT"][index]);
        await f.service.vote(guest, initial.id, { ...option, vote: "IF_NEEDED" });
      }
      expect((await f.service.detail(owner, initial.id)).agreement?.agreed).toBe(true);
      expect((await f.service.detail(owner, initial.id)).voteVoters?.dates[other].YES).toHaveLength(
        1,
      );
      expect(
        (await f.service.tableDetail(owner, initial.id, id)).gameVoteVoters?.["2"].IF_NEEDED,
      ).toHaveLength(1);
    },
  );

  it("allows a public singleton game replacement with a valid duration while keeping the schedule fixed", async () => {
    const f = setup("PUBLIC");
    const event = await f.create();
    await f.service.join(owner, event.id, id, f.participation(event.id, id));
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((value) => ({
        id: value,
        name: `Game ${value}`,
        maxPlayMinutes: value === 2 ? 90 : 60,
      })),
    );
    const { groupId: _group, ...fields } = body();
    const previous = f.events.get(event.id)!;
    const changed = await f.service.update(owner, event.id, {
      ...fields,
      endsAt: previous.endsAt,
      bookingClosesAt: previous.bookingClosesAt,
      version: previous.version,
      tables: [{ ...fields.tables[0], games: [{ gameId: 2 }] }],
      removedTableIds: [],
    });
    expect(changed.dateVoteRequired).toBeUndefined();
    expect(changed.locationVoteRequired).toBeUndefined();
    expect(changed.agreement?.agreed).toBe(false);
    expect((await f.service.tableDetail(owner, event.id, id)).gameVoteRequired).toBe(true);
    const vote = { kind: "game", tableId: id, gameId: 2 } as const;
    await f.service.vote(owner, event.id, { ...vote, vote: "YES" });
    const no = await f.service.vote(guest, event.id, { ...vote, vote: "NO" });
    expect(no.myRegistrations[0]?.status).toBe("ACCEPTED");
    expect(no.agreement?.agreed).toBe(false);
    await f.service.vote(guest, event.id, { ...vote, vote: "YES" });
    expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(true);
    const join = f.participation(event.id, id);
    await expect(f.service.join(waiter, event.id, id, join)).rejects.toMatchObject({
      code: "INVALID_JOIN_GAME_VOTES",
    });
    const joined = await f.service.join(waiter, event.id, id, { ...join, gameVotes: { 2: "YES" } });
    expect(joined.gameVotes).toEqual({ 2: "YES" });
  });

  it.each(Array.from({ length: 8 }, (_, mask) => mask))(
    "requires ballots only for multiple options, for join and invitation acceptance: %s",
    async (mask) => {
      const f = setup("PRIVATE"),
        input = privateBody();
      if (!(mask & 1)) input.dates = input.dates.slice(0, 1);
      if (!(mask & 2)) input.locations = input.locations.slice(0, 1);
      if (mask & 4) input.tables[0].games.push({ gameId: 2 });
      const event = await f.service.create(owner, input);
      await f.service.join(owner, event.id, id, f.participation(event.id, id));
      const invitation = await f.service.register(owner, event.id, id, guest);
      expect(f.registrations.get(invitation.id)?.status).toBe("PENDING");
      expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(false);
      const choices = f.participation(event.id, id);
      const writes = f.repo.saveRegistration.mock.calls.length;
      for (const dimension of ["date", "location", "game"] as const) {
        const bit = dimension === "date" ? 1 : dimension === "location" ? 2 : 4;
        if (!(mask & bit)) continue;
        const invalid = clone(choices);
        if (dimension === "game") invalid.gameVotes = {};
        else invalid.availability![dimension === "date" ? "dateVotes" : "locationVotes"] = {};
        await expect(
          f.service.registrationAction(guest, invitation.id, {
            action: "accept",
            version: invitation.version,
            participation: invalid,
          }),
        ).rejects.toMatchObject({
          code: dimension === "game" ? "INVALID_JOIN_GAME_VOTES" : "INVALID_JOIN_AVAILABILITY",
        });
      }
      expect(f.repo.saveRegistration).toHaveBeenCalledTimes(writes);
      await f.service.registrationAction(guest, invitation.id, {
        action: "accept",
        version: invitation.version,
        participation: choices,
      });
      expect(f.registrations.get(invitation.id)?.gameVotes).toEqual(
        mask & 4 ? { "1": "YES", "2": "YES" } : {},
      );
      expect(f.votes.get(`${event.id}|${guest}`)).toMatchObject({
        dateVotes: mask & 1 ? { [id]: "YES", [other]: "YES" } : {},
        locationVotes: mask & 2 ? { [id]: "YES", [other]: "YES" } : {},
      });
      expect((await f.service.detail(owner, event.id)).agreement).toMatchObject({ agreed: true });
      f.notifications.acknowledgeItems.mockClear();
      for (const dimension of ["date", "location", "game"] as const) {
        const bit = dimension === "date" ? 1 : dimension === "location" ? 2 : 4;
        if (mask & bit) continue;
        await expect(
          f.service.vote(guest, event.id, {
            ...(dimension === "game"
              ? { kind: "game", tableId: id, gameId: 1 }
              : { kind: dimension, optionId: id }),
            vote: "YES",
          }),
        ).rejects.toMatchObject({ code: "FIXED_OPTION" });
      }
      expect(f.notifications.acknowledgeItems).not.toHaveBeenCalled();
      await f.confirm(event.id);
      expect(f.tables.get(id)?.confirmed?.playerIds).toEqual([owner, guest]);
    },
  );
  it.each([null, "PRIVATE", "PUBLIC"] as const)(
    "accepts empty singleton ballots but rejects stale consent before writes: %s",
    async (type) => {
      const f = setup(type),
        event = await f.create();
      const choices = f.participation(event.id, id);
      await expect(
        f.service.join(owner, event.id, id, { ...choices, version: event.version + 1 }),
      ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
      expect(f.repo.saveRegistration).not.toHaveBeenCalled();
      const accepted = await f.service.join(owner, event.id, id, choices);
      expect(accepted.gameVotes).toEqual({});
      expect(f.repo.saveVoter).toHaveBeenCalledTimes(type !== "PUBLIC" ? 1 : 0);
    },
  );
});

describe("accountless Table guests", () => {
  it.each([null, "PRIVATE"] as const)(
    "adds and freezes a guest after valid manager votes without account rights (%s)",
    async (type) => {
      const f = setup(type);
      const input = { ...body(), groupId: type ? other : null };
      input.tables[0].games.push({ gameId: 2 });
      const event = await f.service.create(owner, input);
      const added = await f.service.addGuest(
        owner,
        event.id,
        id,
        addTableGuestSchema.parse({
          name: "  Carla  ",
          email: "carla@example.test",
          requestId: other,
        }),
      );
      expect(added).toMatchObject({
        id: other,
        status: "ACCEPTED",
        kind: "GUEST",
        guestName: "Carla",
        gameVotes: {},
        seatIndex: 0,
      });
      expect(added.userId).toMatch(/^guest:[a-f\d-]{36}$/);
      expect(added).not.toHaveProperty("email");
      expect(f.repo.saveRegistration.mock.lastCall?.[1]).toBe("carla@example.test");
      const writes = f.repo.saveRegistration.mock.calls.length;
      expect(
        await f.service.addGuest(owner, event.id, id, { name: "Carla", requestId: other }),
      ).toEqual(added);
      expect(f.repo.saveRegistration.mock.calls).toHaveLength(writes);
      await expect(
        f.service.addGuest(owner, event.id, id, { name: "Different name", requestId: other }),
      ).rejects.toMatchObject({ code: "GUEST_REQUEST_CONFLICT" });

      expect(await f.service.guestVotes(owner, event.id, id, added.id)).toEqual({
        guestName: "Carla",
        gameVotes: {},
        dateVotes: {},
        locationVotes: {},
      });
      expect(
        (await f.service.seats(owner, event.id, id, { limit: 20 })).items.find(
          (row) => row.id === added.id,
        ),
      ).toMatchObject({ name: "Carla", guestName: "Carla", username: null, avatarUrl: null });
      await f.service.register(owner, event.id, id);
      await f.yes(event.id, owner);
      expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(false);
      await expect(f.confirm(event.id)).rejects.toMatchObject({ code: "EVENT_NO_AGREEMENT" });
      await expect(
        f.service.voteForGuest(owner, event.id, id, added.id, {
          kind: "game",
          tableId: other,
          gameId: 1,
          vote: "YES",
        }),
      ).rejects.toMatchObject({ code: "INVALID_VOTE_OPTION" });
      await expect(
        f.service.voteForGuest(owner, event.id, id, added.id, {
          kind: "game",
          tableId: id,
          gameId: 1,
          vote: "NO",
        }),
      ).rejects.toMatchObject({ code: "GAME_POSITIVE_AVAILABILITY_REQUIRED" });
      expect(
        await f.service.voteForGuest(owner, event.id, id, added.id, {
          kind: "game",
          tableId: id,
          gameId: 1,
          vote: "YES",
        }),
      ).toMatchObject({ guestName: "Carla", gameVotes: { "1": "YES" } });

      const detail = await f.service.tableDetail(owner, event.id, id);
      expect(detail.gameVoteVoters?.["1"].YES).toContainEqual({
        name: "Carla",
        guestName: "Carla",
        userId: added.userId,
        role: "guest",
        username: null,
        avatarUrl: null,
      });
      await f.confirm(event.id);
      const frozen = await f.service.tableDetail(owner, event.id, id);
      expect(frozen.confirmed?.guestPlayers).toEqual([
        { participantId: added.userId, name: "Carla" },
      ]);
      expect(
        frozen.resultProfiles?.find((profile) => profile.userId === added.userId),
      ).toMatchObject({
        name: "Carla",
        guestName: "Carla",
        email: null,
        username: null,
      });
      expect(
        (await f.service.tableLeaderboard(owner, event.id, id, { limit: 20 })).items.map(
          (row) => row.userId,
        ),
      ).toEqual([owner]);
      expect(f.groups.membership).not.toHaveBeenCalledWith(other, added.userId);
      expect(f.relationships.isBlocked).not.toHaveBeenCalledWith(owner, added.userId);
      expect(f.users.findByIds.mock.calls.flat(2)).not.toContain(added.userId);
      expect(JSON.stringify(f.notifications.notifyMany.mock.calls)).not.toContain(added.userId);
      await expect(f.service.guestVotes(owner, event.id, id, added.id)).rejects.toMatchObject({
        code: "EVENT_NOT_PLANNING",
      });
      const current = await f.service.detail(owner, event.id);
      const saved = await f.service.saveResult(owner, event.id, id, {
        version: current.version,
        lowerWins: false,
        entries: [
          { userId: owner, score: "2" },
          { userId: added.userId, score: "5" },
        ],
        tieBreaks: [],
      });
      const final = await f.service.finalize(owner, event.id, { version: saved.event.version });
      expect(final.cardSummary?.tables[0].winners).toEqual([
        { userId: added.userId, username: null, guestName: "Carla" },
      ]);
      const finished = await f.service.tableDetail(owner, event.id, id);
      expect(finished.winners).toEqual([
        { userId: added.userId, name: "Carla", guestName: "Carla", avatarUrl: null },
      ]);
      expect(finished.results?.entries).toEqual([
        { userId: added.userId, score: "5", rank: 1 },
        { userId: owner, score: "2", rank: 2 },
      ]);
    },
  );

  it("saves a guest's changed categories together and validates every option before writing", async () => {
    const f = setup("PRIVATE");
    const input = privateBody();
    input.tables[0].games.push({ gameId: 2 });
    const event = await f.service.create(owner, input);
    const row = await f.service.addGuest(owner, event.id, id, { name: "Carla", requestId: other });
    const game = { kind: "game", tableId: id, gameId: 1, vote: "YES" } as const;
    const date = { kind: "date", optionId: id, vote: "YES" } as const;
    const first = await f.service.voteForGuest(owner, event.id, id, row.id, {
      votes: [date, game],
    });
    expect(first).toMatchObject({ gameVotes: { "1": "YES" }, dateVotes: { [id]: "YES" } });
    const epoch = (await f.service.detail(owner, event.id)).version;
    const replacement = [
      { ...game, vote: "NO" },
      { ...game, gameId: 2, vote: "IF_NEEDED" },
      { ...date, vote: "NO" },
      { ...date, optionId: other },
      { kind: "location", optionId: id, vote: "YES" },
    ] as const;
    await expect(
      f.service.voteForGuest(owner, event.id, id, row.id, {
        votes: [...replacement, { ...date, optionId: randomUUID() }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_VOTE_OPTION" });
    expect(await f.service.guestVotes(owner, event.id, id, row.id)).toEqual(first);
    expect((await f.service.detail(owner, event.id)).version).toBe(epoch);
    expect(
      await f.service.voteForGuest(owner, event.id, id, row.id, { votes: [...replacement] }),
    ).toEqual({
      guestName: "Carla",
      gameVotes: { "1": "NO", "2": "IF_NEEDED" },
      dateVotes: { [id]: "NO", [other]: "YES" },
      locationVotes: { [id]: "YES" },
    });
    expect((await f.service.detail(owner, event.id)).version).toBe(epoch + 1);
  });

  it("scopes guest creation/read/vote to managers and never accepts a normal registration as a guest", async () => {
    const pub = setup("PUBLIC"),
      publicEvent = await pub.create();
    await expect(
      pub.service.addGuest(owner, publicEvent.id, id, { name: "Carla", requestId: other }),
    ).rejects.toMatchObject({ code: "GUESTS_REQUIRE_PRIVATE_GROUP" });

    const f = setup("PRIVATE"),
      event = await f.service.create(owner, privateBody());
    const accepted = await f.service.register(guest, event.id, id);
    for (const run of [
      () => f.service.addGuest(guest, event.id, id, { name: "Carla", requestId: other }),
      () => f.service.guestVotes(guest, event.id, id, other),
      () =>
        f.service.voteForGuest(guest, event.id, id, other, {
          kind: "date",
          optionId: id,
          vote: "YES",
        }),
    ])
      await expect(run()).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    await expect(f.service.guestVotes(owner, event.id, id, accepted.id)).rejects.toMatchObject({
      code: "GUEST_REGISTRATION_NOT_FOUND",
    });

    const guestRow = await f.service.addGuest(owner, event.id, id, {
      name: "Carla",
      requestId: other,
    });
    await f.service.voteForGuest(owner, event.id, id, guestRow.id, {
      kind: "date",
      optionId: id,
      vote: "YES",
    });
    const votes = await f.service.voteForGuest(owner, event.id, id, guestRow.id, {
      kind: "location",
      optionId: other,
      vote: "IF_NEEDED",
    });
    expect(votes).toEqual({
      guestName: "Carla",
      gameVotes: {},
      dateVotes: { [id]: "YES" },
      locationVotes: { [other]: "IF_NEEDED" },
    });
    await f.service.registrationAction(owner, guestRow.id, {
      action: "remove",
      version: guestRow.version,
    });
    await expect(f.service.guestVotes(owner, event.id, id, guestRow.id)).rejects.toMatchObject({
      code: "GUEST_REGISTRATION_NOT_FOUND",
    });
    expect(
      (await f.service.addGuest(owner, event.id, id, { name: "Carla", requestId: other })).status,
    ).toBe("CANCELLED");
    expect(JSON.stringify(f.notifications.notifyMany.mock.calls)).not.toContain(guestRow.userId);
  });
});

describe("current Group management authority", () => {
  it("permits a current moderator to create grouped Events without implicit registrations", async () => {
    const f = setup("PRIVATE");
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MODERATOR" });
    const event = await f.service.create(guest, { ...body(), groupId: other });
    expect(event).toMatchObject({
      adminUserId: guest,
      canManage: true,
      canEdit: true,
      role: "admin",
      managementRole: "moderator",
      participantCount: 0,
    });
    expect(f.registrations.size).toBe(0);
    expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({
      canManage: true,
      managementRole: "moderator",
    });
    expect(await f.service.tableDetail(owner, event.id, id)).toMatchObject({
      canManage: true,
      managementRole: "admin",
    });
    expect(await f.service.detail(owner, event.id)).toMatchObject({
      canManage: true,
      canEdit: true,
      role: "admin",
      managementRole: "admin",
    });
  });
  it("allows delegated provisional results/finalization but preserves frozen rosters and immutable outcomes", async () => {
    const f = await resultFixture();
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MODERATOR" });
    expect(await f.service.detail(guest, f.event.id)).toMatchObject({
      canManage: true,
      canFinalize: true,
    });
    const saved = await f.service.saveResult(guest, f.event.id, id, {
      version: 10,
      lowerWins: false,
      entries: [
        { userId: owner, score: "5" },
        { userId: guest, score: "3" },
      ],
      tieBreaks: [],
    });
    expect(saved.table).toMatchObject({ canManage: true, resultDraft: { lowerWins: false } });
    const done = await f.service.finalize(guest, f.event.id, { version: saved.event.version });
    expect(done.status).toBe("TERMINATED");
    expect(f.ratings.applyTableResult).toHaveBeenCalledOnce();
    await expect(
      f.service.saveResult(guest, f.event.id, id, {
        version: done.version,
        lowerWins: false,
        entries: [
          { userId: owner, score: "5" },
          { userId: guest, score: "3" },
        ],
        tieBreaks: [],
      }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CONFIRMED" });
  });
  it("revokes even the historical Event author's powers after demotion and denies pending roster reads", async () => {
    const f = setup("PRIVATE");
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MODERATOR" });
    const event = await f.service.create(guest, { ...body(), groupId: other });
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MEMBER" });
    expect(await f.service.detail(guest, event.id)).toMatchObject({
      canManage: false,
      canEdit: false,
      canInvite: false,
      canConfirm: false,
      role: "member",
      managementRole: null,
    });
    expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({
      canManage: false,
      managementRole: null,
      canInvite: false,
    });
    await expect(
      f.service.remove(guest, event.id, { version: event.version }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    await expect(f.service.seats(guest, event.id, id, { limit: 20 }, true)).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    await f.service.remove(owner, event.id, { version: event.version });
    expect(f.events.size).toBe(0);
  });
});

describe("standalone flexible Event proposals", () => {
  async function prepared() {
    const f = setup();
    const input = {
      ...privateBody(),
      groupId: null,
      allowParticipantDates: true,
      allowParticipantLocations: true,
      tables: [{ ...body().tables[0], allowParticipantGames: true }],
    };
    const e = await f.service.create(owner, input);
    const enroll = async (userId: string) =>
      f.accept(await f.service.register(owner, e.id, id, userId));
    const version = () => f.events.get(e.id)!.version;
    const submit = (
      payload: import("@board-game-organizer/schemas").EventProposalPayload,
      userId = guest,
    ) =>
      f.service.submitProposal(userId, e.id, {
        eventVersion: version(),
        clientRequestId: randomUUID(),
        payload,
      });
    return { ...f, e, enroll, version, submit };
  }
  it("retains multiple options/consent, author-only source pages, sole-admin review and nullable receipts for every proposal kind", async () => {
    const f = await prepared();
    expect(f.e).toMatchObject({
      groupId: null,
      groupType: null,
      visibility: "PRIVATE",
      managementRole: "admin",
    });
    expect(f.e.dates).toHaveLength(2);
    const registration = await f.service.register(owner, f.e.id, id, guest);
    await expect(
      f.service.registrationAction(guest, registration.id, {
        action: "accept",
        version: registration.version,
        participation: { version: f.version(), gameVotes: {} },
      }),
    ).rejects.toMatchObject({ code: "EVENT_AVAILABILITY_REQUIRED" });
    await f.accept(registration);
    expect(await f.service.detail(guest, f.e.id)).toMatchObject({
      canProposeDates: true,
      canProposeLocations: true,
      canManage: false,
    });
    expect(await f.service.tableDetail(guest, f.e.id, id)).toMatchObject({ canProposeGames: true });
    expect(await f.service.proposalPickerExclusions(guest, f.e.id, id)).toEqual([1]);
    const date = await f.submit({ kind: "date", day: "2027-01-05", startTime: "16:00" });
    const venue = await f.submit({
      kind: "location",
      location: { ...location, id: randomUUID(), address: "Via Roma 2", latitude: 41.91 },
    });
    const game = await f.submit({ kind: "game", tableId: id, gameId: 2 });
    for (const row of [date, venue, game]) {
      expect(row.groupId).toBeNull();
      expect((await f.service.proposalDetail(guest, f.e.id, row.id)).proposal.id).toBe(row.id);
      const page = await f.service.proposals(owner, f.e.id, {
        mode: "review",
        kind: row.payload.kind,
        limit: 1,
        ...(row.payload.kind === "game" ? { tableId: id } : {}),
      });
      expect(page.groupId).toBeNull();
      expect(page.items.map((p) => p.id)).toEqual([row.id]);
      expect(page.items[0].attentionItemId).toEqual(expect.any(String));
    }
    await f.submit({ kind: "date", day: "2027-01-06", startTime: "17:00" });
    const first = await f.service.proposals(guest, f.e.id, {
      mode: "mine",
      kind: "date",
      limit: 1,
    });
    expect(first.nextCursor).toBeTruthy();
    const second = await f.service.proposals(guest, f.e.id, {
      mode: "mine",
      kind: "date",
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
    await expect(
      f.service.proposals(guest, f.e.id, { mode: "review", kind: "date", limit: 1 }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    for (const row of [date, venue, game]) {
      const receipt = await f.service.reviewProposal(owner, f.e.id, row.id, {
        action: "accept",
        eventVersion: f.version(),
        version: 1,
      });
      expect(receipt.proposal).toMatchObject({ groupId: null, status: "ACCEPTED" });
    }
    expect(f.events.get(f.e.id)!.dates).toHaveLength(3);
    expect(f.events.get(f.e.id)!.locations).toHaveLength(3);
    expect(f.tables.get(id)!.games.map((g) => g.gameId)).toEqual([1, 2]);
    expect(f.groups.lock).not.toHaveBeenCalled();
    expect(f.groups.managerIds).not.toHaveBeenCalled();
    const notices = f.notifications.notifyMany.mock.calls.flatMap(([rows]) => rows);
    const proposalNotices = notices.filter((n) => n.kind.includes("_proposal_"));
    expect(proposalNotices.map((n) => [n.kind, n.recipientUserId])).toEqual([
      ["event_date_proposal_created", owner],
      ["event_location_proposal_created", owner],
      ["table_game_proposal_created", owner],
      ["event_date_proposal_created", owner],
      ["event_date_proposal_accepted", guest],
      ["event_location_proposal_accepted", guest],
      ["table_game_proposal_accepted", guest],
    ]);
    expect(proposalNotices[6]).toMatchObject({
      resourceHref: `/events/${f.e.id}/tables/${id}`,
      tableNumber: 1,
      proposal: { label: game.label },
      attentionItems: [{ id: notificationItemId(id, "game", 2) }],
    });
    expect(notices).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "table_game_added", recipientUserId: guest }),
      ]),
    );
    for (const [created, accepted] of [
      ["event_date_proposal_created", "event_date_proposal_accepted"],
      ["event_location_proposal_created", "event_location_proposal_accepted"],
      ["table_game_proposal_created", "table_game_proposal_accepted"],
    ]) {
      expect(proposalNotices.find((row) => row.kind === created)).toMatchObject({
        attentionItems: [{ id: expect.stringContaining('"proposal"') }],
      });
      expect(proposalNotices.find((row) => row.kind === accepted)).not.toMatchObject({
        attentionItems: [{ id: expect.stringContaining('"proposal"') }],
      });
    }
    expect(JSON.stringify(notices)).not.toContain('"groupId"');
    await expect(f.service.register(guest, f.e.id, id, waiter)).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    f.relationships.isFriend.mockResolvedValue(false);
    await expect(f.service.register(owner, f.e.id, id, waiter)).rejects.toMatchObject({
      code: "CONFIRMED_FRIEND_REQUIRED",
    });
    await f.service.remove(f.e.adminUserId, f.e.id, { version: f.version() });
    expect(f.events.has(f.e.id)).toBe(false);
  });
  it("sends a category-specific rejection only to each proposer and leaves the ballot unchanged", async () => {
    const f = await prepared();
    await f.enroll(guest);
    const proposals = [
      await f.submit({ kind: "date", day: "2027-01-05", startTime: "16:00" }),
      await f.submit({
        kind: "location",
        location: { ...location, id: randomUUID(), address: "Via Roma 2", latitude: 41.91 },
      }),
      await f.submit({ kind: "game", tableId: id, gameId: 2 }),
    ];
    const version = f.version();
    for (const row of proposals)
      expect(
        (
          await f.service.reviewProposal(owner, f.e.id, row.id, {
            action: "reject",
            eventVersion: version,
            version: 1,
          })
        ).proposal.status,
      ).toBe("REJECTED");
    const rejected = f.notifications.notifyMany.mock.calls
      .flatMap(([rows]) => rows)
      .filter((row) => row.kind.endsWith("_proposal_rejected"));
    expect(rejected.map((row) => [row.kind, row.recipientUserId])).toEqual([
      ["event_date_proposal_rejected", guest],
      ["event_location_proposal_rejected", guest],
      ["table_game_proposal_rejected", guest],
    ]);
    expect(rejected.every((row) => !("attentionItems" in row))).toBe(true);
    expect(f.version()).toBe(version);
    expect(f.tables.get(id)?.games.map((game) => game.gameId)).toEqual([1]);
  });
  it("never grants proposals to pending/queue/admin-only users and freshly rechecks blocks and seats on approval", async () => {
    const f = await prepared();
    await f.enroll(guest);
    await f.enroll(waiter);
    await f.enroll("queued");
    await f.service.register(owner, f.e.id, id, "pending");
    const payload = { kind: "date" as const, day: "2027-01-05", startTime: "16:00" };
    for (const user of ["queued", "pending"]) {
      expect((await f.service.detail(user, f.e.id)).canProposeDates).toBe(false);
      expect((await f.service.tableDetail(user, f.e.id, id)).canProposeGames).toBe(false);
      await expect(f.submit(payload, user)).rejects.toMatchObject({
        code: "PROPOSAL_SEAT_REQUIRED",
      });
    }
    await expect(f.submit(payload, owner)).rejects.toMatchObject({
      code: "PROPOSAL_MANAGER_CANNOT_SUBMIT",
    });
    const row = await f.submit(payload);
    f.relationships.isBlocked.mockResolvedValue(true);
    await expect(f.submit({ ...payload, day: "2027-01-06" })).rejects.toMatchObject({
      code: "EVENT_NOT_FOUND",
    });
    for (const read of [
      () => f.service.detail(guest, f.e.id),
      () => f.service.tableDetail(guest, f.e.id, id),
      () => f.service.proposalDetail(guest, f.e.id, row.id),
      () => f.service.proposals(guest, f.e.id, { mode: "mine", kind: "date", limit: 5 }),
      () => f.service.proposalPickerExclusions(guest, f.e.id, id),
    ])
      await expect(read()).rejects.toMatchObject({ code: "EVENT_NOT_FOUND" });
    expect((await f.service.detail(owner, f.e.id)).canEdit).toBe(true);
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        action: "accept",
        eventVersion: f.version(),
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_PARTICIPANT" });
    f.relationships.isBlocked.mockResolvedValue(false);
    for (const [key, registration] of f.registrations)
      if (registration.userId === guest) f.registrations.delete(key);
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        action: "accept",
        eventVersion: f.version(),
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_SEAT_REQUIRED" });
    expect(f.proposals.get(row.id)?.status).toBe("PENDING");
    expect(
      (
        await f.service.reviewProposal(owner, f.e.id, row.id, {
          action: "reject",
          eventVersion: f.version(),
          version: 1,
        })
      ).proposal.status,
    ).toBe("REJECTED");
  });
});

describe("private participant proposals", () => {
  const date = (day = "2027-01-05") => ({ kind: "date" as const, day, startTime: "16:00" });
  async function prepared() {
    const f = setup("PRIVATE"),
      e = await f.create();
    await f.service.update(owner, e.id, {
      name: e.name,
      timeZone: e.timeZone,
      startTime: e.startTime,
      dates: e.dates,
      locations: e.locations,
      version: e.version,
      allowParticipantDates: true,
      allowParticipantLocations: true,
      tables: [{ ...body().tables[0], allowParticipantGames: true }],
      removedTableIds: [],
    });
    return {
      ...f,
      e,
      version: () => f.events.get(e.id)!.version,
      submit: (
        userId: string,
        payload: import("@board-game-organizer/schemas").EventProposalPayload,
        clientRequestId = randomUUID(),
      ) =>
        f.service.submitProposal(userId, e.id, {
          eventVersion: f.events.get(e.id)!.version,
          clientRequestId,
          payload,
        }),
    };
  }
  it("returns the same catalog metadata when proposing a game and viewing the canonical table", async () => {
    const f = await prepared();
    const suggestedPlayers = {
      totalVotes: 5,
      fetchedAt: "2026-12-01T00:00:00.000Z",
      rows: [
        { players: 2, orMore: false, best: 5, recommended: 0, notRecommended: 0, sampleCount: 5 },
      ],
    };
    const details = { categories: ["Strategy"], averageWeight: 2.8, suggestedPlayers };
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((id) => ({ id, name: `Game ${id}`, maxPlayMinutes: 60, ...details })),
    );
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const submitted = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
    expect(submitted).toMatchObject({ game: { id: 2, ...details } });
    expect(await f.service.tableDetail(owner, f.e.id, id)).toMatchObject({
      gamesDetail: [{ id: 1, ...details }],
    });
  });

  it("keeps a pending date proposal reviewable if later edits fill the option list", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const pending = await f.submit(guest, date("2027-02-01"));
    const event = f.events.get(f.e.id)!;
    const full = {
      ...event,
      dates: Array.from({ length: MAX_EVENT_OPTIONS }, (_, index) => ({
        id: index === 0 ? event.dates[0].id : randomUUID(),
        day: `2027-01-${String(index + 3).padStart(2, "0")}`,
      })),
    };
    await f.service.update(owner, event.id, {
      version: event.version,
      name: event.name,
      dates: full.dates,
      locations: event.locations,
      timeZone: event.timeZone,
      startTime: event.startTime,
      tables: [],
      removedTableIds: [],
    });
    f.repo.saveProposal.mockClear();
    const before = clone(f.events.get(event.id));
    await expect(f.submit(guest, date("2027-02-02"))).rejects.toMatchObject({
      status: 409,
      code: "PROPOSAL_OPTION_LIMIT",
    });
    await expect(
      f.service.reviewProposal(owner, f.e.id, pending.id, {
        action: "accept",
        version: pending.version,
        eventVersion: f.version(),
      }),
    ).rejects.toMatchObject({ status: 409, code: "PROPOSAL_OPTION_LIMIT" });
    expect(f.repo.saveProposal).not.toHaveBeenCalled();
    expect(f.proposals.get(pending.id)?.status).toBe("PENDING");
    expect(f.events.get(event.id)).toEqual(before);
  });

  it.each(["accept", "reject"] as const)(
    "groups duplicate game suggestions and atomically %s every pending author with private batch readback",
    async (action) => {
      const f = await prepared();
      await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
      await f.service.join(waiter, f.e.id, id, f.participation(f.e.id, id));
      const first = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
      const stale = (
        await f.service.proposals(owner, f.e.id, {
          kind: "game",
          tableId: id,
          mode: "review",
          limit: 1,
        })
      ).items[0];
      const second = await f.submit(waiter, { kind: "game", tableId: id, gameId: 2 });
      await expect(
        f.service.reviewProposal(owner, f.e.id, first.id, {
          action,
          version: 1,
          eventVersion: f.version(),
          groupRevision: stale.groupRevision,
        }),
      ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
      await expect(
        f.service.reviewProposal(owner, f.e.id, first.id, {
          action,
          version: 1,
          eventVersion: f.version(),
        }),
      ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
      const page = await f.service.proposals(owner, f.e.id, {
        kind: "game",
        tableId: id,
        mode: "review",
        limit: 1,
      });
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
      expect(page.items[0].gameSuggestions?.map((p) => p.userId).sort()).toEqual(
        [waiter, guest].sort(),
      );
      const input = {
        action,
        version: 1,
        eventVersion: f.version(),
        groupRevision: page.items[0].groupRevision,
      };
      const receipt = await f.service.reviewProposal(owner, f.e.id, first.id, input);
      expect(receipt.proposals).toHaveLength(2);
      for (const row of [first, second])
        expect(f.proposals.get(row.id)).toMatchObject({
          status: action === "accept" ? "ACCEPTED" : "REJECTED",
          version: 2,
          reviewBatchId: receipt.proposal.reviewBatchId,
        });
      expect(f.tables.get(id)?.games.filter((g) => g.gameId === 2)).toHaveLength(
        action === "accept" ? 1 : 0,
      );
      expect((await f.service.reviewProposal(owner, f.e.id, first.id, input)).proposals).toEqual(
        receipt.proposals,
      );
      expect((await f.service.proposalDetail(guest, f.e.id, first.id)).proposals).toBeUndefined();
      expect((await f.service.proposalDetail(owner, f.e.id, first.id)).proposals).toHaveLength(2);
      expect(await f.service.proposalPickerExclusions(guest, f.e.id, id)).toContain(2);
      if (action === "reject")
        await expect(
          f.submit(guest, { kind: "game", tableId: id, gameId: 2 }),
        ).rejects.toMatchObject({ code: "PROPOSAL_ALREADY_PENDING" });
    },
  );
  it.each([
    ["date", "accept"],
    ["date", "reject"],
    ["location", "accept"],
    ["location", "reject"],
  ] as const)(
    "groups identical %s proposals before paging and atomically applies %s to the captured pending set",
    async (kind, action) => {
      const f = await prepared();
      await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
      await f.service.join(waiter, f.e.id, id, f.participation(f.e.id, id));
      const payload =
        kind === "date"
          ? date()
          : {
              kind: "location" as const,
              location: {
                ...location,
                id: randomUUID(),
                name: "New venue",
                address: "Via Nuova 2, Roma, Italia",
                latitude: 41.91,
              },
            };
      const first = await f.submit(guest, payload);
      const stale = (await f.service.proposals(owner, f.e.id, { kind, mode: "review", limit: 1 }))
        .items[0];
      const second = await f.submit(waiter, payload);
      await expect(
        f.service.reviewProposal(owner, f.e.id, first.id, {
          action,
          eventVersion: f.version(),
          version: first.version,
          groupRevision: stale.groupRevision,
        }),
      ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
      await expect(
        f.service.reviewProposal(owner, f.e.id, first.id, {
          action,
          eventVersion: f.version(),
          version: first.version,
        }),
      ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
      const page = await f.service.proposals(owner, f.e.id, { kind, mode: "review", limit: 1 });
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
      expect(page.items[0].suggestions?.map((row) => row.userId).sort()).toEqual(
        [guest, waiter].sort(),
      );
      const before =
        kind === "date"
          ? f.events.get(f.e.id)!.dates.length
          : f.events.get(f.e.id)!.locations.length;
      const input = {
        action,
        eventVersion: f.version(),
        version: first.version,
        groupRevision: page.items[0].groupRevision,
      };
      const result = await f.service.reviewProposal(owner, f.e.id, first.id, input);
      expect(result.proposals).toHaveLength(2);
      for (const row of [first, second])
        expect(f.proposals.get(row.id)).toMatchObject({
          status: action === "accept" ? "ACCEPTED" : "REJECTED",
          version: 2,
          reviewBatchId: result.proposal.reviewBatchId,
        });
      expect(
        kind === "date"
          ? f.events.get(f.e.id)!.dates.length
          : f.events.get(f.e.id)!.locations.length,
      ).toBe(before + Number(action === "accept"));
      expect((await f.service.reviewProposal(owner, f.e.id, first.id, input)).proposals).toEqual(
        result.proposals,
      );
      expect((await f.service.proposalDetail(guest, f.e.id, first.id)).proposals).toBeUndefined();
      expect([...f.registrations.values()].every((row) => row.status === "ACCEPTED")).toBe(true);
    },
  );
  it("does not accept a grouped date when any proposer lost their seat; rejection remains explicit", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    await f.service.join(waiter, f.e.id, id, f.participation(f.e.id, id));
    const first = await f.submit(guest, date());
    await f.submit(waiter, date());
    const row = (
      await f.service.proposals(owner, f.e.id, { kind: "date", mode: "review", limit: 1 })
    ).items[0];
    for (const [key, registration] of f.registrations)
      if (registration.userId === guest) f.registrations.delete(key);
    const input = {
      eventVersion: f.version(),
      version: first.version,
      groupRevision: row.groupRevision,
    };
    await expect(
      f.service.reviewProposal(owner, f.e.id, first.id, { ...input, action: "accept" }),
    ).rejects.toMatchObject({ code: "PROPOSAL_SEAT_REQUIRED" });
    expect([...f.proposals.values()].every((value) => value.status === "PENDING")).toBe(true);
    expect(
      (await f.service.reviewProposal(owner, f.e.id, first.id, { ...input, action: "reject" }))
        .proposals,
    ).toHaveLength(2);
  });
  it("does not accept a grouped game if any captured proposer no longer has an actual seat", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    await f.service.join(waiter, f.e.id, id, f.participation(f.e.id, id));
    const one = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
    await f.submit(waiter, { kind: "game", tableId: id, gameId: 2 });
    const row = (
      await f.service.proposals(owner, f.e.id, {
        mode: "review",
        kind: "game",
        tableId: id,
        limit: 5,
      })
    ).items[0];
    for (const [key, registration] of f.registrations)
      if (registration.userId === guest) f.registrations.delete(key);
    await expect(
      f.service.reviewProposal(owner, f.e.id, one.id, {
        action: "accept",
        version: 1,
        eventVersion: f.version(),
        groupRevision: row.groupRevision,
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_SEAT_REQUIRED" });
    expect([...f.proposals.values()].every((p) => p.status === "PENDING")).toBe(true);
    expect(f.tables.get(id)?.games.some((g) => g.gameId === 2)).toBe(false);
  });
  it("defaults flags off and gives no proposal authority to management, pending reservations or accepted queues", async () => {
    const defaults = setup("PRIVATE"),
      e = await defaults.create();
    expect(e).toMatchObject({
      allowParticipantDates: false,
      allowParticipantLocations: false,
      canProposeDates: false,
    });
    await expect(
      defaults.service.submitProposal(guest, e.id, {
        eventVersion: e.version,
        clientRequestId: randomUUID(),
        payload: date(),
      }),
    ).rejects.toMatchObject({ code: "PROPOSALS_DISABLED" });
    const f = await prepared();
    await expect(f.submit(owner, date())).rejects.toMatchObject({
      code: "PROPOSAL_MANAGER_CANNOT_SUBMIT",
    });
    const invitation = await f.service.register(owner, f.e.id, id, waiter);
    await expect(f.submit(waiter, date())).rejects.toMatchObject({
      code: "PROPOSAL_SEAT_REQUIRED",
    });
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    await f.service.join(owner, f.e.id, id, f.participation(f.e.id, id));
    await expect(f.submit(owner, date())).rejects.toMatchObject({
      code: "PROPOSAL_MANAGER_CANNOT_SUBMIT",
    });
    expect((await f.service.detail(guest, f.e.id)).canProposeDates).toBe(true);
    expect((await f.service.detail(owner, f.e.id)).canProposeDates).toBe(false);
    expect((await f.service.tableDetail(guest, f.e.id, id)).canProposeGames).toBe(true);
    expect((await f.service.tableDetail(waiter, f.e.id, id)).canProposeGames).toBe(false);
    expect(f.registrations.get(invitation.id)?.status).toBe("PENDING");
  });
  it("allows multiple own pending proposals, deduplicates only own pending payloads and hides private hashes/other authors", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    await f.service.join(waiter, f.e.id, id, f.participation(f.e.id, id));
    const first = await f.submit(guest, date());
    await f.submit(guest, date("2027-01-06"));
    await expect(f.submit(guest, date())).rejects.toMatchObject({
      code: "PROPOSAL_ALREADY_PENDING",
    });
    await f.submit(waiter, date()); // Hidden other-author duplicate does not leak existence.
    expect(f.proposals.size).toBe(3);
    const own = await f.service.proposals(guest, f.e.id, { mode: "mine", kind: "date", limit: 1 });
    expect(own.items).toHaveLength(1);
    expect(own.items[0].userId).toBe(guest);
    expect(own.nextCursor).toBeTruthy();
    const later = await f.service.proposals(guest, f.e.id, {
      mode: "mine",
      kind: "date",
      limit: 1,
      cursor: own.nextCursor!,
    });
    expect(later.items).toHaveLength(1);
    expect(later.nextCursor).toBeNull();
    expect(later.items[0].id).not.toBe(own.items[0].id);
    const reviewed = await f.service.proposals(owner, f.e.id, {
      mode: "review",
      kind: "date",
      limit: 20,
    });
    expect(reviewed.items).toHaveLength(2);
    expect(
      reviewed.items.find((row) => row.payload.kind === "date" && row.payload.day === "2027-01-05")
        ?.suggestions,
    ).toHaveLength(2);
    expect(JSON.stringify(reviewed)).not.toMatch(/requestHash|payloadKey|email|gameVotes/);
    await expect(
      f.service.proposals(guest, f.e.id, { mode: "review", kind: "date", limit: 20 }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    expect(
      (
        await f.service.proposals(guest, f.e.id, {
          mode: "mine",
          kind: "date",
          limit: 20,
          clientRequestId: first.clientRequestId,
        })
      ).items.map((p) => p.id),
    ).toEqual([first.id]);
  });
  it("reads one proposal receipt only for its authorized author or current manager", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const row = await f.submit(guest, date());
    expect((await f.service.proposalDetail(guest, f.e.id, row.id)).proposal).toEqual(row);
    expect((await f.service.proposalDetail(owner, f.e.id, row.id)).proposal).toEqual(row);
    await expect(f.service.proposalDetail(waiter, f.e.id, row.id)).rejects.toMatchObject({
      code: "PROPOSAL_NOT_FOUND",
    });
    await expect(f.service.proposalDetail(guest, f.e.id, randomUUID())).rejects.toMatchObject({
      code: "PROPOSAL_NOT_FOUND",
    });
    f.proposals.set(row.id, { ...f.proposals.get(row.id)!, eventId: other });
    await expect(f.service.proposalDetail(guest, f.e.id, row.id)).rejects.toMatchObject({
      code: "PROPOSAL_NOT_FOUND",
    });
    const publicFixture = setup("PUBLIC"),
      e = await publicFixture.create();
    await expect(publicFixture.service.proposalDetail(owner, e.id, row.id)).rejects.toMatchObject({
      code: "PROPOSALS_PRIVATE_GROUP_ONLY",
    });
  });
  it("correlates exact submissions without repeat notices and rejects request reuse or stale Event versions", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const correlation = randomUUID(),
      version = f.version(),
      payload = date();
    const first = await f.submit(guest, payload, correlation),
      noticeCount = f.notifications.notifyMany.mock.calls.length;
    expect(
      await f.service.submitProposal(guest, f.e.id, {
        clientRequestId: correlation,
        eventVersion: version,
        payload,
      }),
    ).toEqual(first);
    expect(f.notifications.notifyMany).toHaveBeenCalledTimes(noticeCount);
    await expect(f.submit(guest, date("2027-01-06"), correlation)).rejects.toMatchObject({
      code: "PROPOSAL_REQUEST_REUSED",
    });
    await expect(
      f.service.submitProposal(guest, f.e.id, {
        clientRequestId: randomUUID(),
        eventVersion: version - 1,
        payload: date("2027-01-06"),
      }),
    ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    expect(f.proposals.size).toBe(1);
  });
  it("approves via canonical edit, preserves registrations and ballots and replays only same decision receipt", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const row = await f.submit(guest, date()),
      version = f.version(),
      registrations = clone([...f.registrations.values()]),
      votes = clone([...f.votes.values()]);
    const reviewed = await f.service.reviewProposal(owner, f.e.id, row.id, {
      eventVersion: version,
      version: 1,
      action: "accept",
    });
    expect(reviewed.proposal).toMatchObject({ status: "ACCEPTED", version: 2 });
    expect(reviewed.event.version).toBe(version + 1);
    expect(reviewed.event.dates).toHaveLength(2);
    expect(reviewed.event.dates[0].id).toBe(id);
    expect(reviewed.event.dates[1].id).toBe(reviewed.proposal.canonicalOptionId);
    expect([...f.registrations.values()]).toEqual(registrations);
    expect([...f.votes.values()]).toEqual(votes);
    expect(
      votes.every((v) => !Object.keys(v.dateVotes).length && !Object.keys(v.locationVotes).length),
    ).toBe(true);
    const notices = f.notifications.notifyMany.mock.calls.length;
    expect(
      (
        await f.service.reviewProposal(owner, f.e.id, row.id, {
          eventVersion: version,
          version: 1,
          action: "accept",
        })
      ).proposal,
    ).toEqual(reviewed.proposal);
    expect(f.notifications.notifyMany).toHaveBeenCalledTimes(notices);
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: version,
        version: 1,
        action: "reject",
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
    await expect(f.submit(guest, date())).rejects.toMatchObject({ code: "PROPOSAL_OPTION_EXISTS" });
  });
  it("rejects privately, permits later explicit submission and reviews existing pending after category disabled", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const row = await f.submit(guest, date()),
      before = clone(f.events.get(f.e.id));
    const rejected = await f.service.reviewProposal(owner, f.e.id, row.id, {
      eventVersion: f.version(),
      version: 1,
      action: "reject",
    });
    expect(rejected.proposal.status).toBe("REJECTED");
    expect(f.events.get(f.e.id)).toEqual(before);
    expect(
      (
        await f.service.reviewProposal(owner, f.e.id, row.id, {
          eventVersion: f.version(),
          version: 1,
          action: "reject",
        })
      ).proposal,
    ).toEqual(rejected.proposal);
    const pending = await f.submit(guest, date()),
      e = f.events.get(f.e.id)!;
    await f.service.update(owner, e.id, {
      name: e.name,
      timeZone: e.timeZone,
      startTime: e.startTime,
      dates: e.dates,
      locations: e.locations,
      version: e.version,
      allowParticipantDates: false,
      tables: [],
      removedTableIds: [],
    });
    await expect(f.submit(guest, date("2027-01-06"))).rejects.toMatchObject({
      code: "PROPOSALS_DISABLED",
    });
    expect(
      (
        await f.service.reviewProposal(owner, e.id, pending.id, {
          eventVersion: f.version(),
          version: 1,
          action: "accept",
        })
      ).proposal.status,
    ).toBe("ACCEPTED");
  });
  it("never turns pending into a confirmation blocker or automatically rejects outside planning", async () => {
    const f = await prepared();
    for (const user of [guest, owner])
      await f.service.join(user, f.e.id, id, f.participation(f.e.id, id));
    const row = await f.submit(guest, date());
    await f.confirm(f.e.id);
    for (const action of ["accept", "reject"] as const)
      await expect(
        f.service.reviewProposal(owner, f.e.id, row.id, {
          eventVersion: f.version(),
          version: 1,
          action,
        }),
      ).rejects.toMatchObject({ code: "EVENT_NOT_PLANNING" });
    expect(
      (await f.service.proposals(guest, f.e.id, { kind: "date", mode: "mine", limit: 20 })).items[0]
        .status,
    ).toBe("PENDING");
    expect(f.proposals.get(row.id)?.status).toBe("PENDING");
  });
  it("rechecks management and membership and deletes the pending proposal on departure", async () => {
    const f = await prepared();
    const registration = await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id)),
      row = await f.submit(guest, date());
    await expect(
      f.service.reviewProposal(guest, f.e.id, row.id, {
        eventVersion: f.version(),
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "EVENT_ADMIN_REQUIRED" });
    f.groups.membership.mockImplementation(async (_id, who) =>
      who === guest ? null : { status: "ACCEPTED" },
    );
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: f.version(),
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "GROUP_MEMBER_REQUIRED" });
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED" });
    await f.service.registrationAction(guest, registration.id, {
      action: "cancel",
      version: registration.version,
    });
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: f.version(),
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_NOT_FOUND" });
    expect(
      (await f.service.proposals(guest, f.e.id, { kind: "date", mode: "mine", limit: 20 })).items,
    ).toEqual([]);
  });
  it("preserves event and other-table proposals until a player leaves their last table", async () => {
    const f = await prepared();
    const { groupId: _group, ...fields } = body();
    await f.service.update(owner, f.e.id, {
      ...fields,
      version: f.version(),
      tables: [{ ...fields.tables[0], id: other, allowParticipantGames: true }],
      removedTableIds: [],
    });
    const first = await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const second = await f.service.join(guest, f.e.id, other, f.participation(f.e.id, other));
    const when = await f.submit(guest, date());
    const onFirst = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
    const onSecond = await f.submit(guest, { kind: "game", tableId: other, gameId: 2 });
    await f.service.registrationAction(guest, first.id, {
      action: "cancel",
      version: first.version,
    });
    expect(f.proposals.has(onFirst.id)).toBe(false);
    expect(f.proposals.get(onSecond.id)?.status).toBe("PENDING");
    expect(f.proposals.get(when.id)?.status).toBe("PENDING");
    await f.service.registrationAction(owner, second.id, {
      action: "remove",
      version: second.version,
    });
    expect(f.proposals.size).toBe(0);
  });
  it("restricts games to own seated Table and preserves existing durations on canonical approval", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const e = f.events.get(f.e.id)!;
    await f.service.update(owner, e.id, {
      name: e.name,
      timeZone: e.timeZone,
      startTime: e.startTime,
      dates: e.dates,
      locations: e.locations,
      version: e.version,
      tables: [{ ...body().tables[0], id: other, allowParticipantGames: true }],
      removedTableIds: [],
    });
    await expect(
      f.submit(guest, { kind: "game", tableId: other, gameId: 2 }),
    ).rejects.toMatchObject({ code: "PROPOSAL_SEAT_REQUIRED" });
    const old = clone(f.tables.get(id)!.games),
      row = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
    const receipt = await f.service.reviewProposal(owner, e.id, row.id, {
      eventVersion: f.version(),
      version: 1,
      action: "accept",
    });
    expect(receipt.proposal.canonicalOptionId).toBe("2");
    expect(f.tables.get(id)?.games).toEqual([
      ...old,
      { gameId: 2, durationMinutes: 60, durationSource: "BGG" },
    ]);
    expect(f.registrations.values().next().value?.gameVotes).toEqual({});
    expect(
      (
        await f.service.proposals(guest, e.id, {
          kind: "game",
          tableId: id,
          mode: "mine",
          limit: 20,
        })
      ).items,
    ).toEqual([]);
    expect((await f.service.proposalDetail(guest, e.id, row.id)).proposal.status).toBe("ACCEPTED");
    await expect(
      f.service.proposals(owner, e.id, {
        kind: "game",
        tableId: randomUUID(),
        mode: "review",
        limit: 20,
      }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    await expect(
      f.submit(guest, { kind: "game", tableId: randomUUID(), gameId: 2 }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
  });
  it("revalidates current playable catalog on submission and approval without consuming the pending request", async () => {
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const payload = { kind: "game" as const, tableId: id, gameId: 2 };
    const catalog = f.games.findByIds.getMockImplementation()!;
    let state: "missing" | "expansion" | "ready" = "missing";
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.includes(2) && state !== "ready"
        ? state === "missing"
          ? []
          : [{ id: 2, name: "Expansion", maxPlayMinutes: 60, isExpansion: true }]
        : catalog(ids),
    );
    await expect(f.submit(guest, payload)).rejects.toMatchObject({ code: "GAME_NOT_FOUND" });
    state = "expansion";
    await expect(f.submit(guest, payload)).rejects.toMatchObject({ code: "GAME_NOT_FOUND" });
    state = "ready";
    const row = await f.submit(guest, payload),
      version = f.version();
    state = "missing";
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: version,
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "GAME_NOT_FOUND" });
    state = "expansion";
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: version,
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "GAME_NOT_FOUND" });
    expect(f.proposals.get(row.id)?.status).toBe("PENDING");
    expect(f.version()).toBe(version);
    state = "ready";
    expect(
      (
        await f.service.reviewProposal(owner, f.e.id, row.id, {
          eventVersion: version,
          version: 1,
          action: "accept",
        })
      ).proposal.status,
    ).toBe("ACCEPTED");
  });
  it("keeps source authority, stale decisions, canonical duplicates and removed targets guarded", async () => {
    for (const type of ["PUBLIC"] as const) {
      const f = setup(type),
        e = await f.create();
      await expect(
        f.service.proposals(owner, e.id, { kind: "date", mode: "mine", limit: 20 }),
      ).rejects.toMatchObject({ code: "PROPOSALS_PRIVATE_GROUP_ONLY" });
      await expect(
        f.service.submitProposal(owner, e.id, {
          eventVersion: e.version,
          clientRequestId: randomUUID(),
          payload: date(),
        }),
      ).rejects.toMatchObject({ code: "PROPOSALS_PRIVATE_GROUP_ONLY" });
      await expect(
        f.service.reviewProposal(owner, e.id, id, {
          eventVersion: e.version,
          version: 1,
          action: "accept",
        }),
      ).rejects.toMatchObject({ code: "PROPOSALS_PRIVATE_GROUP_ONLY" });
    }
    const f = await prepared();
    await f.service.join(guest, f.e.id, id, f.participation(f.e.id, id));
    const row = await f.submit(guest, { kind: "game", tableId: id, gameId: 2 });
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: f.version() - 1,
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: f.version(),
        version: 2,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_CHANGED" });
    await expect(
      f.service.reviewProposal(owner, f.e.id, randomUUID(), {
        eventVersion: f.version(),
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "PROPOSAL_NOT_FOUND" });
    f.tables.set(id, { ...f.tables.get(id)!, removedAt: "2027-01-01T00:00:00Z" });
    await expect(
      f.service.reviewProposal(owner, f.e.id, row.id, {
        eventVersion: f.version(),
        version: 1,
        action: "accept",
      }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    expect(f.proposals.get(row.id)?.status).toBe("PENDING");
  });
});

describe("independent Event access, enrollment and verified game capacity", () => {
  const visibilityEdit = (event: PlannedEventResponse, visibility: "PRIVATE" | "PUBLIC") => ({
    version: event.version,
    name: event.name,
    visibility,
    timeZone: event.timeZone,
    startTime: event.startTime,
    dates: event.dates,
    locations: event.locations,
    endsAt: event.endsAt,
    bookingClosesAt: event.bookingClosesAt,
    tables: [],
    removedTableIds: [],
  });
  it.each([
    { type: null, stored: undefined, normalized: "PRIVATE" },
    { type: "PRIVATE", stored: undefined, normalized: "PRIVATE" },
    { type: "PUBLIC", stored: undefined, normalized: "PUBLIC" },
    { type: "PUBLIC", stored: "PRIVATE", normalized: "PRIVATE" },
    { type: "PUBLIC", stored: "PUBLIC", normalized: "PUBLIC" },
  ] as const)(
    "keeps $type/$stored visibility immutable and preserves omitted historical edits",
    async ({ type, stored, normalized }) => {
      const f = setup(type),
        e = await f.create();
      const current = f.events.get(e.id)!;
      if (stored === undefined) delete current.visibility;
      else current.visibility = stored;
      const edit = visibilityEdit(e, normalized);
      const before = clone(current);
      const notices = f.notifications.notifyMany.mock.calls.length;
      await expect(
        f.service.update(owner, e.id, {
          ...edit,
          visibility: normalized === "PUBLIC" ? "PRIVATE" : "PUBLIC",
        }),
      ).rejects.toMatchObject({ code: "EVENT_VISIBILITY_IMMUTABLE" });
      expect(f.events.get(e.id)).toEqual(before);
      expect(f.repo.save).not.toHaveBeenCalled();
      expect(f.notifications.notifyMany).toHaveBeenCalledTimes(notices);
      const same = await f.service.update(owner, e.id, edit);
      expect(same.visibility).toBe(normalized);
      const { visibility: _visibility, ...omitted } = edit;
      const saved = await f.service.update(owner, e.id, { ...omitted, version: same.version });
      expect(saved.visibility).toBe(normalized);
    },
  );
  it("keeps a PRIVATE Event in a PUBLIC Group member-only without changing fixed scheduling or public deadlines", async () => {
    const f = setup("PUBLIC"),
      e = await f.create("PRIVATE");
    const saved = await f.service.update(owner, e.id, visibilityEdit(e, "PRIVATE"));
    expect(saved).toMatchObject({
      visibility: "PRIVATE",
      groupType: "PUBLIC",
      endsAt: e.endsAt,
      bookingClosesAt: e.bookingClosesAt,
    });
    f.groups.membership.mockResolvedValue(null);
    await expect(f.service.detail(guest, e.id)).rejects.toMatchObject({
      code: "GROUP_MEMBER_REQUIRED",
    });
    await expect(f.service.join(guest, e.id, id, f.participation(e.id, id))).rejects.toMatchObject({
      code: "GROUP_MEMBER_REQUIRED",
    });
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED" });
    expect((await f.service.detail(guest, e.id)).canRegister).toBe(true);
    await expect(
      f.service.join(guest, e.id, id, {
        ...f.participation(e.id, id),
        availability: { version: saved.version, dateVotes: {}, locationVotes: {} },
      }),
    ).rejects.toMatchObject({ code: "EVENT_AVAILABILITY_NOT_REQUIRED" });
    await expect(
      f.service.update(owner, e.id, {
        ...visibilityEdit(saved, "PRIVATE"),
        dates: [...saved.dates, { id: other, day: "2027-01-04" }],
      }),
    ).rejects.toMatchObject({ code: "EVENT_FIXED_SCHEDULE_REQUIRED" });
  });
  it.each([null, "PRIVATE"] as const)(
    "does not widen standalone/PRIVATE Group access through a forged PUBLIC visibility: %s",
    async (type) => {
      const f = setup(type);
      await expect(
        f.service.create(owner, { ...body(), groupId: type ? other : null, visibility: "PUBLIC" }),
      ).rejects.toMatchObject({ code: "EVENT_VISIBILITY_NOT_ALLOWED" });
      expect(f.events.size).toBe(0);
    },
  );
  it("autoaccepts all voluntary public enrollments including queue, never creates Group membership, and confirms eligible outsiders", async () => {
    const f = setup("PUBLIC"),
      e = await f.create();
    f.groups.membership.mockResolvedValue(null);
    for (const user of [guest, waiter, "queue-only"])
      expect(await f.service.join(user, e.id, id, f.participation(e.id, id))).toMatchObject({
        kind: "SELF",
        status: "ACCEPTED",
        userId: user,
      });
    expect(await f.service.tableDetail("queue-only", e.id, id)).toMatchObject({
      myPosition: "WAITING",
      readOnly: false,
      canManage: false,
    });
    expect((await f.service.collectionPickerScope(owner, e.id, id)).userIds).toEqual(
      [guest, waiter, "queue-only"].sort(),
    );
    await expect(f.service.collectionPickerScope(guest, e.id, id)).rejects.toMatchObject({
      code: "EVENT_ADMIN_REQUIRED",
    });
    await f.confirm(e.id);
    expect(f.tables.get(id)?.confirmed?.playerIds).toEqual([guest, waiter]);
    expect(f.tables.get(id)?.confirmed?.playerIds).not.toContain("queue-only");
    expect(await f.groups.membership(other, guest)).toBeNull();
  });
  it("rejects visibility changes regardless of active nonmember or member enrollments", async () => {
    const f = setup("PUBLIC"),
      e = await f.create();
    f.groups.membership.mockResolvedValue(null);
    const registration = await f.service.join(guest, e.id, id, f.participation(e.id, id));
    const current = await f.service.detail(owner, e.id);
    for (const member of [false, true]) {
      f.groups.membership.mockResolvedValue(member ? { status: "ACCEPTED" } : null);
      await expect(
        f.service.update(owner, e.id, visibilityEdit(current, "PRIVATE")),
      ).rejects.toMatchObject({ code: "EVENT_VISIBILITY_IMMUTABLE" });
      expect(f.events.get(e.id)?.visibility).toBe("PUBLIC");
      expect(f.registrations.get(registration.id)?.status).toBe("ACCEPTED");
    }
  });
  it("preserves accepted public participation after Group departure while retaining private membership cleanup", async () => {
    for (const type of ["PUBLIC", "PRIVATE"] as const) {
      const f = setup(type),
        e = await f.create();
      const row = await f.service.join(guest, e.id, id, f.participation(e.id, id));
      f.groups.membership.mockResolvedValue(null);
      await f.service.membershipDeparted(other, guest, "LEFT");
      expect(f.registrations.get(row.id)?.status).toBe(
        type === "PUBLIC" ? "ACCEPTED" : "CANCELLED",
      );
      if (type === "PUBLIC") expect((await f.service.detail(guest, e.id)).role).toBe("participant");
    }
  });
  it("keeps foreign roster/result emails redacted for public nonmembers even after accepted enrollment", async () => {
    const f = setup("PUBLIC"),
      e = await f.create();
    f.groups.membership.mockResolvedValue(null);
    f.users.findByIds.mockImplementation(async (ids) =>
      ids.map((userId) => ({
        clerkId: userId,
        name: userId,
        username: userId,
        email: `${userId}@private.test`,
      })),
    );
    for (const user of [guest, waiter])
      await f.service.join(user, e.id, id, f.participation(e.id, id));
    expect(
      (await f.service.seats(guest, e.id, id, { limit: 20 })).items.every(
        (row) => row.email === null,
      ),
    ).toBe(true);
    await f.confirm(e.id);
    const stored = f.tables.get(id)!;
    f.tables.set(id, {
      ...stored,
      results: {
        lowerWins: false,
        entries: [
          { userId: guest, score: "2", rank: 1 },
          { userId: waiter, score: "1", rank: 2 },
        ],
        tieBreaks: [],
        finalizedAt: e.updatedAt,
      },
    });
    expect(
      (await f.service.tableDetail(guest, e.id, id)).resultProfiles?.every(
        (profile) => profile.email === null,
      ),
    ).toBe(true);
  });
  it("denies seated current creators/moderators proposal submission, but does not confuse a demoted historical author with a manager", async () => {
    const f = setup("PRIVATE"),
      input = body();
    const e = await f.service.create(owner, {
      ...input,
      groupId: other,
      allowParticipantDates: true,
      allowParticipantLocations: true,
      tables: [{ ...input.tables[0], allowParticipantGames: true }],
    });
    for (const user of [owner, guest])
      await f.service.join(user, e.id, id, f.participation(e.id, id));
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED", role: "MODERATOR" } as never);
    for (const actor of [owner, guest]) {
      expect(await f.service.detail(actor, e.id)).toMatchObject({
        canProposeDates: false,
        canProposeLocations: false,
      });
      expect((await f.service.tableDetail(actor, e.id, id)).canProposeGames).toBe(false);
      for (const payload of [
        { kind: "date", day: "2027-01-05", startTime: "20:00" },
        { kind: "location", location: { ...input.locations[0], id: randomUUID() } },
        { kind: "game", tableId: id, gameId: 2 },
      ] as const)
        await expect(
          f.service.submitProposal(actor, e.id, {
            eventVersion: f.events.get(e.id)!.version,
            clientRequestId: randomUUID(),
            payload,
          }),
        ).rejects.toMatchObject({ code: "PROPOSAL_MANAGER_CANNOT_SUBMIT" });
      await expect(f.service.proposalPickerExclusions(actor, e.id, id)).rejects.toMatchObject({
        code: "PROPOSAL_MANAGER_CANNOT_SUBMIT",
      });
    }
    expect(f.proposals.size).toBe(0);
    f.groups.membership.mockResolvedValue({ status: "ACCEPTED" });
    f.events.set(e.id, { ...f.events.get(e.id)!, adminUserId: guest });
    expect(
      await f.service.submitProposal(guest, e.id, {
        eventVersion: f.events.get(e.id)!.version,
        clientRequestId: randomUUID(),
        payload: { kind: "date", day: "2027-01-05", startTime: "20:00" },
      }),
    ).toMatchObject({ status: "PENDING", userId: guest });
  });
  it("validates the known 2–6 envelope on writes and ignores individual unknown pairs rather than inventing bounds", async () => {
    const f = setup("PRIVATE");
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((id) => ({
        id,
        name: `Game ${id}`,
        maxPlayMinutes: 60,
        minPlayers: id === 1 ? 2 : 3,
        maxPlayers: id === 1 ? 4 : 6,
      })),
    );
    const input = {
      ...body(),
      groupId: other,
      tables: [{ ...body().tables[0], maxPlayers: 6, games: [{ gameId: 1 }, { gameId: 2 }] }],
    };
    const e = await f.service.create(owner, input);
    expect((await f.service.tableDetail(owner, e.id, id)).maxPlayers).toBe(6);
    await expect(
      f.service.update(owner, e.id, {
        ...visibilityEdit(e, "PRIVATE"),
        tables: [{ ...input.tables[0], maxPlayers: 7 }],
      }),
    ).rejects.toMatchObject({ code: "TABLE_GAME_PLAYER_LIMITS" });
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((id) => ({
        id,
        name: `Game ${id}`,
        maxPlayMinutes: 60,
        ...(id === 1 ? { minPlayers: 2, maxPlayers: 4 } : {}),
      })),
    );
    await expect(
      f.service.update(owner, e.id, { ...visibilityEdit(e, "PRIVATE"), tables: input.tables }),
    ).rejects.toMatchObject({ code: "TABLE_GAME_PLAYER_LIMITS" });
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((id) => ({ id, name: `Game ${id}`, maxPlayMinutes: 60 })),
    );
    expect(
      (
        await f.service.update(owner, e.id, {
          ...visibilityEdit(e, "PRIVATE"),
          tables: input.tables,
        })
      ).id,
    ).toBe(e.id);
  });
  it("does not confirm too few players for the actual selected game or discard excess seated players to fit a game", async () => {
    const f = setup("PRIVATE");
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((id) => ({
        id,
        name: `Game ${id}`,
        maxPlayMinutes: 60,
        minPlayers: id === 1 ? 2 : 3,
        maxPlayers: id === 1 ? 4 : 6,
      })),
    );
    const e = await f.service.create(owner, {
      ...body(),
      groupId: other,
      tables: [{ ...body().tables[0], maxPlayers: 6, games: [{ gameId: 1 }, { gameId: 2 }] }],
    });
    for (const user of [guest, waiter])
      await f.service.join(user, e.id, id, {
        ...f.participation(e.id, id),
        gameVotes: { "1": "NO", "2": "YES" },
      });
    await expect(f.confirm(e.id)).rejects.toMatchObject({ code: "EVENT_NO_AGREEMENT" });
    await f.service.join("third", e.id, id, {
      ...f.participation(e.id, id),
      gameVotes: { "1": "NO", "2": "YES" },
    });
    await f.confirm(e.id);
    expect(f.tables.get(id)?.confirmed).toMatchObject({
      gameId: 2,
      playerIds: [guest, waiter, "third"],
    });
  });
});

describe("immutable private Event results audience", () => {
  async function finished(type: "PRIVATE" | "PUBLIC", share = false, guestParticipant = guest) {
    const f = setup(type),
      e = await f.create();
    f.events.set(e.id, {
      ...f.events.get(e.id)!,
      status: "CONFIRMED",
      visibility: "PRIVATE",
      version: 10,
      confirmed: { dateId: id, locationId: id, at: e.updatedAt },
    });
    f.tables.set(id, {
      ...f.tables.get(id)!,
      confirmed: {
        gameId: 1,
        playerIds: [guestParticipant, waiter],
        startsAt: "2027-01-03T09:00:00.000Z",
        ...(isGuestParticipantId(guestParticipant)
          ? { guestPlayers: [{ participantId: guestParticipant, name: "Carla" }] }
          : {}),
      },
      resultDraft: {
        lowerWins: false,
        entries: [
          { userId: guestParticipant, score: "3" },
          { userId: waiter, score: null },
        ],
        tieBreaks: [],
      },
    });
    f.tables.set(other, {
      ...f.tables.get(id)!,
      id: other,
      order: 1,
      confirmed: undefined,
      resultDraft: undefined,
    });
    const done = await f.service.finalize(owner, e.id, {
      version: 10,
      shareResultsWithFriends: share,
    });
    f.groups.membership.mockResolvedValue(null);
    f.relationships.isFriend.mockImplementation(async (_a, _b) => false);
    return { ...f, done };
  }
  it.each(["PRIVATE", "PUBLIC"] as const)(
    "defaults sharing off and never publishes private activities solely because the Group is public: %s",
    async (type) => {
      const f = await finished(type);
      expect(f.done.shareResultsWithFriends).toBe(false);
      f.relationships.isFriend.mockResolvedValue(true);
      await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
      await expect(f.service.activityResource(owner, f.done.id, id, true)).rejects.toMatchObject({
        status: 404,
      });
    },
  );
  it.each(["PRIVATE", "PUBLIC"] as const)(
    "grants current friends of frozen players (including ND), never admin-only/queue friends, only safe final read projections: %s",
    async (type) => {
      const f = await finished(type, true);
      for (const target of [owner, "queue-only", "pending-invite"]) {
        f.relationships.isFriend.mockImplementation(async (_a, b) => b === target);
        await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
      }
      f.relationships.isFriend.mockImplementation(async (_a, b) => b === waiter);
      const view = await f.service.detail("viewer", f.done.id);
      expect(view).toMatchObject({
        sharedResultsOnly: true,
        role: "viewer",
        readOnly: true,
        groupId: null,
        groupType: null,
        groupName: null,
        canManage: false,
        canRegister: false,
        tableCount: 1,
        participantCount: 2,
      });
      const detail = await f.service.tableDetail("viewer", f.done.id, id);
      expect(detail).toMatchObject({
        sharedResultsOnly: true,
        groupId: null,
        groupType: null,
        groupName: null,
        confirmed: { playerIds: [guest, waiter] },
      });
      expect(detail.results?.entries.find((row) => row.userId === waiter)?.score).toBeNull();
      expect(detail).not.toHaveProperty("groupRatingChanges");
      expect(detail).not.toHaveProperty("resultDraft");
      expect(
        (await f.service.tables("viewer", f.done.id, { limit: 1 })).items.map((row) => row.id),
      ).toEqual([id]);
      expect(await f.service.activityResource("viewer", f.done.id, id, true)).toMatchObject({
        sharedResultsOnly: true,
        href: `/events/${f.done.id}/tables/${id}`,
      });
      expect(
        await f.service.activityResource("viewer", f.done.id, undefined, true),
      ).not.toHaveProperty("groupId");
      await expect(f.service.tableDetail("viewer", f.done.id, other)).rejects.toMatchObject({
        status: 404,
      });
      await expect(f.service.seats("viewer", f.done.id, id, { limit: 20 })).rejects.toMatchObject({
        code: "EVENT_RESULTS_ONLY",
      });
      await expect(
        f.service.tableLeaderboard("viewer", f.done.id, id, { limit: 20 }),
      ).rejects.toMatchObject({ code: "EVENT_RESULTS_ONLY" });
      await expect(
        f.service.participants("viewer", f.done.id, { limit: 20 }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        f.service.join("viewer", f.done.id, id, f.participation(f.done.id, id)),
      ).rejects.toMatchObject({ status: 403 });
    },
  );
  it("revalidates friendship, bilateral blocks, Group exclusions and resource existence on every read", async () => {
    const f = await finished("PRIVATE", true);
    f.relationships.isFriend.mockImplementation(async (_a, b) => b === waiter);
    expect((await f.service.detail("viewer", f.done.id)).sharedResultsOnly).toBe(true);
    f.relationships.isFriend.mockResolvedValue(false);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
    f.relationships.isFriend.mockImplementation(async (_a, b) => b === waiter);
    f.relationships.isBlocked.mockImplementation(async (_a, b) => b === waiter);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
    f.relationships.isBlocked.mockImplementation(async (_a, b) => b === owner);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 404 });
    f.relationships.isBlocked.mockResolvedValue(false);
    f.groups.ban.mockResolvedValue({ until: null } as never);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({
      code: "GROUP_BANNED",
    });
    f.groups.ban.mockResolvedValue(null);
    f.events.delete(f.done.id);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 404 });
  });
  it("lets a former player see only their finished result and never expands guest participation to social access", async () => {
    const guestParticipant = `guest:${randomUUID()}`;
    const f = await finished("PRIVATE", true, guestParticipant);
    expect(await f.service.detail(waiter, f.done.id)).toMatchObject({ sharedResultsOnly: true });
    const result = await f.service.tableDetail(waiter, f.done.id, id);
    expect(result.resultProfiles).toContainEqual(
      expect.objectContaining({
        userId: guestParticipant,
        name: "Carla",
        guestName: "Carla",
        email: null,
        username: null,
      }),
    );
    expect(f.relationships.isFriend).not.toHaveBeenCalledWith(waiter, guestParticipant);
    await expect(f.service.detail("external-viewer", f.done.id)).rejects.toMatchObject({
      status: 403,
    });

    f.groups.membership.mockResolvedValue({ status: "ACCEPTED" });
    f.relationships.isBlocked.mockImplementation(async (_viewer, target) => target === owner);
    await expect(f.service.activityResource(waiter, f.done.id, id, true)).rejects.toMatchObject({
      status: 404,
      code: "EVENT_NOT_FOUND",
    });
  });
  it("never grants early/provisional access and cannot change sharing once finalization commits", async () => {
    const f = await finished("PRIVATE", true);
    await expect(
      f.service.finalize(owner, f.done.id, {
        version: f.done.version,
        shareResultsWithFriends: false,
      }),
    ).rejects.toMatchObject({ code: "EVENT_NOT_CONFIRMED" });
    const stored = f.events.get(f.done.id)!;
    f.events.set(f.done.id, { ...stored, status: "CONFIRMED" });
    f.relationships.isFriend.mockResolvedValue(true);
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
    f.events.set(f.done.id, { ...stored, confirmed: undefined });
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
    f.events.set(f.done.id, stored);
    f.tables.set(id, { ...f.tables.get(id)!, confirmed: undefined });
    await expect(f.service.detail("viewer", f.done.id)).rejects.toMatchObject({ status: 403 });
  });
  it("does not accept redundant public/standalone sharing flags", async () => {
    for (const type of ["PUBLIC", null] as const) {
      const f = setup(type),
        e = await f.create();
      f.events.set(e.id, { ...f.events.get(e.id)!, status: "CONFIRMED" });
      await expect(
        f.service.finalize(owner, e.id, { version: e.version, shareResultsWithFriends: true }),
      ).rejects.toMatchObject({ code: "EVENT_RESULTS_SHARING_NOT_AVAILABLE" });
    }
  });
});

describe("atomic manager seat order", () => {
  const seed = async () => {
    const f = setup();
    const event = await f.create();
    for (const [index, userId] of [owner, guest, waiter].entries()) {
      const key = randomUUID();
      f.registrations.set(key, {
        id: key,
        eventId: event.id,
        tableId: id,
        userId,
        kind: "SELF",
        status: "ACCEPTED",
        priorityAt: event.createdAt,
        sequence: index,
        version: 1,
        gameVotes: {},
        createdAt: event.createdAt,
        updatedAt: event.createdAt,
      });
    }
    return { ...f, event };
  };
  it("moves across the full seated/waiting boundary, saves locks and rejects stale retry", async () => {
    const f = await seed();
    const snapshot = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(snapshot.registrations.map((row) => row.userId)).toEqual([owner, guest, waiter]);
    const rows = [snapshot.registrations[0], snapshot.registrations[2], snapshot.registrations[1]];
    const input = {
      version: snapshot.version,
      allocationKey: snapshot.allocationKey,
      registrations: rows.map((row, index) => ({
        id: row.id,
        version: row.version,
        locked: index === 1,
      })),
    };
    const saved = await f.service.reorderSeats(owner, f.event.id, id, input);
    expect(saved.registrations.map((row) => row.userId)).toEqual([owner, waiter, guest]);
    expect(saved.registrations[1].locked).toBe(true);
    expect(sentNotices(f, "table_seat_assigned")).toEqual([
      expect.objectContaining({ recipientUserId: waiter, tableNumber: 1 }),
    ]);
    expect(sentNotices(f, "table_seat_waitlisted")).toEqual([
      expect.objectContaining({ recipientUserId: guest, tableNumber: 1 }),
    ]);
    await expect(f.service.reorderSeats(owner, f.event.id, id, input)).rejects.toMatchObject({
      status: 409,
    });
    const again = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(again.registrations.map((row) => row.userId)).toEqual([owner, waiter, guest]);
  });
  it("requires current manager and rejects changed or incomplete rosters", async () => {
    const f = await seed();
    await expect(f.service.seatOrderSnapshot(guest, f.event.id, id)).rejects.toMatchObject({
      status: 403,
    });
    const snapshot = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    await expect(
      f.service.reorderSeats(owner, f.event.id, id, {
        version: snapshot.version,
        allocationKey: snapshot.allocationKey,
        registrations: [],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const rows = snapshot.registrations.map((row) => ({
      id: row.id,
      version: row.version,
      locked: false,
    }));
    rows[0].version++;
    await expect(
      f.service.reorderSeats(owner, f.event.id, id, {
        version: snapshot.version,
        allocationKey: snapshot.allocationKey,
        registrations: rows,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("requires explicit unlock before moves and reorders pending invitations without accepting them", async () => {
    const f = await seed();
    const original = [...f.registrations.values()];
    original[1].locked = true;
    f.registrations.set(original[1].id, original[1]);
    const snapshot = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    const rows = [snapshot.registrations[0], snapshot.registrations[2], snapshot.registrations[1]];
    await expect(
      f.service.reorderSeats(owner, f.event.id, id, {
        version: snapshot.version,
        allocationKey: snapshot.allocationKey,
        registrations: rows.map((row) => ({
          id: row.id,
          version: row.version,
          locked: Boolean(row.locked),
        })),
      }),
    ).rejects.toMatchObject({ message: "LOCKED_SEAT_PROTECTED" });
    original[1].status = "PENDING";
    original[1].locked = false;
    f.registrations.set(original[1].id, original[1]);
    const saved = await f.service.reorderSeats(owner, f.event.id, id, {
      version: snapshot.version,
      allocationKey: (await f.service.seatOrderSnapshot(owner, f.event.id, id)).allocationKey,
      registrations: rows.map((row) => ({ id: row.id, version: row.version, locked: false })),
    });
    expect(saved.registrations.find((row) => row.id === original[1].id)).toMatchObject({
      status: "PENDING",
      seatIndex: null,
    });
  });
  it("promotes a queued pending invitation without fabricating consent", async () => {
    const f = await seed();
    f.events.set(f.event.id, { ...f.events.get(f.event.id)!, planningMode: "MANUAL" });
    f.tables.set(id, { ...f.tables.get(id)!, maxPlayers: 3, seatedCapacity: 2 });
    const pending = [...f.registrations.values()][2];
    f.registrations.set(pending.id, { ...pending, status: "PENDING" });
    const snapshot = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(snapshot.seatedCount).toBe(2);
    const saved = await f.service.reorderSeats(owner, f.event.id, id, {
      version: snapshot.version,
      allocationKey: snapshot.allocationKey,
      seatedCount: 3,
      registrations: snapshot.registrations.map((row) => ({
        id: row.id,
        version: row.version,
        locked: false,
      })),
    });
    expect(saved.registrations.find((row) => row.id === pending.id)).toMatchObject({
      status: "PENDING",
      seatIndex: 2,
    });
  });
  it("rejects capacity shrink below a locked raw priority slot even with Best reduction enabled", async () => {
    const f = await seed();
    f.events.set(f.event.id, {
      ...f.events.get(f.event.id)!,
      planningMode: "ASSISTED",
      playerPreference: "BEST",
      allowBestReduction: true,
    });
    f.tables.set(id, { ...f.tables.get(id)!, maxPlayers: 3 });
    const last = [...f.registrations.values()][2];
    f.registrations.set(last.id, { ...last, locked: true });
    f.games.findByIds.mockImplementation(async (ids) =>
      ids.map((gameId) => ({
        id: gameId,
        name: "Game",
        maxPlayMinutes: 60,
        minPlayers: 2,
        maxPlayers: 3,
        suggestedPlayers: {
          totalVotes: 10,
          fetchedAt: "2026-11-11T00:00:00Z",
          rows: [2, 3].map((players) => ({
            players,
            orMore: false,
            best: players === 2 ? 10 : 0,
            recommended: players === 3 ? 10 : 0,
            notRecommended: 0,
            sampleCount: 10,
          })),
        },
      })),
    );
    const before = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(before.seatedCount).toBe(3);
    expect(before.registrations[2]).toMatchObject({ userId: waiter, locked: true });
    const { groupId: _group, ...input } = body();
    await expect(
      f.service.update(owner, f.event.id, {
        ...input,
        version: before.version,
        tables: [{ ...input.tables[0], maxPlayers: 2 }],
        removedTableIds: [],
      }),
    ).rejects.toMatchObject({ message: "LOCKED_SEAT_PROTECTED" });
    expect(f.tables.get(id)?.maxPlayers).toBe(3);
    expect(
      (await f.service.seatOrderSnapshot(owner, f.event.id, id)).registrations[2],
    ).toMatchObject({ userId: waiter, locked: true });
  });
  it("never allows planning edits after confirmation", async () => {
    const f = await seed();
    f.events.set(f.event.id, { ...f.events.get(f.event.id)!, status: "CONFIRMED" });
    await expect(f.service.seatOrderSnapshot(owner, f.event.id, id)).rejects.toMatchObject({
      message: "EVENT_NOT_PLANNING",
    });
  });
});

describe("sparse manager seat allocation", () => {
  const seed = async (mode: "MANUAL" | "ASSISTED" = "MANUAL", pendingLast = false) => {
    const f = setup();
    const event = await f.create();
    f.events.set(event.id, { ...f.events.get(event.id)!, planningMode: mode });
    f.tables.set(id, { ...f.tables.get(id)!, maxPlayers: 4 });
    for (const [index, userId] of [owner, guest, waiter, "user_last"].entries()) {
      const key = randomUUID();
      f.registrations.set(key, {
        id: key,
        eventId: event.id,
        tableId: id,
        userId,
        kind: pendingLast && index === 3 ? "INVITATION" : "SELF",
        status: pendingLast && index === 3 ? "PENDING" : "ACCEPTED",
        priorityAt: event.createdAt,
        sequence: index,
        version: 1,
        gameVotes: {},
        locked: index === 3,
        seatIndex: index,
        createdAt: event.createdAt,
        updatedAt: event.createdAt,
      });
    }
    return { ...f, event };
  };
  const input = (snapshot: Awaited<ReturnType<EventRecordsService["seatOrderSnapshot"]>>) => ({
    version: snapshot.version,
    allocationKey: snapshot.allocationKey,
    registrations: snapshot.registrations.map((row) => ({
      id: row.id,
      version: row.version,
      locked: Boolean(row.locked),
      seatIndex: row.seatIndex ?? null,
    })),
  });
  it.each([false, true])(
    "demotes into an empty queue without moving the locked last slot (pending=%s)",
    async (pendingLast) => {
      const f = await seed("MANUAL", pendingLast);
      const before = await f.service.seatOrderSnapshot(owner, f.event.id, id);
      const change = input(before);
      change.registrations[0].seatIndex = null;
      const saved = await f.service.reorderSeats(owner, f.event.id, id, change);
      expect(saved.seatedCount).toBe(3);
      expect(saved.registrations.find((row) => row.userId === owner)?.seatIndex).toBeNull();
      expect(saved.registrations.find((row) => row.userId === "user_last")).toMatchObject({
        seatIndex: 3,
        locked: true,
        status: pendingLast ? "PENDING" : "ACCEPTED",
      });
      const read = await f.service.seatOrderSnapshot(owner, f.event.id, id);
      expect(read.registrations.map((row) => row.seatIndex)).toEqual([1, 2, 3, null]);
      const leave = saved.registrations.find((row) => row.userId === guest)!;
      await f.service.registrationAction(owner, leave.id, {
        action: "remove",
        version: leave.version,
      });
      const after = await f.service.seatOrderSnapshot(owner, f.event.id, id);
      expect(after.registrations.map((row) => row.seatIndex)).toEqual([2, 3, null]);
      const invitation = await f.service.register(owner, f.event.id, id, "user_new");
      expect(invitation).toMatchObject({ status: "PENDING", seatIndex: 0 });
      const joined = await f.service.seatOrderSnapshot(owner, f.event.id, id);
      expect(joined.registrations.find((row) => row.userId === "user_last")?.seatIndex).toBe(3);
      await expect(
        f.service.vote("user_new", f.event.id, {
          kind: "game",
          tableId: id,
          gameId: 1,
          vote: "YES",
        }),
      ).rejects.toMatchObject({ status: 403 });
    },
  );
  it("retains an Assisted override across reads and recalculates only after a subsequent mutation", async () => {
    const f = await seed("ASSISTED");
    const before = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    const change = input(before);
    change.registrations[0].seatIndex = null;
    await f.service.reorderSeats(owner, f.event.id, id, change);
    const saved = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(saved.seatedCount).toBe(3);
    await f.service.register(owner, f.event.id, id, "user_next");
    const later = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(later.seatedCount).toBe(4);
    expect(later.registrations.find((row) => row.userId === "user_last")?.seatIndex).toBe(3);
    expect(later.registrations.find((row) => row.userId === owner)?.seatIndex).not.toBeNull();
  });
  it("rejects duplicate/out-of-range slots, locked queue moves, stale versions and ambiguous legacy inputs before writes", async () => {
    const f = await seed();
    const before = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    for (const fault of ["duplicate", "range", "locked", "queue-lock", "mixed"]) {
      const change = input(before);
      if (fault === "duplicate") change.registrations[0].seatIndex = 1;
      if (fault === "range") change.registrations[0].seatIndex = 4;
      if (fault === "locked") {
        change.registrations[3].seatIndex = 0;
        change.registrations[0].seatIndex = 3;
      }
      if (fault === "queue-lock") {
        change.registrations[0].seatIndex = null;
        change.registrations[0].locked = true;
      }
      if (fault === "mixed")
        delete (change.registrations[0] as { seatIndex?: number | null }).seatIndex;
      await expect(f.service.reorderSeats(owner, f.event.id, id, change)).rejects.toMatchObject({
        status: 400,
      });
    }
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    const change = input(before);
    change.registrations[0].seatIndex = null;
    const saved = await f.service.reorderSeats(owner, f.event.id, id, change);
    const legacy = {
      ...input(saved),
      registrations: saved.registrations.map((row) => ({
        id: row.id,
        version: row.version,
        locked: Boolean(row.locked),
      })),
    };
    await expect(f.service.reorderSeats(owner, f.event.id, id, legacy)).rejects.toMatchObject({
      status: 409,
    });
    await expect(f.service.reorderSeats(owner, f.event.id, id, change)).rejects.toMatchObject({
      status: 409,
    });
  });
  it("demotes only unlocked positions outside a shrunken capacity and keeps valid slots fixed", async () => {
    const f = await seed();
    const before = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    const change = input(before);
    change.registrations[0].locked = true;
    change.registrations[1].seatIndex = null;
    change.registrations[2].seatIndex = null;
    change.registrations[3].locked = false;
    const saved = await f.service.reorderSeats(owner, f.event.id, id, change);
    const { groupId: _group, ...fields } = body();
    await f.service.update(owner, f.event.id, {
      ...fields,
      planningMode: "MANUAL",
      version: saved.version,
      removedTableIds: [],
    });
    const after = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(after.capacity).toBe(2);
    expect(after.registrations.map((row) => row.seatIndex)).toEqual([0, null, null, null]);
    expect(after.registrations[0]).toMatchObject({ userId: owner, seatIndex: 0, locked: true });
    expect(after.registrations.find((row) => row.userId === "user_last")?.version).toBe(
      saved.registrations.find((row) => row.userId === "user_last")!.version + 1,
    );
  });
  it("materializes Assisted compaction before a new join and preserves a unique allocation on switching to Manual", async () => {
    const f = await seed("ASSISTED");
    const first = [...f.registrations.values()].find((row) => row.userId === owner)!;
    await f.service.registrationAction(owner, first.id, {
      action: "cancel",
      version: first.version,
    });
    const compacted = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(compacted.registrations.find((row) => row.userId === guest)?.seatIndex).toBe(0);
    const invitation = await f.service.register(owner, f.event.id, id, "user_new");
    const active = [...f.registrations.values()].filter(
      (row) => row.status === "ACCEPTED" || row.status === "PENDING",
    );
    const indices = active.flatMap((row) =>
      typeof row.seatIndex === "number" ? [row.seatIndex] : [],
    );
    expect(new Set(indices).size).toBe(indices.length);
    await f.accept(invitation);
    const beforeManual = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    const { groupId: _group, tables: _tables, ...fields } = body();
    await f.service.update(owner, f.event.id, {
      ...fields,
      planningMode: "MANUAL",
      version: beforeManual.version,
      tables: [],
      removedTableIds: [],
    });
    const manual = await f.service.seatOrderSnapshot(owner, f.event.id, id);
    expect(manual.registrations.map((row) => row.seatIndex)).toEqual([0, 1, 2, 3]);
    expect(manual.registrations.find((row) => row.userId === "user_last")).toMatchObject({
      locked: true,
      seatIndex: 3,
    });
  });
});

it("preserves the visible Best allocation in Manual, persists promotions and keeps holes after departure", async () => {
  const f = setup();
  f.games.findByIds.mockImplementation(async (ids) =>
    ids.map((gameId) => ({
      id: gameId,
      name: "Game",
      maxPlayMinutes: 60,
      minPlayers: 2,
      maxPlayers: 4,
      suggestedPlayers: {
        totalVotes: 10,
        fetchedAt: "2026-11-11T00:00:00Z",
        rows: [
          {
            players: 2,
            orMore: false,
            best: 10,
            recommended: 0,
            notRecommended: 0,
            sampleCount: 10,
          },
          {
            players: 3,
            orMore: false,
            best: 0,
            recommended: 10,
            notRecommended: 0,
            sampleCount: 10,
          },
          {
            players: 4,
            orMore: false,
            best: 0,
            recommended: 0,
            notRecommended: 10,
            sampleCount: 10,
          },
        ],
      },
    })),
  );
  const input = body();
  input.tables[0].maxPlayers = 4;
  input.planningMode = "ASSISTED";
  input.playerPreference = "BEST";
  input.allowBestReduction = true;
  const event = await f.service.create(owner, input);
  await f.service.register(owner, event.id, id);
  for (const user of [guest, waiter, "user_four"]) {
    const invitation = await f.service.register(owner, event.id, id, user);
    await f.accept(invitation);
  }
  const before = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(before.seatedCount).toBe(2);
  const { groupId: _group, tables: _tables, ...fields } = input;
  await f.service.update(owner, event.id, {
    ...fields,
    planningMode: "MANUAL",
    version: before.version,
    tables: [],
    removedTableIds: [],
  });
  const manual = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(manual.seatedCount).toBe(2);
  expect(manual.registrations.map((row) => row.seatIndex)).toEqual([0, 1, null, null]);
  expect(manual.registrations.map((row) => row.userId)).toEqual(
    before.registrations.map((row) => row.userId),
  );
  const saved = await f.service.reorderSeats(owner, event.id, id, {
    version: manual.version,
    allocationKey: manual.allocationKey,
    seatedCount: 3,
    registrations: manual.registrations.map((row, index) => ({
      id: row.id,
      version: row.version,
      locked: index === 2,
    })),
  });
  expect((await f.service.seatOrderSnapshot(owner, event.id, id)).seatedCount).toBe(3);
  expect(saved.registrations.map((row) => row.seatIndex)).toEqual([0, 1, 2, null]);
  const first = saved.registrations[0];
  await f.service.registrationAction(owner, first.id, { action: "cancel", version: first.version });
  const compacted = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(compacted.seatedCount).toBe(2);
  expect(compacted.registrations[1]).toMatchObject({ userId: waiter, locked: true, seatIndex: 2 });
  const invitation = await f.service.register(owner, event.id, id, "user_new");
  await f.accept(invitation);
  const joined = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(joined.seatedCount).toBe(3);
  expect(joined.registrations.find((row) => row.userId === "user_new")?.seatIndex).toBe(0);
});

it("requires a fresh roster review when catalog recovery changes an Assisted allocation without changing the Event version", async () => {
  const f = setup();
  const event = await f.create();
  f.events.set(event.id, {
    ...f.events.get(event.id)!,
    planningMode: "ASSISTED",
    playerPreference: "BEST",
    allowBestReduction: true,
  });
  f.tables.set(id, { ...f.tables.get(id)!, maxPlayers: 3 });
  let bestCount = 2;
  f.games.findByIds.mockImplementation(async (ids) =>
    ids.map((gameId) => ({
      id: gameId,
      name: "Game",
      maxPlayMinutes: 60,
      suggestedPlayers: {
        totalVotes: 10,
        fetchedAt: "2026-11-11T00:00:00Z",
        rows: [2, 3].map((players) => ({
          players,
          orMore: false,
          best: players === bestCount ? 10 : 0,
          recommended: players === bestCount ? 0 : 10,
          notRecommended: 0,
          sampleCount: 10,
        })),
      },
    })),
  );
  for (const [sequence, userId] of [owner, guest, waiter].entries()) {
    const key = randomUUID();
    f.registrations.set(key, {
      id: key,
      eventId: event.id,
      tableId: id,
      userId,
      kind: "SELF",
      status: "ACCEPTED",
      priorityAt: event.createdAt,
      sequence,
      version: 1,
      gameVotes: {},
      createdAt: event.createdAt,
      updatedAt: event.createdAt,
    });
  }
  const snapshot = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(snapshot.seatedCount).toBe(2);
  bestCount = 3;
  await expect(
    f.service.reorderSeats(owner, event.id, id, {
      version: snapshot.version,
      allocationKey: snapshot.allocationKey,
      seatedCount: snapshot.seatedCount,
      registrations: snapshot.registrations.map((row) => ({
        id: row.id,
        version: row.version,
        locked: false,
      })),
    }),
  ).rejects.toMatchObject({ status: 409, message: "EVENT_CHANGED" });
  expect(f.repo.saveRegistration).not.toHaveBeenCalled();
  const fresh = await f.service.seatOrderSnapshot(owner, event.id, id);
  expect(fresh.version).toBe(snapshot.version);
  expect(fresh.seatedCount).toBe(3);
  expect(fresh.allocationKey).not.toBe(snapshot.allocationKey);
});

describe("canonical planning and roster boundaries", () => {
  it("does not rewrite a public booking after cutoff when its member leaves the group", async () => {
    const f = setup("PUBLIC");
    const event = await f.create();
    const invite = await f.service.register(owner, event.id, id, guest);
    vi.setSystemTime(new Date(event.bookingClosesAt!));
    f.repo.save.mockClear();
    f.repo.saveRegistration.mockClear();
    f.notifications.notifyMany.mockClear();
    await f.service.membershipDeparted(other, guest, "LEFT");
    expect(f.registrations.get(invite.id)).toMatchObject({ status: "PENDING" });
    expect(f.repo.save).not.toHaveBeenCalled();
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    expect(f.notifications.notifyMany).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "removes a pending invite and demonstrator duty on public departure, keeping independent consent: %s",
    async (accepted) => {
      const f = setup("PUBLIC");
      const event = await f.service.create(owner, {
        ...body(),
        groupId: other,
        endsAt: "2027-01-03T18:00:00Z",
        bookingClosesAt: "2027-01-02T08:00:00Z",
        tables: [
          { ...body().tables[0], demonstratorUserId: guest },
          { ...body().tables[0], id: other, startsAt: "2027-01-03T14:00:00Z" },
        ],
      });
      const pending = await f.service.register(owner, event.id, other, guest);
      const participation = accepted
        ? await f.service.join(guest, event.id, id, f.participation(event.id, id))
        : null;
      f.notifications.notifyMany.mockClear();
      await f.service.membershipDeparted(other, guest, "LEFT");
      expect(f.registrations.get(pending.id)?.status).toBe("CANCELLED");
      if (participation) expect(f.registrations.get(participation.id)?.status).toBe("ACCEPTED");
      expect(f.tables.get(id)).not.toHaveProperty("demonstratorUserId");
      expect(f.repo.cancelUser).not.toHaveBeenCalled();
      const notices = f.notifications.notifyMany.mock.calls.flatMap(([rows]) => rows);
      expect(notices).not.toContainEqual(expect.objectContaining({ kind: "event_updated" }));
      const cancellation = expect.objectContaining({
        kind: "event_booking_access_lost",
        recipientUserId: guest,
      });
      if (accepted) expect(notices).not.toContainEqual(cancellation);
      else expect(notices).toContainEqual(cancellation);
    },
  );

  it("fails cleanly when a departure references a deleted group", async () => {
    const f = setup("PUBLIC");
    f.groups.find.mockResolvedValue(null);
    await expect(f.service.membershipDeparted(other, guest, "LEFT")).rejects.toMatchObject({
      code: "GROUP_NOT_FOUND",
    });
    expect(f.repo.groupEvents).not.toHaveBeenCalled();
  });

  it("does not accept a standalone invitation after the host blocks the recipient", async () => {
    const f = setup();
    const event = await f.create();
    const invite = await f.service.register(owner, event.id, id, guest);
    f.relationships.isBlocked.mockImplementation(
      async (actor, target) => actor === owner && target === guest,
    );
    f.repo.saveRegistration.mockClear();
    f.notifications.notifyMany.mockClear();
    await expect(f.accept(invite)).rejects.toMatchObject({
      status: 403,
      code: "BLOCKED_PARTICIPANT",
    });
    expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    expect(f.notifications.notifyMany).not.toHaveBeenCalled();
  });

  it("keeps a valid decline from writing if its table disappeared after loading the invitation", async () => {
    const f = setup();
    const event = await f.create();
    const invite = await f.service.register(owner, event.id, id, guest);
    f.tables.delete(id);
    f.repo.saveRegistration.mockClear();
    await expect(
      f.service.registrationAction(guest, invite.id, {
        action: "decline",
        version: invite.version,
      }),
    ).rejects.toMatchObject({ status: 404, code: "TABLE_NOT_FOUND" });
    expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
    expect(f.notifications.acknowledgeItems).not.toHaveBeenCalled();
  });

  it("revalidates public time conflicts when accepting an existing invite", async () => {
    const f = setup("PUBLIC");
    const event = await f.service.create(owner, {
      ...body(),
      groupId: other,
      endsAt: "2027-01-03T18:00:00Z",
      bookingClosesAt: "2027-01-02T08:00:00Z",
      tables: [body().tables[0], { ...body().tables[0], id: other }],
    });
    const invite = await f.service.register(owner, event.id, id, guest);
    const target = f.tables.get(other)!;
    f.tables.set(other, { ...target, demonstratorUserId: guest });
    f.repo.saveRegistration.mockClear();
    await expect(f.accept(invite)).rejects.toMatchObject({
      status: 409,
      code: "TABLE_TIME_CONFLICT",
    });
    expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
  });

  it.each([11000, 91])(
    "handles an insertion failure for a guest from MongoDB code %i",
    async (code) => {
      const f = setup();
      const event = await f.create();
      const failure = new MongoServerError({ message: "Guest registration insert failed", code });
      f.repo.saveRegistration.mockRejectedValueOnce(failure);
      const addition = f.service.addGuest(owner, event.id, id, { name: "Mara", requestId: other });
      if (code === 11000) {
        await expect(addition).rejects.toMatchObject({
          status: 409,
          code: "GUEST_REQUEST_CONFLICT",
        });
      } else {
        await expect(addition).rejects.toBe(failure);
      }
      expect(f.registrations.size).toBe(0);
      expect(f.repo.save).not.toHaveBeenCalled();
    },
  );

  it("requires the requested table to belong to the event for guest and seat-management operations", async () => {
    const f = setup();
    const event = await f.create();
    const foreign = { ...f.tables.get(id)!, id: other, eventId: randomUUID() };
    f.tables.set(other, foreign);
    const input = { version: event.version, allocationKey: "a".repeat(64), registrations: [] };
    await expect(f.service.seatOrderSnapshot(owner, event.id, other)).rejects.toMatchObject({
      code: "TABLE_NOT_FOUND",
    });
    await expect(f.service.reorderSeats(owner, event.id, other, input)).rejects.toMatchObject({
      code: "TABLE_NOT_FOUND",
    });
    await expect(
      f.service.addGuest(owner, event.id, other, { name: "Mara", requestId: randomUUID() }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
  });

  it("returns guest and unmirrored account rows in the roster and validates the submitted seat count", async () => {
    const f = setup();
    const event = await f.create();
    const addition = await f.service.addGuest(owner, event.id, id, {
      name: "Mara",
      requestId: other,
    });
    const invite = await f.service.register(owner, event.id, id, guest);
    f.users.findByIds.mockResolvedValue([]);
    const snapshot = await f.service.seatOrderSnapshot(owner, event.id, id);
    expect(snapshot.registrations).toEqual([
      expect.objectContaining({ id: addition.id, name: "Mara", username: null, seatIndex: 0 }),
      expect.objectContaining({ id: invite.id, name: null, username: null, seatIndex: 1 }),
    ]);
    expect(f.users.findByIds).toHaveBeenLastCalledWith([guest]);
    f.repo.saveRegistration.mockClear();
    await expect(
      f.service.reorderSeats(owner, event.id, id, {
        version: snapshot.version,
        allocationKey: snapshot.allocationKey,
        seatedCount: 1,
        registrations: snapshot.registrations.map(({ id, version, seatIndex }) => ({
          id,
          version,
          locked: false,
          seatIndex,
        })),
      }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_SEAT_COUNT" });
    expect(f.repo.saveRegistration).not.toHaveBeenCalled();
  });

  it("rejects an oversized manager roster before loading any profiles", async () => {
    const f = setup();
    const event = await f.create();
    for (let sequence = 0; sequence < 1001; sequence++) {
      const key = randomUUID();
      f.registrations.set(key, {
        id: key,
        eventId: event.id,
        tableId: id,
        userId: `queued-${sequence}`,
        kind: "SELF",
        status: "ACCEPTED",
        priorityAt: event.createdAt,
        sequence,
        version: 1,
        gameVotes: {},
        createdAt: event.createdAt,
        updatedAt: event.updatedAt,
      });
    }
    f.users.findByIds.mockClear();
    await expect(f.service.seatOrderSnapshot(owner, event.id, id)).rejects.toMatchObject({
      status: 409,
      code: "ROSTER_TOO_LARGE",
    });
    expect(f.users.findByIds).not.toHaveBeenCalled();
  });

  it("keeps the confirmed epoch and roster when the event is confirmed again", async () => {
    const f = setup("PRIVATE");
    const event = await f.create();
    await f.service.join(owner, event.id, id, f.participation(event.id, id));
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    await f.confirm(event.id);
    const snapshot = clone(f.events.get(event.id));
    f.repo.save.mockClear();
    f.repo.saveTable.mockClear();
    await expect(f.confirm(event.id)).rejects.toMatchObject({
      status: 409,
      code: "EVENT_NOT_PLANNING",
    });
    expect(f.events.get(event.id)).toEqual(snapshot);
    expect(f.repo.save).not.toHaveBeenCalled();
    expect(f.repo.saveTable).not.toHaveBeenCalled();
  });

  it.each([null, "PUBLIC"] as const)(
    "rechecks a conflict after a seated participant consented: %s",
    async (scope) => {
      const f = setup(scope);
      const event = await f.create();
      await f.service.join(owner, event.id, id, f.participation(event.id, id));
      if (scope) await f.service.join(guest, event.id, id, f.participation(event.id, id));
      else await f.accept(await f.service.register(owner, event.id, id, guest));
      expect((await f.service.detail(owner, event.id)).agreement?.agreed).toBe(true);
      if (scope) {
        f.groups.ban.mockImplementation(async (_group, target) =>
          target === guest
            ? {
                id: randomUUID(),
                groupId: other,
                userId: guest,
                adminUserId: owner,
                until: null,
                createdAt: event.createdAt,
                updatedAt: event.updatedAt,
              }
            : null,
        );
      } else
        f.relationships.isBlocked.mockImplementation(async (_actor, target) => target === guest);
      f.repo.saveTable.mockClear();
      await expect(f.confirm(event.id)).rejects.toMatchObject({
        code: scope ? "GROUP_BANNED" : "BLOCKED_PARTICIPANT",
      });
      expect(f.events.get(event.id)?.status).toBe("PLANNING");
      expect(f.repo.saveTable).not.toHaveBeenCalled();
    },
  );
});

describe("partial table edits and public period boundaries", () => {
  const edit = (event: PlannedEventResponse) => ({
    name: event.name,
    version: event.version,
    dates: event.dates,
    locations: event.locations,
    timeZone: event.timeZone,
    startTime: event.startTime,
    endsAt: event.endsAt,
    bookingClosesAt: event.bookingClosesAt,
    tables: [],
    removedTableIds: [],
  });

  it("rejects an event creation by an accepted member without an organization role", async () => {
    const f = setup("PRIVATE");
    await expect(f.service.create(guest, { ...body(), groupId: other })).rejects.toMatchObject({
      status: 403,
      code: "GROUP_ADMIN_REQUIRED",
    });
    expect(f.events.size).toBe(0);
    expect(f.repo.create).not.toHaveBeenCalled();
    expect(f.repo.saveTable).not.toHaveBeenCalled();
  });

  it("preserves default agreement for historical records without planning options", async () => {
    const f = setup("PRIVATE");
    const event = await f.create();
    await f.service.join(owner, event.id, id, f.participation(event.id, id));
    await f.service.join(guest, event.id, id, f.participation(event.id, id));
    const before = await f.service.detail(guest, event.id);
    const {
      planningMode: _mode,
      playerPreference: _preference,
      allowBestReduction: _allow,
      ...legacy
    } = f.events.get(event.id)!;
    f.events.set(event.id, legacy);
    expect(before.agreement?.agreed).toBe(true);
    expect((await f.service.detail(guest, event.id)).agreement).toEqual(before.agreement);
  });

  it.each([
    { label: "foreign removal", code: "TABLE_NOT_FOUND", removedTableIds: [other] },
    {
      label: "simultaneous edit and removal",
      code: "TABLE_CHANGED_AND_REMOVED",
      removedTableIds: [id],
      tables: body().tables,
    },
    { label: "empty retained set", code: "EVENT_TABLE_LIMIT", removedTableIds: [id] },
    {
      label: "oversized retained set",
      code: "EVENT_TABLE_LIMIT",
      tables: Array.from({ length: 20 }, () => {
        const { id: _id, ...copy } = body().tables[0];
        return copy;
      }),
    },
    {
      label: "changed coordinates under a retained location id",
      code: "OPTION_ID_REUSED",
      locations: [{ ...location, latitude: 42.1 }],
    },
  ])("rejects $label without mutating any table", async ({ label: _label, code, ...patch }) => {
    const f = setup("PRIVATE");
    const event = await f.create();
    const input = editPlannedEventSchema.parse({ ...edit(event), ...patch });
    f.repo.saveTable.mockClear();
    await expect(f.service.update(owner, event.id, input)).rejects.toMatchObject({
      status: 400,
      code,
    });
    expect(f.repo.removeTable).not.toHaveBeenCalled();
    expect(f.repo.saveTable).not.toHaveBeenCalled();
    expect(f.repo.save).not.toHaveBeenCalled();
  });

  it("assigns a canonical ID to an added table and retains an unchanged historical manual duration", async () => {
    const f = setup("PRIVATE");
    const event = await f.create();
    const old = f.tables.get(id)!;
    f.tables.set(id, {
      ...old,
      seatedCapacity: 2,
      games: [{ gameId: 1, durationMinutes: 75, durationSource: "MANUAL" }],
    });
    const { id: _id, ...otherTable } = body().tables[0];
    await f.service.update(owner, event.id, {
      ...edit(event),
      tables: [
        { ...body().tables[0], games: [{ gameId: 1, manualDurationMinutes: 75 }] },
        otherTable,
      ],
    });
    expect(f.tables.get(id)).toMatchObject({
      games: [{ gameId: 1, durationMinutes: 75, durationSource: "MANUAL" }],
      seatedCapacity: 2,
    });
    expect([...f.tables.values()]).toEqual([
      expect.objectContaining({ id, order: 0 }),
      expect.objectContaining({ id: expect.stringMatching(/^[a-f0-9-]{36}$/), order: 1 }),
    ]);
    expect(f.tables.size).toBe(2);
  });

  it("uses the same public registration eligibility for event and table readers before and after cutoff", async () => {
    const f = setup("PUBLIC");
    const event = await f.create();
    f.groups.membership.mockResolvedValue(null);
    expect(await f.service.detail(guest, event.id)).toMatchObject({ canRegister: true });
    expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({ canRegister: true });
    vi.setSystemTime(new Date(event.bookingClosesAt!));
    expect(await f.service.detail(guest, event.id)).toMatchObject({ canRegister: false });
    expect(await f.service.tableDetail(guest, event.id, id)).toMatchObject({ canRegister: false });
  });

  it("does not allow two overlapping public tables to assign the same demonstrator", async () => {
    const f = setup("PUBLIC");
    const table = { ...body().tables[0], demonstratorUserId: guest };
    await expect(
      f.service.create(owner, {
        ...body(),
        groupId: other,
        endsAt: "2027-01-03T18:00:00Z",
        bookingClosesAt: "2027-01-02T08:00:00Z",
        tables: [table, { ...table, id: other }],
      }),
    ).rejects.toMatchObject({ status: 409, code: "TABLE_TIME_CONFLICT" });
    expect(f.repo.create).not.toHaveBeenCalled();
    expect(f.repo.saveTable).not.toHaveBeenCalled();
  });

  it.each(["startsAt", "length", "same"] as const)(
    "protects the timing of a public table with a pending registration: %s",
    async (change) => {
      const f = setup("PUBLIC");
      f.games.findByIds.mockImplementation(async (ids) =>
        ids.map((id) => ({ id, name: `Game ${id}`, maxPlayMinutes: id === 3 ? 120 : 60 })),
      );
      const existing = { ...body().tables[0], games: [{ gameId: 1 }, { gameId: 2 }] };
      const event = await f.service.create(owner, {
        ...body(),
        groupId: other,
        endsAt: "2027-01-03T18:00:00Z",
        bookingClosesAt: "2027-01-02T08:00:00Z",
        tables: [existing],
      });
      const invite = await f.service.register(owner, event.id, id, guest);
      const stored = clone(f.tables.get(id));
      const current = await f.service.detail(owner, event.id);
      f.repo.saveTable.mockClear();
      const changed = f.service.update(owner, event.id, {
        ...edit(current),
        tables: [
          {
            ...existing,
            ...(change === "startsAt" ? { startsAt: "2027-01-03T14:00:00Z" } : {}),
            ...(change === "length" ? { games: [{ gameId: 1 }, { gameId: 3 }] } : {}),
          },
        ],
      });
      if (change === "same") {
        await expect(changed).resolves.toMatchObject({ version: current.version + 1 });
        expect(f.tables.get(id)?.startsAt).toBe(stored?.startsAt);
      } else {
        await expect(changed).rejects.toMatchObject({ code: "PUBLIC_SCHEDULE_HAS_REGISTRATIONS" });
        expect(f.repo.saveTable).not.toHaveBeenCalled();
        expect(f.tables.get(id)).toEqual(stored);
      }
      expect(f.registrations.get(invite.id)?.status).toBe("PENDING");
    },
  );
});

it("separates frozen seats, pending invitations and excluded demonstrators after a public confirmation", async () => {
  const f = setup("PUBLIC");
  const actor = "user_demo_queue";
  const event = await f.service.create(owner, {
    ...body(),
    groupId: other,
    endsAt: "2027-01-03T18:00:00Z",
    bookingClosesAt: "2027-01-02T08:00:00Z",
    tables: [
      body().tables[0],
      {
        ...body().tables[0],
        id: other,
        startsAt: "2027-01-03T14:00:00Z",
        demonstratorUserId: actor,
      },
    ],
  });
  await f.service.join(owner, event.id, id, f.participation(event.id, id));
  await f.service.join(guest, event.id, id, f.participation(event.id, id));
  await f.service.join(actor, event.id, other, f.participation(event.id, other));
  await f.service.register(owner, event.id, id, waiter);
  const confirmed = await f.confirm(event.id);
  expect(f.tables.get(id)?.confirmed?.playerIds).toEqual(expect.arrayContaining([owner, guest]));
  expect(sentNotices(f, "event_confirmed")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        recipientUserId: guest,
        details: expect.objectContaining({ seatedTables: ["Game 1"], lacksSeat: false }),
      }),
      expect.objectContaining({
        recipientUserId: actor,
        details: expect.objectContaining({ demonstratedTables: [], lacksSeat: true }),
      }),
    ]),
  );
  expect(f.tables.get(other)).not.toHaveProperty("confirmed");
  expect(await f.service.seats(owner, event.id, id, { limit: 2 }, true)).toMatchObject({
    items: [{ userId: waiter, position: "WAITING", status: "PENDING" }],
  });
  expect(await f.service.seats(owner, event.id, other, { limit: 2 })).toMatchObject({
    items: [{ userId: actor, position: "WAITING", status: "ACCEPTED" }],
  });
  const participants = await f.service.participants(owner, event.id, { limit: 10, view: "review" });
  expect(participants.items).toContainEqual(
    expect.objectContaining({ userId: guest, position: "FROZEN" }),
  );
  expect(participants.items).toContainEqual(
    expect.objectContaining({ userId: actor, demonstrator: false }),
  );
  const replanned = await f.service.transition(owner, event.id, {
    version: confirmed.version,
    action: "replan",
  });
  const snapshot = clone(f.tables.get(id)?.confirmed);
  const canonical = f.tables.get(id)!;
  await f.service.update(owner, event.id, {
    version: replanned.version,
    name: replanned.name,
    timeZone: replanned.timeZone,
    startTime: replanned.startTime,
    endsAt: replanned.endsAt,
    bookingClosesAt: replanned.bookingClosesAt,
    dates: replanned.dates,
    locations: replanned.locations,
    tables: [{ ...body().tables[0], startsAt: canonical.startsAt }],
    removedTableIds: [],
  });
  expect(f.tables.get(id)?.confirmed).toEqual(snapshot);
});

it("finalizes equal-time tables by canonical order even when input and display names are reversed", async () => {
  const f = setup("PRIVATE");
  const event = await f.service.create(owner, {
    ...body(),
    groupId: other,
    tables: [body().tables[0], { ...body().tables[0], id: other, games: [{ gameId: 2 }] }],
  });
  for (const tableId of [id, other])
    for (const player of [owner, guest])
      await f.service.join(player, event.id, tableId, f.participation(event.id, tableId));

  const confirmed = await f.confirm(event.id);
  const first = f.tables.get(id)!;
  const second = f.tables.get(other)!;
  expect(first.confirmed?.startsAt).toBeTruthy();
  expect(second.confirmed?.startsAt).toBe(first.confirmed?.startsAt);
  const entries = [
    { userId: owner, score: "2" },
    { userId: guest, score: "1" },
  ];
  const result = await f.service.finalize(owner, event.id, {
    version: confirmed.version,
    results: [other, id].map((tableId) => ({ tableId, lowerWins: false, entries, tieBreaks: [] })),
  });
  expect(result.status).toBe("TERMINATED");
  expect(f.ratings.applyTableResult).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ id: event.id }),
    expect.objectContaining({ id }),
    expect.any(Object),
  );
  expect(f.ratings.applyTableResult).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ id: event.id }),
    expect.objectContaining({ id: other }),
    expect.any(Object),
  );
});
