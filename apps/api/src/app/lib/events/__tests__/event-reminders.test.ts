import type { TableRecord } from "@board-game-organizer/schemas";
import { ObjectId } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommunityError } from "../../community.error";

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  tables: vi.fn(),
  save: vi.fn(),
  audience: vi.fn(),
  findUsers: vi.fn(),
  candidates: vi.fn(),
  transaction: vi.fn(),
  access: vi.fn(),
  notify: vi.fn(),
  dispatch: vi.fn(),
}));
vi.mock("inngest", () => ({
  Inngest: class {
    createFunction(config: unknown, handler: unknown) {
      return { config, handler };
    }
  },
}));
vi.mock("../../db", () => ({
  COLLECTIONS: { EVENT_TABLES: "tables", USERS: "users" },
  getDb: () => ({ collection: () => ({ distinct: mocks.candidates }) }),
  withTransaction: mocks.transaction,
}));
vi.mock("../event-records.repository", () => ({
  EventRecordsRepository: class {
    lock = mocks.lock;
    allTables = mocks.tables;
    save = mocks.save;
  },
}));
vi.mock("../../community/record-services", () => ({
  recordServices: () => ({ events: { activityResource: mocks.access } }),
}));
vi.mock("../../notifications/notifications.repository", () => ({
  NotificationsRepository: class {
    notify = mocks.notify;
  },
}));
vi.mock("../../notifications/push", () => ({ dispatchNotifications: mocks.dispatch }));

import { firstConfirmedTables, sendEventReminders } from "../event-reminders";

const at = "2030-07-14T16:00:00.000Z";
const earlier = "2030-07-14T11:00:00.000Z";
const event = {
  id: "event",
  status: "CONFIRMED",
  adminUserId: "owner",
  name: "Meeting",
  confirmed: { locationId: "venue" },
  locations: [{ id: "venue", name: "Club" }],
  timeZone: "Europe/Rome",
  eventRemindersSent: ["prior"],
};
const table = (at: string, playerIds: string[], demonstratorUserId?: string) =>
  ({ confirmed: { startsAt: at, playerIds }, demonstratorUserId }) as TableRecord;
const worker = sendEventReminders as unknown as {
  handler: (input: {
    event: { ts: number };
    step: { run: <T>(name: string, execute: () => T) => Promise<T> };
  }) => Promise<unknown>;
};
const run = () =>
  worker.handler({
    event: { ts: Date.parse(at) - 24 * 60 * 60 * 1000 },
    step: { run: async (_name, execute) => execute() },
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("INNGEST_SIGNING_KEY", "fixture-signing-key");
  vi.stubEnv("INNGEST_ENV", "fixture-environment");
  vi.stubEnv("MONGODB_DB_NAME", "fixture-db");
  vi.stubEnv("INNGEST_EVENT_KEY", undefined);
  mocks.candidates.mockResolvedValue(["event"]);
  mocks.findUsers.mockReturnValue({ toArray: mocks.audience });
  mocks.transaction.mockImplementation((execute) =>
    execute({}, { collection: () => ({ find: mocks.findUsers }) }),
  );
  mocks.lock.mockResolvedValue(event);
  mocks.tables.mockResolvedValue([
    table(at, ["player", "prior", "removed", "guest:0000", "opens"]),
    table(earlier, ["opens"]),
    table(at, [], "demo"),
  ]);
  mocks.audience.mockResolvedValue([
    { clerkId: "player", eventReminders: false },
    { clerkId: "removed" },
    { clerkId: "demo" },
  ]);
  mocks.access.mockImplementation((id) => {
    if (id === "removed") throw new CommunityError(403, "GROUP_BANNED");
  });
  mocks.notify.mockResolvedValue(new ObjectId());
});

afterEach(() => vi.unstubAllEnvs());

describe("confirmed event reminders", () => {
  it("finds the first confirmed assignment and excludes guests", () => {
    expect([
      ...firstConfirmedTables([
        {} as TableRecord,
        table(at, ["player", "guest:1234"], "demo"),
        table(earlier, ["player"]),
        table(at, ["player"]),
      ]),
    ]).toEqual([
      ["player", earlier],
      ["demo", at],
    ]);
  });

  it("keeps a single delivery, including a demonstrator, within the permission boundary", async () => {
    await expect(run()).resolves.toEqual({ checked: 1 });
    expect(mocks.findUsers).toHaveBeenCalledWith(
      { clerkId: { $in: ["player", "removed", "demo"] } },
      { session: {}, projection: { clerkId: 1 } },
    );
    expect(mocks.notify.mock.calls.map(([row]) => row.recipientUserId)).toEqual(["player", "demo"]);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceHref: "/events/event",
        details: { schedule: { at, timeZone: "Europe/Rome", venue: "Club" } },
      }),
    );
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        eventRemindersSent: ["prior", "player", "demo"],
      }),
    );
    expect(mocks.dispatch).toHaveBeenCalledOnce();
  });

  it.each(["INNGEST_SIGNING_KEY", "INNGEST_ENV", "MONGODB_DB_NAME"])(
    "skips the reminder job if %s is missing",
    async (key) => {
      vi.stubEnv(key, undefined);
      await expect(run()).resolves.toEqual({ disabled: true });
      expect(mocks.candidates).not.toHaveBeenCalled();
    },
  );

  it("skips replanned or already delivered schedules", async () => {
    mocks.lock.mockResolvedValueOnce({ ...event, status: "PLANNING" });
    await run();
    mocks.lock.mockResolvedValueOnce({
      ...event,
      eventRemindersSent: ["prior", "player", "removed", "demo"],
    });
    await run();
    expect(mocks.audience).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it("uses the venue address when a name is missing and records only created notices", async () => {
    const { eventRemindersSent: _ledger, ...remaining } = event;
    mocks.lock.mockResolvedValue({
      ...remaining,
      locations: [{ id: "venue", address: "Via Roma 1" }],
    });
    mocks.notify.mockResolvedValueOnce(null);
    mocks.audience.mockResolvedValue([{ clerkId: "player" }, { clerkId: "demo" }]);
    await run();
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { schedule: { at, timeZone: "Europe/Rome", venue: "Via Roma 1" } },
      }),
    );
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ eventRemindersSent: ["demo"] }),
    );
  });

  it("does not commit or dispatch when the users in the candidate range lost access", async () => {
    mocks.audience.mockResolvedValue([{ clerkId: "player" }]);
    mocks.access.mockRejectedValueOnce(new CommunityError(404, "EVENT_NOT_FOUND"));
    await expect(run()).resolves.toEqual({ checked: 1 });
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it("propagates unexpected authorization errors without committing delivery", async () => {
    mocks.access.mockRejectedValue(new Error("Service error"));
    await expect(run()).rejects.toThrow("Service error");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
