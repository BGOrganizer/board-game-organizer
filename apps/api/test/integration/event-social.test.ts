import { randomUUID } from "node:crypto";
import {
  EVENT_WALL_COMMENT_INTERVAL_MS,
  EVENT_WALL_EVENT_PHOTOS,
  type EventRecord,
  type GroupRecord,
  type TableRecord,
  type TableRegistration,
} from "@board-game-organizer/schemas";
import { type ClientSession, type Db, MongoClient, ObjectId } from "mongodb";
import sharp from "sharp";
import { type StartedTestContainer, Wait } from "testcontainers";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { recordServices } from "../../src/app/lib/community/record-services";
import { RelationshipRepository } from "../../src/app/lib/contacts/relationship.repository";
import { COLLECTIONS } from "../../src/app/lib/db";
import {
  EventSocialRepository,
  type StoredWallPhoto,
} from "../../src/app/lib/events/event-social.repository";
import {
  eventWallStorageConfigured,
  prepareWallPhoto,
} from "../../src/app/lib/events/event-wall-storage";
import { migrate } from "../../src/app/lib/migrate";
import { UsersRepository } from "../../src/app/lib/users/users.repository";
import { mongodbContainer } from "../../testing/mongodb-container";

let container: StartedTestContainer;
let client: MongoClient;
let db: Db;
let sequence = 0;
const owner = "owner";
const moderator = "group_mod";
const member = "member";
const demo = "demo";
const pending = "pending";
const stranger = "visitor";
const fixedAt = "2030-07-14T16:00:00.000Z";
const eventId = randomUUID();
const tableId = randomUUID();
const groupId = randomUUID();
const location = {
  id: randomUUID(),
  name: "Club",
  address: "Via Roma 1",
  longitude: 12.5,
  latitude: 41.9,
};
const day = { id: randomUUID(), day: "2030-07-14" };

async function transact<T>(
  operation: (social: ReturnType<typeof recordServices>["eventSocial"]) => Promise<T>,
) {
  const session: ClientSession = client.startSession();
  try {
    return await session.withTransaction(() => operation(recordServices(db, session).eventSocial));
  } finally {
    await session.endSession();
  }
}

async function setup(status: EventRecord["status"] = "PLANNING", group = false) {
  const event: EventRecord = {
    id: eventId,
    groupId: group ? groupId : null,
    adminUserId: owner,
    status,
    name: "Meetup",
    timeZone: "Europe/Rome",
    startTime: "18:00",
    dates: [day],
    locations: [location],
    createdAt: fixedAt,
    updatedAt: fixedAt,
    version: 1,
    planningGeneration: 1,
    nextPriority: 1,
    nextTableOrder: 2,
    ...(status !== "PLANNING"
      ? { confirmed: { dateId: day.id, locationId: location.id, at: fixedAt } }
      : {}),
  };
  if (group) {
    await db.collection<GroupRecord>(COLLECTIONS.GROUPS).insertOne({
      id: groupId,
      adminUserId: owner,
      type: "PRIVATE",
      approved: { name: "Game Club" },
      reservedNames: ["game club"],
      version: 1,
      createdAt: fixedAt,
      updatedAt: fixedAt,
    });
    for (const userId of [member, demo, moderator, pending, stranger]) {
      await db.collection(COLLECTIONS.GROUP_MEMBERSHIPS).insertOne({
        id: randomUUID(),
        groupId,
        userId,
        kind: "INVITATION",
        status: "ACCEPTED",
        role: userId === moderator ? "MODERATOR" : "MEMBER",
        createdAt: fixedAt,
        updatedAt: fixedAt,
        version: 1,
      });
    }
  }
  await db.collection<EventRecord>(COLLECTIONS.EVENTS).insertOne(event);
  const table: TableRecord = {
    id: tableId,
    eventId,
    order: 1,
    minPlayers: 2,
    maxPlayers: 4,
    games: [{ gameId: 1 }],
    rankingEnabled: false,
    demonstratorUserId: demo,
    createdAt: fixedAt,
    updatedAt: fixedAt,
    ...(status !== "PLANNING"
      ? {
          confirmed: {
            gameId: 1,
            playerIds: [member, owner],
            startsAt: fixedAt,
            endsAt: "2030-07-14T17:00:00.000Z",
          },
        }
      : {}),
  };
  await db.collection<TableRecord>(COLLECTIONS.EVENT_TABLES).insertOne(table);
  for (const [userId, registrationStatus] of [
    [member, "ACCEPTED"],
    [pending, "PENDING"],
  ] as const) {
    await db.collection<TableRegistration>(COLLECTIONS.TABLE_REGISTRATIONS).insertOne({
      id: randomUUID(),
      eventId,
      tableId,
      userId,
      status: registrationStatus,
      kind: "INVITATION",
      version: 1,
      createdAt: fixedAt,
      updatedAt: fixedAt,
      priorityAt: fixedAt,
      sequence: 1,
      gameVotes: {},
    });
  }
  return recordServices(db).eventSocial;
}

beforeAll(async () => {
  container = await mongodbContainer(undefined, { replicaSet: true })
    .withExposedPorts(27017)
    .withWaitStrategy(Wait.forLogMessage(/Waiting for connections/))
    .start();
  const uri = `mongodb://${container.getHost()}:${container.getMappedPort(27017)}/?directConnection=true`;
  const bootstrap = new MongoClient(uri);
  try {
    await bootstrap.connect();
    await bootstrap.db("admin").command({
      replSetInitiate: { _id: "rs0", members: [{ _id: 0, host: "localhost:27017" }] },
    });
  } finally {
    await bootstrap.close();
  }
  client = new MongoClient(`${uri}&replicaSet=rs0`);
  await client.connect();
  for (let attempt = 0; attempt < 60; attempt++) {
    if ((await client.db("admin").command({ hello: 1 })).isWritablePrimary) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("MongoDB replica set did not elect a primary");
}, 240_000);

afterAll(async () => {
  await client?.close();
  await container?.stop();
});

beforeEach(async () => {
  db = client.db(`event-social-${sequence++}`);
  await migrate(db);
  const users = new UsersRepository(db);
  for (const id of [owner, moderator, member, demo, pending, stranger]) {
    await users.upsertFromClerk({
      id,
      username: id,
      email: `${id}@example.test`,
      name: id,
      preferredLanguage: "en",
    });
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("authorizes accepted participants and demonstrators in planning without exposing the wall or pending invitations", async () => {
  const service = await setup();
  const planning = {
    canChat: true,
    canReadWall: false,
    canPost: false,
    unreadChat: false,
    photoUploadsAvailable: false,
  };
  for (const [actor, role] of [
    [owner, "admin"],
    [member, "participant"],
    [demo, "demonstrator"],
  ] as const)
    await expect(service.access(eventId, actor)).resolves.toEqual({ ...planning, role });
  await expect(service.access(eventId, pending)).resolves.toMatchObject({
    canChat: false,
    canReadWall: false,
  });
  await expect(service.posts(eventId, owner, { limit: 1 })).rejects.toMatchObject({ status: 403 });
  await expect(service.chat(eventId, pending, { limit: 1 })).rejects.toMatchObject({ status: 403 });
  await expect(service.access(eventId, stranger)).rejects.toMatchObject({ status: 404 });
  await db.collection(COLLECTIONS.TABLE_REGISTRATIONS).deleteOne({ userId: member });
  await expect(service.access(eventId, member)).rejects.toMatchObject({ status: 404 });
});

it("serializes concurrent messages, reads only through a shown item and filters blocked participants", async () => {
  const social = await setup("PLANNING", true);
  const clientId = randomUUID();
  await expect(social.chat(eventId, member, { limit: 1 })).resolves.toEqual({
    items: [],
    nextCursor: null,
  });
  const first = await transact((service) =>
    service.sendMessage(eventId, owner, { clientId, text: "Ready?" }),
  );
  const two = await Promise.all(
    [member, demo].map((actor) =>
      transact((service) =>
        service.sendMessage(eventId, actor, { clientId: randomUUID(), text: actor }),
      ),
    ),
  );
  await expect(
    transact((service) => service.sendMessage(eventId, owner, { clientId, text: "Ready?" })),
  ).resolves.toEqual(first);
  await expect(
    transact((service) => service.sendMessage(eventId, owner, { clientId, text: "Changed" })),
  ).rejects.toMatchObject({ status: 409 });

  const last = await social.chat(eventId, owner, { limit: 1 });
  expect(two.map(({ id }) => id)).toContain(last.items[0]?.id);
  expect(last.nextCursor).toBe(last.items[0]?.id);
  const older = await social.chat(eventId, owner, { limit: 5, before: last.nextCursor ?? "" });
  expect(older.items[0]).toEqual(first);
  expect(older.nextCursor).toBeNull();
  const following = await social.chat(eventId, owner, { limit: 1, after: first.id });
  expect(following.items).toEqual(older.items.slice(1));
  expect(following.nextCursor).toBe(following.items[0]?.id);

  expect((await social.access(eventId, member)).unreadChat).toBe(true);
  await expect(transact((service) => service.readChat(eventId, member, first.id))).resolves.toEqual(
    {
      throughId: first.id,
      unreadChat: true,
    },
  );
  expect((await social.access(eventId, member)).unreadChat).toBe(true);
  await transact((service) => service.readChat(eventId, member, last.items[0]?.id ?? ""));
  await expect(transact((service) => service.readChat(eventId, member, first.id))).resolves.toEqual(
    {
      throughId: first.id,
      unreadChat: false,
    },
  );
  expect((await social.access(eventId, member)).unreadChat).toBe(false);
  await expect(social.chat(eventId, member, { limit: 2, before: "a" })).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    social.chat(eventId, member, { limit: 2, before: "0".repeat(24) }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    transact((service) => service.readChat(eventId, member, "0".repeat(24))),
  ).rejects.toMatchObject({ status: 404 });

  await new RelationshipRepository(db).block(member, demo);
  const filtered = await social.chat(eventId, member, { limit: 3 });
  expect(filtered.items.map((row) => row.author.id)).toEqual([owner, member]);
  expect(filtered.nextCursor).toBeNull();
  expect((await social.access(eventId, stranger)).canChat).toBe(false);

  const repeated = new Date();
  for (let i = 0; i < 29; i++) {
    await db.collection(COLLECTIONS.EVENT_CHAT_MESSAGES).insertOne({
      eventId,
      sequence: 100 + i,
      authorId: owner,
      clientId: randomUUID(),
      text: "existing",
      createdAt: repeated.toISOString(),
    });
  }
  await expect(
    transact((service) =>
      service.sendMessage(eventId, owner, {
        clientId: randomUUID(),
        text: "Over limit",
      }),
    ),
  ).rejects.toMatchObject({ status: 429 });
});

it("publishes caption-only wall posts without storage for authorized managers", async () => {
  const social = await setup("CONFIRMED", true);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  vi.stubEnv("BLOB_STORE_ID", "");
  const payload = { caption: "Our first game", photoIds: [] };
  await expect(
    transact((service) => service.publish(eventId, member, payload)),
  ).rejects.toMatchObject({ status: 403 });
  const post = await transact((service) => service.publish(eventId, moderator, payload));
  expect(post).toMatchObject({ caption: payload.caption, photos: [], author: { id: moderator } });
  await expect(social.posts(eventId, member, { limit: 1 })).resolves.toEqual({
    items: [post],
    nextCursor: null,
  });
});

it("serializes comments from the same user on a post and accepts the next one after two seconds", async () => {
  const social = await setup("CONFIRMED", true);
  const post = await transact((service) =>
    service.publish(eventId, moderator, { caption: "Our first game", photoIds: [] }),
  );
  const now = Date.now();
  vi.setSystemTime(now);
  const send = (text: string) =>
    transact((service) => service.comment(eventId, member, post.id, text));
  const results = await Promise.allSettled([send("First draft"), send("Concurrent draft")]);
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  expect(results.filter(({ status }) => status === "rejected")).toMatchObject([
    { reason: { code: "EVENT_WALL_COMMENT_RATE_LIMIT", status: 429 } },
  ]);
  vi.setSystemTime(now + EVENT_WALL_COMMENT_INTERVAL_MS - 1);
  await expect(send("Too early")).rejects.toMatchObject({ status: 429 });
  vi.setSystemTime(now + EVENT_WALL_COMMENT_INTERVAL_MS);
  await expect(send("A second comment")).resolves.toMatchObject({ text: "A second comment" });
  const comments = await social.comments(eventId, owner, post.id, { limit: 3 });
  expect(comments.items).toHaveLength(2);
});

it("limits wall media to its event and owner, handles publish retries, aggregates visible responses and deletes the post", async () => {
  const social = await setup("CONFIRMED", true);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  vi.stubEnv("BLOB_STORE_ID", "");
  expect((await social.access(eventId, moderator)).canPost).toBe(true);
  expect((await social.access(eventId, member)).canReadWall).toBe(true);
  expect((await social.access(eventId, stranger)).canReadWall).toBe(false);
  expect((await social.access(eventId, moderator)).photoUploadsAvailable).toBe(false);
  await expect(social.checkUpload(eventId, moderator)).rejects.toMatchObject({ status: 503 });
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token");
  expect(eventWallStorageConfigured()).toBe(true);
  expect((await social.access(eventId, moderator)).photoUploadsAvailable).toBe(true);
  await expect(social.checkUpload(eventId, moderator)).resolves.toBeUndefined();
  await expect(
    transact((service) => service.reservePhoto(eventId, member, { width: 400, height: 300 })),
  ).rejects.toMatchObject({ status: 403 });
  const photo = await transact((service) =>
    service.reservePhoto(eventId, moderator, { width: 400, height: 300 }),
  );
  const input = { caption: "Our table", photoIds: [photo._id.toHexString()] };
  await expect(
    transact((service) => service.publish(eventId, moderator, input)),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    transact((service) => service.completeUpload(eventId, moderator, photo)),
  ).resolves.toEqual({
    id: photo._id.toHexString(),
    width: 400,
    height: 300,
  });
  await expect(social.publicationPaths(eventId, moderator, input.photoIds)).resolves.toEqual([
    photo.paths.full,
    photo.paths.thumbnail,
  ]);
  await expect(social.photoPath(eventId, member, input.photoIds[0], "full")).rejects.toMatchObject({
    status: 404,
  });
  await expect(transact((service) => service.publish(eventId, owner, input))).rejects.toMatchObject(
    { status: 409 },
  );
  const post = await transact((service) => service.publish(eventId, moderator, input));
  await expect(transact((service) => service.publish(eventId, moderator, input))).resolves.toEqual(
    post,
  );
  await expect(
    transact((service) => service.publish(eventId, moderator, { ...input, caption: "Edited" })),
  ).rejects.toMatchObject({ status: 409 });
  await expect(social.publicationPaths(eventId, moderator, input.photoIds)).resolves.toEqual([]);
  await expect(social.photoPath(eventId, member, input.photoIds[0], "thumbnail")).resolves.toBe(
    photo.paths.thumbnail,
  );
  await expect(
    social.photoPath(eventId, stranger, input.photoIds[0], "full"),
  ).rejects.toMatchObject({ status: 403 });

  const comment = await transact((service) => service.comment(eventId, member, post.id, "Thanks!"));
  await transact((service) => service.comment(eventId, demo, post.id, "Great time!"));
  await expect(social.comments(eventId, owner, post.id, { limit: 1 })).resolves.toEqual({
    items: [comment],
    nextCursor: comment.id,
  });
  await expect(
    social.comments(eventId, owner, post.id, { limit: 1, cursor: comment.id }),
  ).resolves.toMatchObject({ items: [{ text: "Great time!" }], nextCursor: null });
  for (const emoji of ["like", "love", null] as const) {
    const reacted = await transact((service) => service.react(eventId, member, post.id, emoji));
    expect(reacted.viewerReaction).toEqual(emoji);
    expect(reacted.reactions).toEqual({
      like: Number(emoji === "like"),
      love: Number(emoji === "love"),
      celebrate: 0,
      trophy: 0,
    });
  }
  await transact((service) => service.react(eventId, demo, post.id, "celebrate"));
  await new RelationshipRepository(db).block(member, demo);
  await expect(social.posts(eventId, member, { limit: 5 })).resolves.toMatchObject({
    nextCursor: null,
    items: [{ id: post.id, commentCount: 1, reactions: { celebrate: 0 } }],
  });
  await expect(social.posts(eventId, member, { limit: 1, cursor: post.id })).resolves.toEqual({
    items: [],
    nextCursor: null,
  });
  await expect(
    transact((service) => service.deletePost(eventId, member, post.id)),
  ).rejects.toMatchObject({ status: 403 });
  await expect(transact((service) => service.deletePost(eventId, owner, post.id))).resolves.toEqual(
    { deleted: true },
  );
  await expect(social.comments(eventId, owner, post.id, { limit: 2 })).rejects.toMatchObject({
    status: 404,
  });
  await expect(social.photoPath(eventId, member, input.photoIds[0], "full")).rejects.toMatchObject({
    status: 404,
  });
  await expect(social.posts(eventId, member, { limit: 5 })).resolves.toEqual({
    items: [],
    nextCursor: null,
  });
});

it("uses the cleanup index and atomically claims expired photos without removing attached or active reservations", async () => {
  const social = await setup("CONFIRMED");
  const repository = new EventSocialRepository(db);
  const photos = db.collection<StoredWallPhoto>(COLLECTIONS.EVENT_WALL_PHOTOS);
  await expect(
    recordServices(db).events.activityResource(demo, eventId, undefined, true),
  ).resolves.toEqual({ name: "Meetup", href: `/events/${eventId}` });
  expect(await photos.indexes()).toContainEqual(
    expect.objectContaining({ key: { expiresAt: 1, _id: 1 } }),
  );
  expect((await photos.indexes()).find(({ key }) => key.expiresAt === 1)).not.toHaveProperty(
    "expireAfterSeconds",
  );

  const now = new Date();
  const sweepAt = new Date(now.getTime() + 60_000);
  const retryAt = new Date(now.getTime() + 120_000);
  const first = await transact((service) =>
    service.reservePhoto(eventId, owner, { width: 400, height: 300 }),
  );
  const attaching = await transact((service) =>
    service.reservePhoto(eventId, owner, { width: 400, height: 300 }),
  );
  const foreign = {
    ...first,
    _id: new ObjectId(),
    eventId: randomUUID(),
    expiresAt: new Date(now.getTime() - 120_000),
  };
  await repository.insertPhoto(foreign);
  await repository.updatePhotos(eventId, [first._id], {
    $set: { ready: true, expiresAt: new Date(now.getTime() - 60_000) },
  });
  await repository.updatePhotos(eventId, [attaching._id], {
    $set: { ready: true, expiresAt: sweepAt },
  });

  expect((await repository.expiredPhotos(sweepAt, 1)).map(({ _id }) => _id)).toEqual([foreign._id]);
  const [expired, staleScan] = await repository.expiredPhotos(sweepAt, 20, eventId);
  expect(expired?._id).toEqual(first._id);
  expect(staleScan?._id).toEqual(attaching._id);
  await expect(
    social.publicationPaths(eventId, owner, [first._id.toHexString()]),
  ).rejects.toMatchObject({ code: "EVENT_WALL_PHOTO_UNAVAILABLE", status: 409 });
  const attached = await transact((service) =>
    service.publish(eventId, owner, {
      caption: "Keep this photo",
      photoIds: [attaching._id.toHexString()],
    }),
  );

  await expect(repository.claimExpiredPhoto(staleScan, retryAt)).resolves.toBe(false);
  await expect(repository.claimExpiredPhoto(expired, retryAt)).resolves.toBe(true);
  await expect(repository.claimExpiredPhoto(expired, retryAt)).resolves.toBe(false);
  expect(await repository.photo(eventId, expired._id)).toBeNull();
  expect(await repository.expiredPhotos(sweepAt, 20, eventId)).toEqual([]);
  expect((await repository.expiredPhotos(retryAt, 20, eventId)).map(({ _id }) => _id)).toEqual([
    expired._id,
  ]);

  await repository.removePhoto(eventId, expired._id);
  await repository.removePhoto(eventId, attaching._id);
  expect(await photos.findOne({ _id: expired._id })).toBeNull();
  expect(await photos.findOne({ _id: attaching._id })).toMatchObject({
    postId: new ObjectId(attached.id),
  });
  await expect(
    social.photoPath(eventId, member, attaching._id.toHexString(), "full"),
  ).resolves.toBe(attaching.paths.full);
});

it("limits media and comments and projects reactions separately for each post", async () => {
  const social = await setup("TERMINATED", true);
  const makePost = async (actor: string, caption: string) => {
    const photo = await transact((service) =>
      service.reservePhoto(eventId, actor, { width: 100, height: 100 }),
    );
    const { id } = await transact((service) => service.completeUpload(eventId, actor, photo));
    return transact((service) => service.publish(eventId, actor, { caption, photoIds: [id] }));
  };
  const first = await makePost(owner, "First post");
  const second = await makePost(moderator, "Second post");
  await transact((service) => service.react(eventId, member, first.id, "love"));
  await transact((service) => service.react(eventId, demo, second.id, "trophy"));
  const projected = await social.posts(eventId, member, { limit: 2 });
  expect(
    projected.items.map(({ id, viewerReaction, reactions }) => [id, viewerReaction, reactions]),
  ).toEqual([
    [second.id, null, { like: 0, love: 0, celebrate: 0, trophy: 1 }],
    [first.id, "love", { like: 0, love: 1, celebrate: 0, trophy: 0 }],
  ]);
  const firstPage = await social.posts(eventId, member, { limit: 1 });
  expect(firstPage.nextCursor).toBe(second.id);
  await expect(
    social.posts(eventId, member, { limit: 1, cursor: firstPage.nextCursor ?? "" }),
  ).resolves.toMatchObject({ items: [{ id: first.id }], nextCursor: null });

  const createdAt = new Date(Date.now() - EVENT_WALL_COMMENT_INTERVAL_MS).toISOString();
  await db.collection(COLLECTIONS.EVENT_WALL_COMMENTS).insertMany(
    Array.from({ length: 30 }, () => ({
      eventId,
      postId: new ObjectId(first.id),
      authorId: member,
      role: "participant",
      createdAt,
      text: "Existing comment",
    })),
  );
  await expect(
    transact((service) => service.comment(eventId, member, first.id, "Another comment")),
  ).rejects.toMatchObject({ code: "EVENT_WALL_COMMENT_RATE_LIMIT", status: 429 });
  await db
    .collection(COLLECTIONS.EVENT_WALL_PHOTOS)
    .insertMany(
      Array.from({ length: EVENT_WALL_EVENT_PHOTOS - 2 }, () => ({ eventId, ownerId: owner })),
    );
  await expect(
    transact((service) => service.reservePhoto(eventId, owner, { width: 100, height: 100 })),
  ).rejects.toMatchObject({ code: "EVENT_WALL_PHOTO_LIMIT", status: 409 });

  await new RelationshipRepository(db).block(member, moderator);
  await expect(social.posts(eventId, member, { limit: 2 })).resolves.toMatchObject({
    items: [{ id: first.id }],
  });
  await expect(social.comments(eventId, member, second.id, { limit: 1 })).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    social.photoPath(eventId, member, second.photos[0].id, "thumbnail"),
  ).rejects.toMatchObject({ status: 404 });
});

it("loses access after a manager block or demotion and omits the username for a deleted author", async () => {
  const social = await setup("CONFIRMED", true);
  const message = await transact((service) =>
    service.sendMessage(eventId, demo, { clientId: randomUUID(), text: "Hello" }),
  );
  await db.collection(COLLECTIONS.USERS).deleteOne({ clerkId: demo });
  await expect(social.chat(eventId, member, { limit: 2 })).resolves.toMatchObject({
    items: [{ id: message.id, author: { id: demo, username: "", role: "demonstrator" } }],
  });

  const photo = await transact((service) =>
    service.reservePhoto(eventId, moderator, { width: 100, height: 100 }),
  );
  await db
    .collection(COLLECTIONS.GROUP_MEMBERSHIPS)
    .updateOne({ groupId, userId: moderator }, { $set: { role: "MEMBER" } });
  await expect(
    transact((service) => service.completeUpload(eventId, moderator, photo)),
  ).rejects.toMatchObject({
    code: "EVENT_SOCIAL_ACCESS_DENIED",
    status: 403,
  });
  await new RelationshipRepository(db).block(owner, member);
  await expect(social.access(eventId, member)).resolves.toMatchObject({
    canChat: false,
    canReadWall: false,
  });
  await expect(social.chat(eventId, member, { limit: 2 })).rejects.toMatchObject({
    code: "EVENT_SOCIAL_ACCESS_DENIED",
    status: 403,
  });
});

it("re-encodes photos independently from the storage provider and rejects malformed input", async () => {
  const large = await sharp({
    create: { width: 1700, height: 1000, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const image = await prepareWallPhoto(large.toString("base64"));
  expect(image.width).toBe(1560);
  expect((await sharp(image.thumbnail).metadata()).width).toBe(360);
  expect((await sharp(image.full).metadata()).exif).toBeUndefined();
  for (const base64 of [
    "",
    "not-base64",
    Buffer.from("not an image").toString("base64"),
    Buffer.alloc(2_000_001).toString("base64"),
  ]) {
    await expect(prepareWallPhoto(base64)).rejects.toMatchObject({ status: 400 });
  }
});
