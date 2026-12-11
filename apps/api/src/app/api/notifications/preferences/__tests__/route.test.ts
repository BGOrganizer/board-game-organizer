import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getDb: vi.fn(),
  ensureCurrentUser: vi.fn(),
  collection: vi.fn(),
  findOne: vi.fn(),
  updateOne: vi.fn(),
}));

vi.mock("@/app/lib/mcp/actor", () => ({ bgoAuth: mocks.auth }));
vi.mock("@/app/lib/ensureCurrentUser", () => ({ ensureCurrentUser: mocks.ensureCurrentUser }));
vi.mock("@/app/lib/db", () => ({ COLLECTIONS: { USERS: "users" }, getDb: mocks.getDb }));

import { GET, OPTIONS, PATCH } from "../route";

const url = "https://api.example.test/api/notifications/preferences";
const origin = "https://bgo-branch.vercel.app";
const db = { collection: mocks.collection };
const request = (method: "GET" | "PATCH" | "OPTIONS", body?: string) =>
  new Request(url, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json" },
    body,
  });

describe("notification preferences controller", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user_viewer" });
    mocks.getDb.mockResolvedValue(db);
    mocks.collection.mockReturnValue({ findOne: mocks.findOne, updateOne: mocks.updateOne });
    mocks.findOne.mockResolvedValue(null);
    mocks.ensureCurrentUser.mockResolvedValue(undefined);
  });

  it("uses the shared cross-origin preflight without consulting private data", () => {
    const response = OPTIONS(request("OPTIONS"));
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("PATCH");
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("requires authentication on both handlers without consulting the database", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    for (const response of [
      await GET(request("GET")),
      await PATCH(request("PATCH", '{"eventReminders":true}')),
    ]) {
      expect(response.status).toBe(401);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await response.json()).toEqual({ error: "Unauthorized" });
    }
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.ensureCurrentUser).not.toHaveBeenCalled();
  });

  it.each([
    [null, false],
    [{}, false],
    [{ eventReminders: false }, false],
    [{ eventReminders: true, email: "private@example.test" }, true],
  ] as const)(
    "reads the owned preference with an opt-out default for %j",
    async (stored, value) => {
      mocks.findOne.mockResolvedValue(stored);
      const response = await GET(request("GET"));
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(await response.json()).toEqual({ eventReminders: value });
      expect(mocks.collection).toHaveBeenCalledExactlyOnceWith("users");
      expect(mocks.findOne).toHaveBeenCalledExactlyOnceWith(
        { clerkId: "user_viewer" },
        { projection: { _id: 0, eventReminders: 1 } },
      );
      expect(mocks.ensureCurrentUser).not.toHaveBeenCalled();
      expect(mocks.updateOne).not.toHaveBeenCalled();
    },
  );

  it.each([
    undefined,
    "{",
    "null",
    "{}",
    '{"eventReminders":"true"}',
    '{"eventReminders":true,"clerkId":"user_other"}',
  ])("rejects an invalid or over-scoped body %j", async (body) => {
    const response = await PATCH(request("PATCH", body));
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Invalid body" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.ensureCurrentUser).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "updates only the authenticated user's reminder opt-in to %s",
    async (eventReminders) => {
      const preference = { eventReminders };
      const response = await PATCH(request("PATCH", JSON.stringify(preference)));
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(await response.json()).toEqual(preference);
      expect(mocks.ensureCurrentUser).toHaveBeenCalledExactlyOnceWith("user_viewer", db);
      expect(mocks.updateOne).toHaveBeenCalledExactlyOnceWith(
        { clerkId: "user_viewer" },
        { $set: preference },
      );
      expect(mocks.ensureCurrentUser.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.updateOne.mock.invocationCallOrder[0],
      );
      expect(mocks.findOne).not.toHaveBeenCalled();
    },
  );
});
