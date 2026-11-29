import { randomUUID } from "node:crypto";
import type {
  BggAccount,
  BggAccountResponse,
  BggCollectionGame,
  BggCollectionQuery,
  BggCollectionResponse,
  BggIdentity,
  BoardGame,
} from "@board-game-organizer/schemas";
import type { ClientSession, Db, Document, Filter } from "mongodb";
import { z } from "zod";
import { CommunityError } from "@/app/lib/community.error";
import { COLLECTIONS } from "@/app/lib/db";
import { gameThumbnail, hydrateGames } from "./bgg";
import { parseBggCollection } from "./bgg-collection";
import { bggGameSortDirection, bggNumericAfter, bggNumericSortKeys } from "./bgg-game-sort";

const cursorFields = {
  snapshot: z.string(),
  gameId: z.number().int().positive(),
  scope: z.string(),
};
const collectionCursor = z.union([
  z.strictObject({ ...cursorFields, name: z.string().min(1).max(1000) }),
  z.strictObject({ ...cursorFields, value: z.number().nullable() }),
]);

export class BggAccountRepository {
  constructor(private db: Db) {}

  private get accounts() {
    return this.db.collection<BggAccount>(COLLECTIONS.BGG_ACCOUNTS);
  }

  private get collection() {
    return this.db.collection<BggCollectionGame>(COLLECTIONS.BGG_COLLECTION_GAMES);
  }

  async get(userId: string): Promise<BggAccountResponse> {
    const account = await this.accounts.findOne({ userId });
    return {
      ...(account?.lastAttempt
        ? {
            lastAttempt: {
              status: account.lastAttempt.status,
              at: account.lastAttempt.at.toISOString(),
            },
          }
        : {}),
      active: account?.active
        ? { ...account.active, syncedAt: account.active.syncedAt.toISOString() }
        : null,
      pending: account?.pending
        ? {
            id: account.pending.id,
            username: account.pending.username,
            avatarUrl: account.pending.avatarUrl,
            status: account.pending.status,
            error: account.pending.error ?? null,
            nextAttemptAt: account.pending.nextAttemptAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  async stage(userId: string, identity: BggIdentity) {
    const snapshot = randomUUID();
    const previous = await this.accounts.findOneAndUpdate(
      { userId },
      {
        $set: {
          pending: { ...identity, snapshot, status: "syncing" as const, attempts: 0 },
          lastAttempt: { status: "syncing", at: new Date() },
        },
        $setOnInsert: { userId },
      },
      { upsert: true, returnDocument: "before" },
    );
    if (previous?.pending)
      await this.collection.deleteMany({ userId, snapshot: previous.pending.snapshot });
    return snapshot;
  }

  async pending(userId: string) {
    return (await this.accounts.findOne({ userId }))?.pending ?? null;
  }

  async claim(userId: string, snapshot: string) {
    return this.accounts.findOneAndUpdate(
      {
        userId,
        "pending.snapshot": snapshot,
        "pending.status": "syncing",
        $or: [
          { "pending.leaseUntil": { $exists: false } },
          { "pending.leaseUntil": { $lte: new Date() } },
        ],
      },
      { $set: { "pending.leaseUntil": new Date(Date.now() + 120_000) } },
      { returnDocument: "after" },
    );
  }

  async queued(userId: string, snapshot: string, waitMs: number) {
    const pending = await this.pending(userId);
    if (!pending || pending.snapshot !== snapshot) return;
    if (pending.attempts >= 8) return this.failed(userId, snapshot);
    await this.accounts.updateOne(
      { userId, "pending.snapshot": snapshot, "pending.status": "syncing" },
      {
        $set: { "pending.nextAttemptAt": new Date(Date.now() + waitMs) },
        $inc: { "pending.attempts": 1 },
        $unset: { "pending.leaseUntil": "" },
      },
    );
  }

  async failed(userId: string, snapshot: string) {
    await this.accounts.updateOne(
      { userId, "pending.snapshot": snapshot },
      { $unset: { pending: "" }, $set: { lastAttempt: { status: "error", at: new Date() } } },
    );
    const current = await this.accounts.findOne({ userId }, { projection: { active: 1 } });
    if (current?.active?.snapshot !== snapshot)
      await this.collection.deleteMany({ userId, snapshot });
  }

  async restart(userId: string, snapshot: string) {
    return this.accounts.updateOne(
      { userId, "pending.snapshot": snapshot, "pending.status": "failed" },
      {
        $set: { "pending.status": "syncing", "pending.attempts": 0 },
        $unset: { "pending.error": "", "pending.nextAttemptAt": "", "pending.leaseUntil": "" },
      },
    );
  }

  async publish(
    userId: string,
    snapshot: string,
    identity: BggIdentity,
    games: Omit<BggCollectionGame, "_id">[],
  ) {
    if ((await this.pending(userId))?.snapshot !== snapshot) return;
    const catalog = this.db.collection<BoardGame>(COLLECTIONS.BOARD_GAMES);
    const source = [...new Map(games.map((game) => [game.gameId, game])).values()];
    const counts = { withoutExpansions: 0, withExpansions: source.length, wishlist: 0 };
    for (let i = 0; i < source.length; i += 250) {
      const chunk = source.slice(i, i + 250);
      const known = await catalog
        .find(
          { id: { $in: chunk.map((game) => game.gameId) } },
          { projection: { id: 1, isExpansion: 1, image: 1 } },
        )
        .toArray();
      const expansions = new Set(known.filter((game) => game.isExpansion).map((game) => game.id));
      const covers = new Map(known.map((game) => [game.id, game.image]));
      const stored = chunk.map((game) => ({
        ...game,
        userId,
        snapshot,
        isExpansion: Boolean(
          game.isExpansion || game.subtype === "boardgameexpansion" || expansions.has(game.gameId),
        ),
      }));
      const visible = stored.filter((game) => !game.isExpansion);
      counts.withoutExpansions += visible.length;
      counts.wishlist += stored.filter((game) => game.wishlist).length;
      if (visible.length) {
        await catalog.bulkWrite(
          visible.map((game) => ({
            updateOne: {
              filter: { id: game.gameId },
              update: {
                $setOnInsert: {
                  id: game.gameId,
                  name: game.name,
                  yearPublished: game.year,
                  ...(!game.imageUrl || covers.get(game.gameId) ? { image: game.imageUrl } : {}),
                  isExpansion: false,
                },
                ...(game.imageUrl && !covers.get(game.gameId)
                  ? { $set: { image: game.imageUrl } }
                  : {}),
              },
              upsert: true,
            },
          })),
        );
      }
      await this.collection.bulkWrite(
        stored.map((game) => ({
          updateOne: {
            filter: { userId, snapshot, gameId: game.gameId },
            update: { $set: game },
            upsert: true,
          },
        })),
      );
    }
    const updated = await this.accounts.updateOne(
      { userId, "pending.snapshot": snapshot, "pending.status": "syncing" },
      {
        $set: {
          active: { ...identity, snapshot, syncedAt: new Date(), counts },
          lastAttempt: { status: "success", at: new Date() },
        },
        $unset: { pending: "" },
      },
    );
    if (updated.modifiedCount === 0) {
      const current = await this.accounts.findOne({ userId }, { projection: { active: 1 } });
      if (current?.active?.snapshot !== snapshot)
        await this.collection.deleteMany({ userId, snapshot });
      return;
    }
    await this.collection.deleteMany({ userId, snapshot: { $ne: snapshot } });
  }

  async unlink(userId: string, session: ClientSession) {
    await this.accounts.deleteOne({ userId }, { session });
    await this.collection.deleteMany({ userId }, { session });
  }

  async page(
    userId: string,
    input: BggCollectionQuery,
    viewerId = userId,
  ): Promise<BggCollectionResponse> {
    const account = await this.get(userId);
    if (!account.active) throw new CommunityError(404, "BGG_COLLECTION_UNAVAILABLE");
    if (account.active.snapshot !== input.snapshot)
      throw new CommunityError(409, "BGG_COLLECTION_CHANGED");
    const sort = input.sort ?? "name";
    const direction = bggGameSortDirection(input.direction);
    const scope = JSON.stringify([
      userId,
      viewerId,
      input.query,
      input.types ?? "all",
      input.wishlist ?? "false",
      input.commonSnapshot ?? null,
      ...(sort !== "name" || direction !== 1 ? [sort, direction] : []),
    ]);
    if (
      input.commonSnapshot &&
      (await this.get(viewerId)).active?.snapshot !== input.commonSnapshot
    )
      throw new CommunityError(409, "BGG_COLLECTION_CHANGED");
    let cursor: z.infer<typeof collectionCursor> | undefined;
    if (input.cursor) {
      try {
        cursor = collectionCursor.parse(
          JSON.parse(Buffer.from(input.cursor, "base64url").toString()),
        );
      } catch {
        throw new CommunityError(400, "INVALID_CURSOR");
      }
      if (cursor.snapshot !== input.snapshot)
        throw new CommunityError(409, "BGG_COLLECTION_CHANGED");
      if (cursor.scope !== scope || "name" in cursor !== (sort === "name"))
        throw new CommunityError(400, "INVALID_CURSOR");
    }
    const escaped = input.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const conditions: Filter<BggCollectionGame>[] = [{ userId, snapshot: input.snapshot }];
    if (escaped) conditions.push({ name: { $regex: escaped, $options: "i" } });
    if (input.wishlist !== "true" && input.types === "games")
      conditions.push({ isExpansion: { $ne: true }, subtype: { $ne: "boardgameexpansion" } });
    if (input.wishlist !== "true" && input.types === "expansions")
      conditions.push({ $or: [{ isExpansion: true }, { subtype: "boardgameexpansion" }] });
    if (input.wishlist !== "true" && input.types === "none") conditions.push({ gameId: -1 });
    if (input.wishlist === "true")
      conditions.push({
        $or: [
          { wishlist: true },
          {
            wishlist: { $exists: false },
            xml: { $regex: '<status\\b[^>]*\\bwishlist\\s*=\\s*["\u0027]1["\u0027]' },
          },
        ],
      });
    const comparison = direction === 1 ? "$gt" : "$lt";
    if (cursor && "name" in cursor)
      conditions.push({
        $or: [
          { name: { [comparison]: cursor.name } },
          { name: cursor.name, gameId: { [comparison]: cursor.gameId } },
        ],
      });
    const match = { $and: conditions };
    const nameOrder = { name: direction, gameId: direction } as const;
    const pipeline: Document[] = [{ $match: match }];
    if (input.commonSnapshot)
      pipeline.push(
        {
          $lookup: {
            from: COLLECTIONS.BGG_COLLECTION_GAMES,
            let: { gameId: "$gameId" },
            pipeline: [
              {
                $match: {
                  userId: viewerId,
                  snapshot: input.commonSnapshot,
                  $expr: { $eq: ["$gameId", "$$gameId"] },
                },
              },
              { $limit: 1 },
              { $project: { _id: 1 } },
            ],
            as: "commonGame",
          },
        },
        { $match: { "commonGame.0": { $exists: true } } },
        { $unset: "commonGame" },
      );
    if (sort === "name") pipeline.push({ $sort: nameOrder });
    else {
      pipeline.push(...bggNumericSortKeys(sort, { id: "gameId", year: "year", collection: true }));
      if (cursor && "value" in cursor) pipeline.push(bggNumericAfter(cursor, direction, "gameId"));
      pipeline.push({ $sort: { _sortMissing: 1, _sortValue: direction, gameId: 1 } });
    }
    const rows: (BggCollectionGame & { _sortValue?: number | null })[] =
      input.commonSnapshot || sort !== "name"
        ? await this.collection
            .aggregate<BggCollectionGame & { _sortValue?: number | null }>([
              ...pipeline,
              { $limit: input.limit + 1 },
            ])
            .toArray()
        : await this.collection
            .find(match)
            .sort(nameOrder)
            .limit(input.limit + 1)
            .toArray();
    const visible = rows.slice(0, input.limit);
    const catalog = visible.length
      ? await this.db
          .collection<BoardGame>(COLLECTIONS.BOARD_GAMES)
          .find({ id: { $in: visible.map((row) => row.gameId) } })
          .toArray()
      : [];
    const byId = new Map(catalog.map((row) => [row.id, row]));
    const games: BoardGame[] = visible.map(
      (row) =>
        byId.get(row.gameId) ?? {
          id: row.gameId,
          name: row.name,
          yearPublished: row.year,
          isExpansion: row.isExpansion ?? row.subtype === "boardgameexpansion",
        },
    );
    await hydrateGames(this.db, games, true);
    const metadata = new Map(games.map((row) => [row.id, row]));
    const current = await this.get(userId);
    if (
      current.active?.snapshot !== input.snapshot ||
      (input.commonSnapshot && (await this.get(viewerId)).active?.snapshot !== input.commonSnapshot)
    )
      throw new CommunityError(409, "BGG_COLLECTION_CHANGED");
    const last = visible.at(-1);
    return {
      snapshot: input.snapshot,
      counts: account.active.counts ?? null,
      items: visible.map((row) => {
        let legacy: Omit<BggCollectionGame, "_id"> | undefined;
        if (row.userRating === undefined || row.wishlist === undefined) {
          try {
            legacy = parseBggCollection(`<items>${row.xml}</items>`, userId, input.snapshot)[0];
          } catch {
            /* Missing legacy metadata remains N/A. */
          }
        }
        const stats = metadata.get(row.gameId);
        return {
          id: row.gameId,
          name: row.name,
          year: row.year,
          imageUrl: gameThumbnail(stats?.image ?? null) ?? gameThumbnail(row.imageUrl),
          source: "collection",
          userRating: row.userRating ?? legacy?.userRating ?? null,
          wishlist: row.wishlist ?? legacy?.wishlist ?? false,
          isExpansion: row.isExpansion ?? row.subtype === "boardgameexpansion",
          average: stats?.average ?? null,
          rank: stats?.rank ?? null,
          bayesAverage: stats?.bayesAverage ?? null,
          minPlayMinutes: stats?.minPlayMinutes ?? null,
          ...(stats?.suggestedPlayers ? { suggestedPlayers: stats.suggestedPlayers } : {}),
          averageWeight: stats?.averageWeight ?? null,
          ...(stats?.categories !== undefined ? { categories: stats.categories } : {}),
          maxPlayMinutes: stats?.maxPlayMinutes ?? null,
        };
      }),
      nextCursor:
        last && rows.length > input.limit
          ? Buffer.from(
              JSON.stringify({
                snapshot: input.snapshot,
                scope,
                ...(sort === "name" ? { name: last.name } : { value: last._sortValue ?? null }),
                gameId: last.gameId,
              }),
            ).toString("base64url")
          : null,
    };
  }

  games(userId: string, snapshot: string) {
    return this.collection.find({ userId, snapshot });
  }
}
