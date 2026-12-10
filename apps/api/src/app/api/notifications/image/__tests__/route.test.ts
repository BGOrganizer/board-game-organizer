import type { NotificationImage } from "@board-game-organizer/schemas";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findOne: vi.fn(), read: vi.fn() }));
vi.mock("@/app/lib/db", () => ({
  COLLECTIONS: { NOTIFICATIONS: "notifications" },
  getDb: async () => ({
    collection: () => ({ findOne: mocks.findOne }),
  }),
}));
vi.mock("@/app/lib/notifications/notification-images", () => ({
  NotificationImages: class {
    read = mocks.read;
  },
}));

import { notificationPushImageUrl } from "@/app/lib/notifications/notification-image-token";
import { GET } from "../[resource]/route";

const seed = "11111111-1111-4111-8111-111111111111";
const id = "1234567890abcdefabcdefab";
const params = (resource = `${id}.png`) => ({ params: Promise.resolve({ resource }) });
const getImage = () => GET(new Request(notificationPushImageUrl(id) ?? ""), params());

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NOTIFICATION_IMAGE_ORIGIN", "https://api.test");
  vi.stubEnv("CLERK_SECRET_KEY", "scope-secret-for-test");
});
afterEach(() => vi.unstubAllEnvs());

it("rejects a forged request before looking up the database row", async () => {
  const url = new URL(notificationPushImageUrl(id) ?? "");
  const bare = await GET(new Request(url.origin + url.pathname), params());
  expect(bare.status).toBe(404);
  expect(bare.headers.get("cache-control")).toBe("private, no-store");
  const wrongExtension = await GET(new Request(url), params(id));
  expect(wrongExtension.status).toBe(404);
  expect(mocks.findOne).not.toHaveBeenCalled();
});

it("only returns a private, bounded raster from a currently authorized notification", async () => {
  const note = { recipientUserId: "recipient" };
  mocks.findOne.mockResolvedValue(note);
  mocks.read.mockResolvedValue({
    type: "artwork",
    variant: "events",
    seed,
  } satisfies NotificationImage);
  const response = await getImage();
  expect(mocks.read).toHaveBeenCalledWith(note);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
});

it("lets the device retrieve its chosen cover without proxying remote image bytes", async () => {
  mocks.findOne.mockResolvedValue({ recipientUserId: "recipient" });
  mocks.read.mockResolvedValue({ type: "game", url: "https://cover.test/game.png" });
  const response = await getImage();
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://cover.test/game.png");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
});

it("returns a text-only fallback when the notice or its authorized artwork no longer exists", async () => {
  mocks.findOne.mockResolvedValueOnce(null).mockResolvedValue({ recipientUserId: "recipient" });
  mocks.read
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ type: "person", name: "Ada" });
  expect((await getImage()).status).toBe(404);
  expect((await getImage()).status).toBe(404);
  expect((await getImage()).status).toBe(404);
  mocks.read.mockRejectedValueOnce(new Error("db is unavailable"));
  expect((await getImage()).status).toBe(404);
});
