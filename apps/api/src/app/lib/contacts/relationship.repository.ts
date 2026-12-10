import type {
  Block,
  Follow,
  FriendRequest,
  FriendRequestStatus,
  User,
} from "@board-game-organizer/schemas";
import type { ClientSession, Db } from "mongodb";
import { COLLECTIONS } from "@/app/lib/db";
import { ProfileActivitiesRepository } from "../profile/profile-activities.repository";
import { UsersRepository } from "../users/users.repository";

export interface RelationshipEdge {
  fromUserId: string;
  toUserId: string;
  status?: FriendRequestStatus;
  createdAt?: Date;
  updatedAt?: Date;
  respondedAt?: Date;
}

/** MongoDB operations for follows, friend requests, friendships, and blocks. */
export class RelationshipRepository {
  constructor(
    private db: Db,
    private session?: ClientSession,
  ) {}

  private get opts() {
    return this.session ? { session: this.session } : {};
  }

  private async lockPair(a: string, b: string) {
    const users = new UsersRepository(this.db, this.session);
    // Existing user locks serialize cross-Group friendship/consent changes in one session.
    for (const userId of [...new Set([a, b])].sort()) await users.lock(userId);
  }

  async userExists(userId: string): Promise<boolean> {
    return (
      (await this.db
        .collection<User>(COLLECTIONS.USERS)
        .countDocuments({ clerkId: userId }, this.opts)) > 0
    );
  }

  async follow(fromUserId: string, toUserId: string) {
    const createdAt = new Date();
    const result = await this.db
      .collection<Follow>(COLLECTIONS.FOLLOWS)
      .updateOne(
        { fromUserId, toUserId },
        { $setOnInsert: { fromUserId, toUserId, createdAt } },
        { upsert: true, ...this.opts },
      );
    if (result.upsertedCount)
      await new ProfileActivitiesRepository(this.db, this.session).record({
        source: `follow:${result.upsertedId}`,
        userId: toUserId,
        otherUserId: fromUserId,
        kind: "follower",
        occurredAt: createdAt.toISOString(),
      });
    return result;
  }

  unfollow(fromUserId: string, toUserId: string) {
    return this.db
      .collection<Follow>(COLLECTIONS.FOLLOWS)
      .deleteOne({ fromUserId, toUserId }, this.opts);
  }

  findFriendRequest(fromUserId: string, toUserId: string) {
    return this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .findOne({ fromUserId, toUserId }, this.opts);
  }

  async setFriendRequest(fromUserId: string, toUserId: string, status: FriendRequestStatus) {
    await this.lockPair(fromUserId, toUserId);
    const now = new Date();
    return this.db.collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS).findOneAndUpdate(
      { fromUserId, toUserId },
      {
        $set: {
          fromUserId,
          toUserId,
          status,
          updatedAt: now,
          ...(status === "pending" ? {} : { respondedAt: now }),
        },
        ...(status === "pending" ? { $unset: { respondedAt: "" } } : {}),
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, returnDocument: "after", ...this.opts },
    );
  }

  deleteFriendRequest(fromUserId: string, toUserId: string, status?: FriendRequestStatus) {
    return this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .deleteOne({ fromUserId, toUserId, ...(status ? { status } : {}) }, this.opts);
  }

  clearFriendRequests(a: string, b: string) {
    return this.db.collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS).deleteMany(
      {
        $or: [
          { fromUserId: a, toUserId: b },
          { fromUserId: b, toUserId: a },
        ],
      },
      this.opts,
    );
  }

  async becomeFriends(a: string, b: string) {
    await this.lockPair(a, b);
    const existing = await this.isFriend(a, b);
    // Preserve the accepted epoch on idempotent claims; Community cutoffs must not move.
    let source: string | undefined;
    if (!existing) {
      // MongoDB sessions cannot run concurrent operations.
      const request = await this.setFriendRequest(a, b, "accepted");
      if (!request) throw new Error("Friendship receipt missing");
      source = `friendship:${request._id}`;
      await this.setFriendRequest(b, a, "accepted");
    }
    await this.follow(a, b);
    await this.follow(b, a);
    if (source) {
      const activities = new ProfileActivitiesRepository(this.db, this.session),
        occurredAt = new Date().toISOString();
      for (const [userId, otherUserId] of [
        [a, b],
        [b, a],
      ])
        await activities.record({
          source,
          userId,
          otherUserId,
          kind: "friendship",
          occurredAt,
        });
    }
    return !existing;
  }

  async unfriend(a: string, b: string) {
    await this.lockPair(a, b);
    return this.db.collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS).deleteMany(
      {
        status: "accepted",
        $or: [
          { fromUserId: a, toUserId: b },
          { fromUserId: b, toUserId: a },
        ],
      },
      this.opts,
    );
  }

  async isFriend(a: string, b: string): Promise<boolean> {
    const count = await this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .countDocuments(
        {
          status: "accepted",
          $or: [
            { fromUserId: a, toUserId: b },
            { fromUserId: b, toUserId: a },
          ],
        },
        this.opts,
      );
    return count >= 2;
  }

  findBlock(fromUserId: string, toUserId: string) {
    return this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .findOne({ fromUserId, toUserId }, this.opts);
  }

  async block(fromUserId: string, toUserId: string) {
    await this.lockPair(fromUserId, toUserId);
    const createdAt = new Date();
    return this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .updateOne(
        { fromUserId, toUserId },
        { $setOnInsert: { fromUserId, toUserId, createdAt } },
        { upsert: true, ...this.opts },
      );
  }

  unblock(fromUserId: string, toUserId: string) {
    return this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .deleteOne({ fromUserId, toUserId }, this.opts);
  }

  async isBlocked(a: string, b: string): Promise<boolean> {
    const count = await this.db.collection<Block>(COLLECTIONS.BLOCKS).countDocuments(
      {
        $or: [
          { fromUserId: a, toUserId: b },
          { fromUserId: b, toUserId: a },
        ],
      },
      this.opts,
    );
    return count > 0;
  }

  async getBlockedUserIds(userId: string): Promise<string[]> {
    const rows = await this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .find({ $or: [{ fromUserId: userId }, { toUserId: userId }] }, this.opts)
      .toArray();
    return rows.map((row) => (row.fromUserId === userId ? row.toUserId : row.fromUserId));
  }

  async deleteAllForUser(userId: string) {
    const eitherDirection = { $or: [{ fromUserId: userId }, { toUserId: userId }] };
    await this.db.collection<Follow>(COLLECTIONS.FOLLOWS).deleteMany(eitherDirection, this.opts);
    await this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .deleteMany(eitherDirection, this.opts);
    await this.db.collection<Block>(COLLECTIONS.BLOCKS).deleteMany(eitherDirection, this.opts);
  }

  listFollowing(userId: string, excludedUserIds: string[] = []) {
    return this.db
      .collection<Follow>(COLLECTIONS.FOLLOWS)
      .find(
        { fromUserId: userId, toUserId: { $nin: excludedUserIds } },
        { projection: { _id: 0 }, ...this.opts },
      )
      .toArray();
  }

  listFollowers(userId: string, excludedUserIds: string[] = []) {
    return this.db
      .collection<Follow>(COLLECTIONS.FOLLOWS)
      .find(
        { toUserId: userId, fromUserId: { $nin: excludedUserIds } },
        { projection: { _id: 0 }, ...this.opts },
      )
      .toArray();
  }

  async listFriends(userId: string, excludedUserIds: string[] = []): Promise<RelationshipEdge[]> {
    const rows = await this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .find(
        {
          status: "accepted",
          $or: [{ fromUserId: userId }, { toUserId: userId }],
        },
        { projection: { _id: 0 }, ...this.opts },
      )
      .toArray();
    const excluded = new Set(excludedUserIds);
    const directions = new Map<string, number>();
    for (const row of rows) {
      const otherId = row.fromUserId === userId ? row.toUserId : row.fromUserId;
      if (otherId === userId || excluded.has(otherId)) continue;
      const direction = row.fromUserId === userId ? 1 : 2;
      directions.set(otherId, (directions.get(otherId) ?? 0) | direction);
    }
    return [...directions]
      .filter(([, direction]) => direction === 3)
      .map(([toUserId]) => ({ fromUserId: userId, toUserId, status: "accepted" }));
  }

  listIncomingFriendRequests(userId: string, excludedUserIds: string[] = []) {
    return this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .find(
        { toUserId: userId, fromUserId: { $nin: excludedUserIds }, status: "pending" },
        { projection: { _id: 0 }, ...this.opts },
      )
      .sort({ createdAt: -1 })
      .toArray();
  }

  listOutgoingFriendRequests(userId: string, excludedUserIds: string[] = []) {
    return this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .find(
        { fromUserId: userId, toUserId: { $nin: excludedUserIds }, status: "pending" },
        { projection: { _id: 0 }, ...this.opts },
      )
      .sort({ createdAt: -1 })
      .toArray();
  }

  /** Viewer state for one bounded member page, independent of loaded social-list pages. */
  async memberStates(userId: string, ids: string[]) {
    const filter = {
      $or: [
        { fromUserId: userId, toUserId: { $in: ids } },
        { toUserId: userId, fromUserId: { $in: ids } },
      ],
    };
    // Sequential: these reads may share a transaction session.
    const follows = await this.db
      .collection<Follow>(COLLECTIONS.FOLLOWS)
      .find(filter, this.opts)
      .toArray();
    const requests = await this.db
      .collection<FriendRequest>(COLLECTIONS.FRIEND_REQUESTS)
      .find(filter, this.opts)
      .toArray();
    const blocks = await this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .find(filter, this.opts)
      .toArray();
    return new Map(
      ids.map((id) => {
        const outgoing = requests.find((row) => row.fromUserId === userId && row.toUserId === id);
        const incoming = requests.find((row) => row.toUserId === userId && row.fromUserId === id);
        const blockedByMe = blocks.some((row) => row.fromUserId === userId && row.toUserId === id);
        const blockedMe = blocks.some((row) => row.toUserId === userId && row.fromUserId === id);
        return [
          id,
          {
            isFollowing: follows.some((row) => row.fromUserId === userId && row.toUserId === id),
            isFollower: follows.some((row) => row.toUserId === userId && row.fromUserId === id),
            isFriend:
              !blockedByMe &&
              !blockedMe &&
              outgoing?.status === "accepted" &&
              incoming?.status === "accepted",
            blockedByMe,
            friendRequest:
              blockedByMe || blockedMe
                ? undefined
                : incoming?.status === "pending"
                  ? ("incoming" as const)
                  : outgoing?.status === "pending"
                    ? ("outgoing" as const)
                    : undefined,
          },
        ];
      }),
    );
  }

  listBlocked(userId: string) {
    return this.db
      .collection<Block>(COLLECTIONS.BLOCKS)
      .find({ fromUserId: userId }, { projection: { _id: 0 }, ...this.opts })
      .sort({ createdAt: -1 })
      .toArray();
  }
}
