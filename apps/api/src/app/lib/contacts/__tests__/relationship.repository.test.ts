import { beforeEach, describe, expect, it, vi } from "vitest";
import { RelationshipRepository } from "../relationship.repository";

function setup(rows: Record<string, Array<Record<string, unknown>>> = {}) {
  const collections = new Map<string, ReturnType<typeof makeCollection>>();
  function makeCollection(name: string) {
    const cursor = {
      sort: vi.fn(function sort() {
        return cursor;
      }),
      toArray: vi.fn(async () => rows[name] ?? []),
    };
    return {
      countDocuments: vi.fn(async () => 0),
      findOne: vi.fn(async () => null),
      findOneAndUpdate: vi.fn(async () => null),
      updateOne: vi.fn(async () => ({
        acknowledged: true,
        upsertedCount: 0,
        upsertedId: null as string | null,
      })),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      deleteMany: vi.fn(async () => ({ deletedCount: 2 })),
      find: vi.fn(() => cursor),
      cursor,
    };
  }
  const db = {
    collection: vi.fn((name: string) => {
      if (!collections.has(name)) collections.set(name, makeCollection(name));
      return collections.get(name);
    }),
  };
  return {
    db,
    col(name: string) {
      db.collection(name);
      const collection = collections.get(name);
      if (!collection) throw new Error(`Missing mock collection: ${name}`);
      return collection;
    },
  };
}

describe("RelationshipRepository", () => {
  beforeEach(() => vi.clearAllMocks());

  it("checks synchronized users with and without a session", async () => {
    const fake = setup();
    fake.col("users").countDocuments.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const session = { id: "session" };
    await expect(
      new RelationshipRepository(fake.db as never, session as never).userExists("a"),
    ).resolves.toBe(true);
    await expect(new RelationshipRepository(fake.db as never).userExists("b")).resolves.toBe(false);
    expect(fake.col("users").countDocuments).toHaveBeenNthCalledWith(
      1,
      { clerkId: "a" },
      { session },
    );
  });

  it("creates idempotent follows and removes them", async () => {
    const fake = setup();
    const repo = new RelationshipRepository(fake.db as never);
    await repo.follow("a", "b");
    await repo.unfollow("a", "b");
    expect(fake.col("follows").updateOne).toHaveBeenCalledWith(
      { fromUserId: "a", toUserId: "b" },
      { $setOnInsert: expect.objectContaining({ fromUserId: "a", toUserId: "b" }) },
      { upsert: true },
    );
    expect(fake.col("follows").deleteOne).toHaveBeenCalledWith(
      { fromUserId: "a", toUserId: "b" },
      {},
    );
  });

  it("records only a newly created follower using its actual receipt id", async () => {
    const fake = setup();
    fake.col("follows").updateOne.mockResolvedValueOnce({
      acknowledged: true,
      upsertedCount: 1,
      upsertedId: "follow-receipt",
    });
    const repo = new RelationshipRepository(fake.db as never);
    await repo.follow("a", "b");
    await repo.follow("a", "b");
    expect(fake.col("profileActivities").updateOne).toHaveBeenCalledOnce();
    expect(fake.col("profileActivities").updateOne).toHaveBeenCalledWith(
      { userId: "b", source: "follow:follow-receipt", kind: "follower" },
      expect.objectContaining({ $setOnInsert: expect.objectContaining({ otherUserId: "a" }) }),
      { upsert: true },
    );
  });
  it("fails closed when a friendship write has no canonical receipt", async () => {
    const fake = setup();
    await expect(
      new RelationshipRepository(fake.db as never).becomeFriends("a", "b"),
    ).rejects.toThrow("Friendship receipt missing");
    expect(fake.col("profileActivities").updateOne).not.toHaveBeenCalled();
  });
  it("finds, creates, responds to, and deletes friend requests", async () => {
    const fake = setup();
    const repo = new RelationshipRepository(fake.db as never);
    await repo.findFriendRequest("a", "b");
    await repo.setFriendRequest("a", "b", "pending");
    await repo.setFriendRequest("a", "b", "accepted");
    await repo.deleteFriendRequest("a", "b", "pending");
    await repo.deleteFriendRequest("a", "b");
    await repo.clearFriendRequests("a", "b");

    expect(fake.col("friendRequests").findOne).toHaveBeenCalledWith(
      { fromUserId: "a", toUserId: "b" },
      {},
    );
    expect(fake.col("friendRequests").findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { fromUserId: "a", toUserId: "b" },
      expect.objectContaining({ $unset: { respondedAt: "" } }),
      expect.objectContaining({ upsert: true }),
    );
    expect(fake.col("friendRequests").findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { fromUserId: "a", toUserId: "b" },
      expect.objectContaining({
        $set: expect.objectContaining({ status: "accepted", respondedAt: expect.any(Date) }),
      }),
      expect.objectContaining({ upsert: true }),
    );
    expect(fake.col("friendRequests").deleteOne).toHaveBeenNthCalledWith(
      1,
      { fromUserId: "a", toUserId: "b", status: "pending" },
      {},
    );
    expect(fake.col("friendRequests").deleteOne).toHaveBeenNthCalledWith(
      2,
      { fromUserId: "a", toUserId: "b" },
      {},
    );
    expect(fake.col("friendRequests").deleteMany).toHaveBeenCalled();
  });

  it("creates and removes friendship records while preserving follows on unfriend", async () => {
    const fake = setup();
    const repo = new RelationshipRepository(fake.db as never);
    const calls: string[] = [];
    vi.spyOn(repo, "setFriendRequest").mockImplementation(async (from, to) => {
      calls.push(`request:${from}:${to}`);
      return { _id: "friendship-receipt", updatedAt: new Date(), respondedAt: new Date() } as never;
    });
    vi.spyOn(repo, "follow").mockImplementation(async (from, to) => {
      calls.push(`follow:${from}:${to}`);
      return {} as never;
    });

    await expect(repo.becomeFriends("a", "b")).resolves.toBe(true);
    await repo.unfriend("a", "b");
    expect(calls).toEqual(["request:a:b", "request:b:a", "follow:a:b", "follow:b:a"]);
    expect(fake.col("profileActivities").updateOne).toHaveBeenCalledTimes(2);
    vi.spyOn(repo, "isFriend").mockResolvedValue(true);
    await expect(repo.becomeFriends("a", "b")).resolves.toBe(false);
    expect(repo.setFriendRequest).toHaveBeenCalledTimes(2); // Preserve the accepted epoch on duplicate claims.
    expect(fake.col("profileActivities").updateOne).toHaveBeenCalledTimes(2);
    expect(fake.col("friendRequests").deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ status: "accepted" }),
      {},
    );
  });

  it("detects complete and incomplete friendships", async () => {
    const fake = setup();
    fake.col("friendRequests").countDocuments.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    const repo = new RelationshipRepository(fake.db as never);
    await expect(repo.isFriend("a", "b")).resolves.toBe(true);
    await expect(repo.isFriend("a", "b")).resolves.toBe(false);
  });

  it("takes existing user locks sequentially in stable order before friendship decisions", async () => {
    const fake = setup();
    const session = { id: "session" };
    const repo = new RelationshipRepository(fake.db as never, session as never);
    vi.spyOn(repo, "isFriend").mockImplementation(async () => {
      expect(fake.col("users").updateOne).toHaveBeenNthCalledWith(
        1,
        { clerkId: "a" },
        { $inc: { "community.uploadLock": 1 } },
        { session },
      );
      expect(fake.col("users").updateOne).toHaveBeenNthCalledWith(
        2,
        { clerkId: "z" },
        { $inc: { "community.uploadLock": 1 } },
        { session },
      );
      return true;
    });
    await repo.becomeFriends("z", "a");
    expect(fake.col("friendRequests").findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("creates, finds, removes, and detects blocks", async () => {
    const fake = setup();
    fake.col("blocks").countDocuments.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const repo = new RelationshipRepository(fake.db as never);
    await repo.findBlock("a", "b");
    await repo.block("a", "b");
    await repo.unblock("a", "b");
    await expect(repo.isBlocked("a", "b")).resolves.toBe(true);
    await expect(repo.isBlocked("a", "b")).resolves.toBe(false);
    expect(fake.col("blocks").updateOne).toHaveBeenCalledWith(
      { fromUserId: "a", toUserId: "b" },
      { $setOnInsert: expect.objectContaining({ fromUserId: "a", toUserId: "b" }) },
      { upsert: true },
    );
  });

  it("deletes every social edge for a removed user", async () => {
    const fake = setup();
    await new RelationshipRepository(fake.db as never).deleteAllForUser("a");
    const filter = { $or: [{ fromUserId: "a" }, { toUserId: "a" }] };
    expect(fake.col("follows").deleteMany).toHaveBeenCalledWith(filter, {});
    expect(fake.col("friendRequests").deleteMany).toHaveBeenCalledWith(filter, {});
    expect(fake.col("blocks").deleteMany).toHaveBeenCalledWith(filter, {});
  });

  it("returns both directions of blocked user ids", async () => {
    const fake = setup({
      blocks: [
        { fromUserId: "a", toUserId: "b" },
        { fromUserId: "c", toUserId: "a" },
      ],
    });
    await expect(
      new RelationshipRepository(fake.db as never).getBlockedUserIds("a"),
    ).resolves.toEqual(["b", "c"]);
  });

  it("lists following and followers with excluded users", async () => {
    const fake = setup();
    const repo = new RelationshipRepository(fake.db as never);
    await repo.listFollowing("a", ["x"]);
    await repo.listFollowers("a");
    expect(fake.col("follows").find).toHaveBeenNthCalledWith(
      1,
      { fromUserId: "a", toUserId: { $nin: ["x"] } },
      { projection: { _id: 0 } },
    );
    expect(fake.col("follows").find).toHaveBeenNthCalledWith(
      2,
      { toUserId: "a", fromUserId: { $nin: [] } },
      { projection: { _id: 0 } },
    );
  });

  it("derives unique friends only from accepted pairs", async () => {
    const fake = setup({
      friendRequests: [
        { fromUserId: "a", toUserId: "b", status: "accepted" },
        { fromUserId: "b", toUserId: "a", status: "accepted" },
        { fromUserId: "a", toUserId: "c", status: "accepted" },
        { fromUserId: "a", toUserId: "hidden", status: "accepted" },
        { fromUserId: "hidden", toUserId: "a", status: "accepted" },
        { fromUserId: "a", toUserId: "a", status: "accepted" },
      ],
    });
    const rows = await new RelationshipRepository(fake.db as never).listFriends("a", ["hidden"]);
    expect(rows).toEqual([{ fromUserId: "a", toUserId: "b", status: "accepted" }]);
  });

  it("returns bounded viewer-relative member state with both friendship and block directions", async () => {
    const fake = setup({
      follows: [
        { fromUserId: "viewer", toUserId: "a" },
        { fromUserId: "a", toUserId: "viewer" },
      ],
      friendRequests: [
        { fromUserId: "viewer", toUserId: "a", status: "accepted" },
        { fromUserId: "a", toUserId: "viewer", status: "accepted" },
        { fromUserId: "b", toUserId: "viewer", status: "pending" },
        { fromUserId: "viewer", toUserId: "c", status: "pending" },
        { fromUserId: "viewer", toUserId: "d", status: "accepted" },
        { fromUserId: "e", toUserId: "viewer", status: "accepted" },
        { fromUserId: "f", toUserId: "viewer", status: "pending" },
        { fromUserId: "viewer", toUserId: "g", status: "pending" },
      ],
      blocks: [
        { fromUserId: "viewer", toUserId: "f" },
        { fromUserId: "g", toUserId: "viewer" },
      ],
    });
    const session = { id: "member-session" };
    const repo = new RelationshipRepository(fake.db as never, session as never);
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const states = await repo.memberStates("viewer", ids);
    expect(states.get("a")).toMatchObject({
      isFollowing: true,
      isFollower: true,
      isFriend: true,
      blockedByMe: false,
    });
    expect(states.get("b")?.friendRequest).toBe("incoming");
    expect(states.get("c")?.friendRequest).toBe("outgoing");
    for (const id of ["d", "e", "h"])
      expect(states.get(id)).toMatchObject({ isFriend: false, friendRequest: undefined });
    expect(states.get("f")).toMatchObject({ blockedByMe: true, friendRequest: undefined });
    expect(states.get("g")).toMatchObject({ blockedByMe: false, friendRequest: undefined });
    expect(states.get("g")).not.toHaveProperty("blockedMe");
    for (const name of ["follows", "friendRequests", "blocks"])
      expect(fake.col(name).find).toHaveBeenCalledWith(
        {
          $or: [
            { fromUserId: "viewer", toUserId: { $in: ids } },
            { toUserId: "viewer", fromUserId: { $in: ids } },
          ],
        },
        { session },
      );
    expect(fake.col("follows").cursor.toArray.mock.invocationCallOrder[0]).toBeLessThan(
      fake.col("friendRequests").find.mock.invocationCallOrder[0],
    );
    expect(fake.col("friendRequests").cursor.toArray.mock.invocationCallOrder[0]).toBeLessThan(
      fake.col("blocks").find.mock.invocationCallOrder[0],
    );
    expect(await repo.memberStates("viewer", [])).toEqual(new Map());
  });

  it("lists incoming, outgoing, and blocked relationships newest first", async () => {
    const fake = setup();
    const repo = new RelationshipRepository(fake.db as never);
    await repo.listIncomingFriendRequests("a", ["x"]);
    await repo.listOutgoingFriendRequests("a");
    await repo.listBlocked("a");
    expect(fake.col("friendRequests").find).toHaveBeenNthCalledWith(
      1,
      { toUserId: "a", fromUserId: { $nin: ["x"] }, status: "pending" },
      { projection: { _id: 0 } },
    );
    expect(fake.col("friendRequests").find).toHaveBeenNthCalledWith(
      2,
      { fromUserId: "a", toUserId: { $nin: [] }, status: "pending" },
      { projection: { _id: 0 } },
    );
    expect(fake.col("blocks").find).toHaveBeenCalledWith(
      { fromUserId: "a" },
      { projection: { _id: 0 } },
    );
    expect(fake.col("friendRequests").cursor.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(fake.col("blocks").cursor.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });
});
