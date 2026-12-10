import type { NotificationKind } from "@board-game-organizer/schemas";
import { ObjectId } from "mongodb";
import { describe, expect, it, vi } from "vitest";
import { NotificationsRepository, notificationCopy } from "../notifications.repository";

const cases: Array<{
  kind: NotificationKind;
  enTitle: string;
  itTitle: string;
  href: string;
}> = [
  {
    kind: "friend_request",
    enTitle: "New friend request",
    itTitle: "Nuova richiesta di amicizia",
    href: "/contacts",
  },
  {
    kind: "friend_request_accepted",
    enTitle: "Friend request accepted",
    itTitle: "Richiesta di amicizia accettata",
    href: "/contacts",
  },
  {
    kind: "group_invitation",
    enTitle: "New group invitation",
    itTitle: "Nuovo invito a un gruppo",
    href: "/groups",
  },
  {
    kind: "group_invitation_accepted",
    enTitle: "Group invitation accepted",
    itTitle: "Invito al gruppo accettato",
    href: "/groups",
  },
  {
    kind: "match_invitation",
    enTitle: "New match invitation",
    itTitle: "Nuovo invito a una partita",
    href: "/matches",
  },
  {
    kind: "match_invitation_accepted",
    enTitle: "Match invitation accepted",
    itTitle: "Invito alla partita accettato",
    href: "/matches",
  },
  {
    kind: "match_invitation_declined",
    enTitle: "Match invitation declined",
    itTitle: "Invito alla partita rifiutato",
    href: "/matches",
  },
  {
    kind: "match_updated",
    enTitle: "Match updated",
    itTitle: "Partita aggiornata",
    href: "/matches",
  },
  {
    kind: "match_created",
    enTitle: "Match confirmed",
    itTitle: "Partita confermata",
    href: "/matches",
  },
  {
    kind: "match_replanning",
    enTitle: "Match back in planning",
    itTitle: "Partita di nuovo in pianificazione",
    href: "/matches",
  },
  {
    kind: "match_terminated",
    enTitle: "Match finished",
    itTitle: "Partita terminata",
    href: "/matches",
  },
];

it.each([undefined, "2"] as const)(
  "keeps new notification copy and stored kinds while projecting legacy icon kinds only for client %s",
  async (kinds) => {
    const source = [
      ["group_membership_accepted", "group_membership_updated"],
      ["group_membership_rejected", "group_membership_updated"],
      ["group_membership_changed", "group_membership_updated"],
      ["group_review_approved", "group_reviewed"],
      ["group_review_rejected", "group_reviewed"],
      ...[
        "event_date_added",
        "event_date_removed",
        "event_date_updated",
        "event_location_added",
        "event_location_removed",
        "event_location_updated",
        "event_planning_mode_changed",
        "event_player_preference_changed",
        "event_date_proposals_enabled",
        "event_date_proposals_disabled",
        "event_location_proposals_enabled",
        "event_location_proposals_disabled",
        "event_table_added",
        "event_table_removed",
      ].map((kind) => [kind, "event_updated"]),
    ];
    const rows = source.map(([kind]) => ({
      _id: new ObjectId(),
      kind,
      recipientUserId: "recipient",
      actorUserId: "actor",
      href: "/events/11111111-1111-4111-8111-111111111111",
      title: `New title ${kind}`,
      description: `New message ${kind}`,
      createdAt: new Date(),
    }));
    const aggregate = vi
      .fn()
      .mockReturnValueOnce({ toArray: async () => rows })
      .mockReturnValueOnce({ toArray: async () => [{ count: rows.length }] });
    const result = await new NotificationsRepository({
      collection: () => ({ aggregate }),
    } as never).list("recipient", 50, undefined, undefined, kinds);
    expect(result.notifications.map((row) => row.kind)).toEqual(
      source.map(([kind, alias]) => (kinds === "2" ? kind : alias)),
    );
    expect(result.notifications.map((row) => row.title)).toEqual(rows.map((row) => row.title));
    expect(result.notifications.map((row) => row.description)).toEqual(
      rows.map((row) => row.description),
    );
    expect(rows.map((row) => row.kind)).toEqual(source.map(([kind]) => kind));
  },
);

describe("notificationCopy", () => {
  it.each(cases)("creates English $kind copy", ({ kind, enTitle, href }) => {
    expect(notificationCopy(kind, "en", "Alex", "Catan")).toMatchObject({
      title: enTitle,
      href,
    });
  });

  it.each(cases)("creates Italian $kind copy", ({ kind, itTitle, href }) => {
    expect(notificationCopy(kind, "it", "Alex", "Catan")).toMatchObject({
      title: itTitle,
      href,
    });
  });

  it("includes actor and match names in descriptions", () => {
    expect(notificationCopy("friend_request", "en", "Alex").description).toContain("Alex");
    expect(notificationCopy("match_updated", "it", "Alex", "Catan").description).toContain("Catan");
    expect(notificationCopy("group_invitation", "it", "Alex", "Catan").description).toContain(
      "Catan",
    );
    expect(
      notificationCopy("group_invitation_accepted", "en", "Alex", "Catan").description,
    ).toContain("Alex");
  });

  it("stores direct detail links for group and match notifications", async () => {
    const insertMany = vi.fn(async (_documents: Array<{ href: string }>) => ({ insertedIds: {} }));
    const db = {
      collection: vi.fn((name: string) =>
        name === "users"
          ? {
              find: () => ({
                toArray: async () => [
                  { clerkId: "actor", name: "Alex", preferredLanguage: "en" },
                  { clerkId: "recipient", name: "Sam", preferredLanguage: "en" },
                ],
              }),
            }
          : { insertMany },
      ),
    };
    await new NotificationsRepository(db as never).notifyMany([
      {
        kind: "group_invitation",
        groupId: "507f1f77bcf86cd799439012",
        groupName: "Catan club",
        recipientUserId: "recipient",
        actorUserId: "actor",
      },
      {
        kind: "match_invitation",
        matchId: "507f1f77bcf86cd799439011",
        matchName: "Catan",
        recipientUserId: "recipient",
        actorUserId: "actor",
      },
    ]);
    expect(insertMany.mock.calls[0]?.[0].map((item: { href: string }) => item.href)).toEqual([
      "/groups/507f1f77bcf86cd799439012",
      "/matches/507f1f77bcf86cd799439011",
    ]);
  });

  it("gives a committed Table invitation priority over only the same recipient's Event publication", async () => {
    const insertMany = vi.fn(async () => ({ insertedIds: {} }));
    const updateMany = vi.fn(async () => ({ modifiedCount: 1 }));
    const db = {
      collection: vi.fn((name: string) =>
        name === "users"
          ? {
              find: () => ({
                toArray: async () => [
                  { clerkId: "actor", name: "Alex", preferredLanguage: "en" },
                  { clerkId: "recipient", name: "Sam", preferredLanguage: "en" },
                ],
              }),
            }
          : { insertMany, updateMany },
      ),
    };
    const session = { id: "transaction" };
    await new NotificationsRepository(db as never, session as never).notify({
      kind: "table_invitation",
      actorUserId: "actor",
      recipientUserId: "recipient",
      resourceName: "Evening",
      resourceHref: "/events/event-id/tables/table-id",
      tableNumber: 1,
    });
    expect(updateMany).toHaveBeenCalledExactlyOnceWith(
      {
        kind: "event_group_published",
        readAt: { $exists: false },
        $or: [{ recipientUserId: "recipient", href: "/events/event-id" }],
      },
      { $set: { readAt: expect.any(Date) } },
      { session },
    );
  });

  it.each([undefined, { id: "transaction" }])(
    "bulk-deletes only the recipient inbox, preserving actor history and push subscriptions (%j)",
    async (session) => {
      const deleteMany = vi.fn(async () => ({ deletedCount: 27 }));
      const db = { collection: vi.fn(() => ({ deleteMany })) };
      const repository = new NotificationsRepository(db as never, session as never);
      await expect(repository.deleteAll("recipient")).resolves.toEqual({ deletedCount: 27 });
      expect(db.collection).toHaveBeenCalledExactlyOnceWith("notifications");
      expect(deleteMany).toHaveBeenCalledExactlyOnceWith(
        { recipientUserId: "recipient" },
        session ? { session } : {},
      );
    },
  );

  it("skips empty or unresolved event batches and bulk-inserts resolved events", async () => {
    const insertMany = vi.fn(async () => ({
      insertedIds: { 0: new ObjectId("0123456789abcdef01234567") },
    }));
    const find = vi.fn(() => ({
      toArray: vi.fn(async () => [
        { clerkId: "actor", name: "Alex", preferredLanguage: "en" },
        { clerkId: "recipient", name: "Sam", preferredLanguage: "it" },
      ]),
    }));
    const db = {
      collection: vi.fn((name: string) => (name === "users" ? { find } : { insertMany })),
    };
    const createdIds: ObjectId[] = [];
    const repository = new NotificationsRepository(db as never, undefined, createdIds);

    await expect(repository.notifyMany([])).resolves.toEqual([]);
    await expect(
      repository.notify({
        kind: "friend_request",
        recipientUserId: "recipient",
        actorUserId: "actor",
      }),
    ).resolves.toEqual(new ObjectId("0123456789abcdef01234567"));
    expect(insertMany).toHaveBeenCalledOnce();
    expect(createdIds).toEqual([new ObjectId("0123456789abcdef01234567")]);

    find.mockReturnValueOnce({ toArray: vi.fn(async () => []) });
    await expect(
      repository.notify({
        kind: "friend_request",
        recipientUserId: "missing",
        actorUserId: "actor",
      }),
    ).resolves.toBeNull();
    expect(insertMany).toHaveBeenCalledOnce();
  });
});
