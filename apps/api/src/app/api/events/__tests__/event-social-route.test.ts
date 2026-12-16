import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CommunityError } from "@/app/lib/community.error";

const test = vi.hoisted(() => ({
  auth: vi.fn(),
  ensure: vi.fn(),
  db: vi.fn(),
  transaction: vi.fn(),
  services: vi.fn(),
  after: vi.fn(),
  storageConfigured: vi.fn(),
  retain: vi.fn(),
  remove: vi.fn(),
  upload: vi.fn(),
  prepare: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: test.auth }));
vi.mock("@/app/lib/ensureCurrentUser", () => ({ ensureCurrentUser: test.ensure }));
vi.mock("@/app/lib/community/record-services", () => ({ recordServices: test.services }));
vi.mock("@/app/lib/db", () => ({
  getDb: test.db,
  withTransaction: test.transaction,
  COLLECTIONS: {
    EVENT_CHAT_MESSAGES: "messages",
    EVENT_CHAT_READS: "reads",
    EVENT_WALL_POSTS: "posts",
    EVENT_WALL_COMMENTS: "comments",
    EVENT_WALL_REACTIONS: "reactions",
    EVENT_WALL_PHOTOS: "photos",
  },
}));
vi.mock("@/app/lib/events/event-wall-storage", () => ({
  eventWallStorageConfigured: test.storageConfigured,
  retainWallPhotos: test.retain,
  deleteWallPhotos: test.remove,
  uploadWallPhoto: test.upload,
  prepareWallPhoto: test.prepare,
  getWallPhoto: test.get,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: test.after,
}));

import * as chatRead from "../[eventId]/social/chat/read/route";
import * as chat from "../[eventId]/social/chat/route";
import * as photo from "../[eventId]/social/photos/[photoId]/route";
import * as photoUpload from "../[eventId]/social/photos/route";
import * as comments from "../[eventId]/social/posts/[postId]/comments/route";
import * as reaction from "../[eventId]/social/posts/[postId]/reaction/route";
import * as post from "../[eventId]/social/posts/[postId]/route";
import * as posts from "../[eventId]/social/posts/route";
import * as capabilities from "../[eventId]/social/route";

const eventId = "11111111-1111-4111-8111-111111111111";
const itemId = "f0123456789abcdef0123456";
const context = { params: Promise.resolve({ eventId, postId: itemId, photoId: itemId }) };
const actor = "user_fixture";
const request = (method: string, query = "", value?: unknown) =>
  new Request(`https://api.example.test/api/events/${eventId}/social${query}`, {
    method,
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
const photoPath = { full: "full", thumbnail: "thumb" };
const stored = { _id: itemId, eventId, paths: photoPath };
const expired = [
  { ...stored, _id: "a" },
  { ...stored, _id: "b" },
];
const dimensions = { width: 400, height: 300 };
const receipt = { ok: true };
const mocks = {
  access: vi.fn(),
  chat: vi.fn(),
  sendMessage: vi.fn(),
  readChat: vi.fn(),
  posts: vi.fn(),
  publicationPaths: vi.fn(),
  publish: vi.fn(),
  comments: vi.fn(),
  comment: vi.fn(),
  react: vi.fn(),
  deletePost: vi.fn(),
  photoPath: vi.fn(),
  checkUpload: vi.fn(),
  reservePhoto: vi.fn(),
  completeUpload: vi.fn(),
};
const col = {
  find: vi.fn(() => ({ sort: () => ({ limit: () => ({ toArray: async () => expired }) }) })),
  updateOne: vi.fn(),
  deleteOne: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  test.auth.mockResolvedValue({ userId: actor });
  test.db.mockResolvedValue({ collection: () => col });
  col.updateOne.mockResolvedValue({ modifiedCount: 1 });
  col.find.mockImplementation(() => ({
    sort: () => ({ limit: () => ({ toArray: async () => expired }) }),
  }));
  test.transaction.mockImplementation((fn) => fn("session", "db"));
  test.services.mockReturnValue({ eventSocial: mocks });
  test.prepare.mockResolvedValue(dimensions);
  test.storageConfigured.mockReturnValue(true);
  for (const mock of Object.values(mocks)) mock.mockResolvedValue(receipt);
  mocks.publicationPaths.mockResolvedValue(["full", "thumb"]);
  mocks.photoPath.mockResolvedValue("thumb");
  mocks.reservePhoto.mockResolvedValue(stored);
});

afterEach(() => vi.restoreAllMocks());

it.each([
  [capabilities.GET, "access", "GET", "", undefined, 200, []],
  [chat.GET, "chat", "GET", "?limit=1", undefined, 200, [{ limit: 1 }]],
  [
    chat.POST,
    "sendMessage",
    "POST",
    "",
    { text: "hello", clientId: eventId },
    201,
    [{ text: "hello", clientId: eventId }],
  ],
  [chatRead.PATCH, "readChat", "PATCH", "", { throughId: itemId }, 200, [itemId]],
  [posts.GET, "posts", "GET", "?limit=1", undefined, 200, [{ limit: 1 }]],
  [comments.GET, "comments", "GET", "?limit=1", undefined, 200, [itemId, { limit: 1 }]],
  [comments.POST, "comment", "POST", "", { text: "great" }, 201, [itemId, "great"]],
  [reaction.PUT, "react", "PUT", "", { emoji: "love" }, 200, [itemId, "love"]],
  [post.DELETE, "deletePost", "DELETE", "", undefined, 200, [itemId]],
] as const)(
  "validates input, dispatches the authenticated operation and signals private caching",
  async (handler, service, method, query, body, status, args) => {
    const response = await handler(request(method, query, body), context);
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(receipt);
    expect(mocks[service]).toHaveBeenCalledExactlyOnceWith(eventId, actor, ...args);
  },
);

it("rejects unauthorized and malformed social requests before touching the database write boundary", async () => {
  test.auth.mockResolvedValueOnce({ userId: null });
  await expect(capabilities.GET(request("GET"), context)).resolves.toHaveProperty("status", 401);
  test.auth.mockResolvedValueOnce({ userId: null });
  await expect(photo.GET(request("GET"), context)).resolves.toHaveProperty("status", 401);
  expect(test.transaction).not.toHaveBeenCalled();
  await expect(
    chat.POST(request("POST", "", { text: "  ", clientId: eventId }), context),
  ).resolves.toHaveProperty("status", 400);
  await expect(
    reaction.PUT(request("PUT", "", { emoji: "unsupported" }), context),
  ).resolves.toHaveProperty("status", 400);
  await expect(
    chat.GET(request("GET", `?before=${itemId}&after=${itemId}`), context),
  ).resolves.toHaveProperty("status", 400);
  await expect(post.DELETE(request("DELETE", "?unknown=1"), context)).resolves.toHaveProperty(
    "status",
    400,
  );
  expect(test.after).not.toHaveBeenCalled();
  expect(mocks.sendMessage).not.toHaveBeenCalled();
  expect(mocks.react).not.toHaveBeenCalled();
  expect(mocks.chat).not.toHaveBeenCalled();
});

it("promotes photo bytes outside the retriable transaction before committing a post", async () => {
  const payload = { caption: "About the event", photoIds: [itemId] };
  const submit = () => posts.POST(request("POST", "", payload), context);
  expect((await submit()).status).toBe(201);
  expect(mocks.publicationPaths).toHaveBeenCalledExactlyOnceWith(eventId, actor, [itemId]);
  expect(test.retain).toHaveBeenCalledExactlyOnceWith(["full", "thumb"]);
  expect(mocks.publish).toHaveBeenCalledExactlyOnceWith(eventId, actor, payload);
  expect(test.retain.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.publish.mock.invocationCallOrder[0],
  );
  test.retain.mockRejectedValueOnce(new Error("provider unavailable"));
  await expect(submit()).resolves.toHaveProperty("status", 503);
  expect(mocks.publish).toHaveBeenCalledTimes(1);
  mocks.publicationPaths.mockResolvedValueOnce([]);
  await expect(submit()).resolves.toHaveProperty("status", 201);
  expect(test.retain).toHaveBeenCalledTimes(2);
});

it("publishes a caption through the authorized write transaction without photo storage", async () => {
  test.storageConfigured.mockReturnValue(false);
  const submit = (body: { caption: string; photoIds?: string[] }) =>
    posts.POST(request("POST", "", body), context);
  await expect(submit({ caption: "   " })).resolves.toHaveProperty("status", 400);
  expect(test.transaction).not.toHaveBeenCalled();
  const response = await submit({ caption: " Our first game " });
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(mocks.publish).toHaveBeenCalledExactlyOnceWith(eventId, actor, {
    caption: "Our first game",
    photoIds: [],
  });
  mocks.publish.mockRejectedValueOnce(new CommunityError(403, "EVENT_SOCIAL_ACCESS_DENIED"));
  await expect(submit({ caption: " Not authorized ", photoIds: [] })).resolves.toHaveProperty(
    "status",
    403,
  );
  expect(mocks.publicationPaths).not.toHaveBeenCalled();
  expect(test.retain).not.toHaveBeenCalled();
});

it("authorizes a binary photo before reading provider storage and exposes only the safe stream", async () => {
  test.get.mockResolvedValueOnce(new Blob(["photo"]).stream());
  const response = await photo.GET(request("GET", "?size=thumbnail"), context);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await response.text()).toBe("photo");
  expect(mocks.photoPath).toHaveBeenCalledExactlyOnceWith(eventId, actor, itemId, "thumbnail");
  expect(test.get).toHaveBeenCalledExactlyOnceWith("thumb");
  mocks.photoPath.mockRejectedValueOnce(new CommunityError(403, "EVENT_SOCIAL_ACCESS_DENIED"));
  await expect(photo.GET(request("GET"), context)).resolves.toHaveProperty("status", 403);
  expect(test.get).toHaveBeenCalledTimes(1);
});

it("retains failed cleanup records, stages new media outside the write transaction, and rechecks authorization before completion", async () => {
  test.remove.mockRejectedValueOnce(new Error("temporary provider failure"));
  const body = { base64: "aW1n" };
  const create = () => photoUpload.POST(request("POST", "", body), context);
  await expect(create()).resolves.toHaveProperty("status", 201);
  expect(mocks.checkUpload).toHaveBeenCalledExactlyOnceWith(eventId, actor);
  expect(test.prepare).toHaveBeenCalledExactlyOnceWith(body.base64);
  expect(col.deleteOne).toHaveBeenCalledExactlyOnceWith(
    { eventId, _id: "b", postId: { $exists: false } },
    { session: undefined },
  );
  expect(mocks.reservePhoto).toHaveBeenCalledExactlyOnceWith(eventId, actor, dimensions);
  expect(test.upload).toHaveBeenCalledExactlyOnceWith(photoPath, dimensions);
  expect(mocks.completeUpload).toHaveBeenCalledExactlyOnceWith(eventId, actor, stored);
  mocks.completeUpload.mockRejectedValueOnce(new CommunityError(403, "EVENT_SOCIAL_ACCESS_DENIED"));
  test.storageConfigured.mockReturnValueOnce(false);
  await expect(create()).resolves.toHaveProperty("status", 403);
  expect(col.deleteOne).toHaveBeenLastCalledWith(
    { eventId, _id: itemId, postId: { $exists: false } },
    { session: undefined },
  );
  test.storageConfigured.mockReturnValueOnce(false);
  test.upload.mockRejectedValueOnce(new Error("provider upload failed"));
  test.remove.mockRejectedValueOnce(new Error("provider delete failed"));
  await expect(create()).resolves.toHaveProperty("status", 503);
  test.ensure.mockRejectedValueOnce(new Error("profile sync failed"));
  await expect(create()).resolves.toHaveProperty("status", 500);
});
