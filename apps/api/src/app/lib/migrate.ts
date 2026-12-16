import {
  BGG_ACCOUNT_INDEXES,
  BGG_COLLECTION_INDEXES,
  BLOCK_INDEXES,
  EVENT_BOOKING_INDEXES,
  EVENT_INDEXES,
  EVENT_PROPOSAL_INDEXES,
  EVENT_RECORD_INDEXES,
  EVENT_TABLE_INDEXES,
  EVENT_VOTER_INDEXES,
  FOLLOW_INDEXES,
  FRIEND_REQUEST_INDEXES,
  GROUP_ASSET_INDEXES,
  GROUP_BAN_INDEXES,
  GROUP_INDEXES,
  GROUP_INVITATION_INDEXES,
  GROUP_MEMBERSHIP_INDEXES,
  GROUP_RECORD_INDEXES,
  INVITE_INDEXES,
  MATCH_INDEXES,
  MATCH_INVITATION_INDEXES,
  NOTIFICATION_INDEXES,
  normalizePhoneNumberForMatching,
  ORGANIZATION_ASSET_INDEXES,
  ORGANIZATION_INDEXES,
  ORGANIZATION_MEMBERSHIP_INDEXES,
  PLAYER_RATING_INDEXES,
  PROFILE_ACTIVITY_INDEXES,
  PUSH_SUBSCRIPTION_INDEXES,
  RATING_EVENT_INDEXES,
  TABLE_RECORD_INDEXES,
  TABLE_REGISTRATION_INDEXES,
  USER_INDEXES,
  type User,
} from "@board-game-organizer/schemas";
import type { Db, IndexSpecification } from "mongodb";
import { COLLECTIONS } from "@/app/lib/db";

/**
 * Creates application collections with shared indexes and drops the legacy
 * `relationships`
 * collection, whose data model was replaced by `follows` + `friendRequests`
 * + `blocks`.
 *
 * Run via `bun run --filter api migrate` (see scripts/migrate.ts).
 */
interface IndexDef {
  key: Record<string, number | string>;
  unique?: boolean;
  partialFilterExpression?: object;
  expireAfterSeconds?: number;
}

export async function migrate(db: Db) {
  const tables: Array<[string, ReadonlyArray<IndexDef>]> = [
    [COLLECTIONS.USERS, USER_INDEXES],
    [COLLECTIONS.PROFILE_ACTIVITIES, PROFILE_ACTIVITY_INDEXES],
    [COLLECTIONS.BGG_ACCOUNTS, BGG_ACCOUNT_INDEXES],
    [COLLECTIONS.BGG_COLLECTION_GAMES, BGG_COLLECTION_INDEXES],
    [COLLECTIONS.FOLLOWS, FOLLOW_INDEXES],
    [COLLECTIONS.FRIEND_REQUESTS, FRIEND_REQUEST_INDEXES],
    [COLLECTIONS.BLOCKS, BLOCK_INDEXES],
    [COLLECTIONS.INVITES, INVITE_INDEXES],
    [COLLECTIONS.MATCHES, MATCH_INDEXES],
    [
      COLLECTIONS.FAVORITE_LOCATIONS,
      [{ key: { userId: 1, _id: 1 } }, { key: { userId: 1, key: 1 }, unique: true }],
    ],
    [COLLECTIONS.MATCH_INVITATIONS, MATCH_INVITATION_INDEXES],
    [COLLECTIONS.GROUPS, [...GROUP_INDEXES, ...GROUP_RECORD_INDEXES]],
    [COLLECTIONS.GROUP_MEMBERSHIPS, GROUP_MEMBERSHIP_INDEXES],
    [COLLECTIONS.GROUP_BANS, GROUP_BAN_INDEXES],
    [COLLECTIONS.GROUP_ASSETS, GROUP_ASSET_INDEXES],
    [COLLECTIONS.GROUP_INVITATIONS, GROUP_INVITATION_INDEXES],
    [COLLECTIONS.ORGANIZATIONS, ORGANIZATION_INDEXES],
    [COLLECTIONS.ORGANIZATION_MEMBERSHIPS, ORGANIZATION_MEMBERSHIP_INDEXES],
    [COLLECTIONS.ORGANIZATION_ASSETS, ORGANIZATION_ASSET_INDEXES],
    [COLLECTIONS.EVENTS, [...EVENT_INDEXES, ...EVENT_RECORD_INDEXES]],
    [COLLECTIONS.EVENT_TABLES, [...EVENT_TABLE_INDEXES, ...TABLE_RECORD_INDEXES]],
    [COLLECTIONS.TABLE_REGISTRATIONS, TABLE_REGISTRATION_INDEXES],
    [COLLECTIONS.TABLE_GUEST_CONTACTS, [{ key: { eventId: 1 } }, { key: { tableId: 1 } }]],
    [COLLECTIONS.EVENT_VOTES, EVENT_VOTER_INDEXES],
    [COLLECTIONS.EVENT_PROPOSALS, EVENT_PROPOSAL_INDEXES],
    [
      COLLECTIONS.EVENT_CHAT_MESSAGES,
      [
        { key: { eventId: 1, sequence: -1 }, unique: true },
        { key: { eventId: 1, authorId: 1, clientId: 1 }, unique: true },
        { key: { eventId: 1, authorId: 1, createdAt: 1 } },
      ],
    ],
    [COLLECTIONS.EVENT_CHAT_READS, [{ key: { eventId: 1 } }]],
    [COLLECTIONS.EVENT_WALL_POSTS, [{ key: { eventId: 1, _id: -1 } }]],
    [
      COLLECTIONS.EVENT_WALL_COMMENTS,
      [
        { key: { eventId: 1, postId: 1, _id: 1 } },
        { key: { eventId: 1, authorId: 1, createdAt: 1 } },
      ],
    ],
    [COLLECTIONS.EVENT_WALL_REACTIONS, [{ key: { eventId: 1, postId: 1 } }]],
    [
      COLLECTIONS.EVENT_WALL_PHOTOS,
      [{ key: { eventId: 1, postId: 1 } }, { key: { expiresAt: 1, _id: 1 } }],
    ],
    [COLLECTIONS.EVENT_BOOKINGS, EVENT_BOOKING_INDEXES],
    [COLLECTIONS.PLAYER_RATINGS, PLAYER_RATING_INDEXES],
    [COLLECTIONS.RATING_EVENTS, RATING_EVENT_INDEXES],
    [COLLECTIONS.NOTIFICATIONS, NOTIFICATION_INDEXES],
    [COLLECTIONS.PUSH_SUBSCRIPTIONS, PUSH_SUBSCRIPTION_INDEXES],
  ];

  const created: string[] = [];
  for (const [name, indexes] of tables) {
    await db.createCollection(name).catch(() => undefined); // already exists
    for (const index of indexes) {
      await db.collection(name).createIndex(index.key as IndexSpecification, {
        ...(index.unique ? { unique: index.unique } : {}),
        ...(index.expireAfterSeconds !== undefined
          ? { expireAfterSeconds: index.expireAfterSeconds }
          : {}),
        ...(index.partialFilterExpression
          ? { partialFilterExpression: index.partialFilterExpression }
          : {}),
      });
      created.push(`${name}:${JSON.stringify(index.key)}`);
    }
  }

  // The legacy single `relationships` collection is no longer written by
  // the repository (Phase 1 restructure) — drop it unconditionally.
  const users = db.collection<User>(COLLECTIONS.USERS);
  const usersWithPhones = await users
    .find({ mobileNumber: { $type: "string" } }, { projection: { mobileNumber: 1 } })
    .toArray();
  if (usersWithPhones.length) {
    await users.bulkWrite(
      usersWithPhones.map((user) => {
        const normalized = normalizePhoneNumberForMatching(user.mobileNumber);
        return {
          updateOne: {
            filter: { _id: user._id },
            update: normalized
              ? { $set: { mobileNumberNormalized: normalized } }
              : { $unset: { mobileNumberNormalized: "" } },
          },
        };
      }),
    );
  }

  const dropped = await db
    .collection(COLLECTIONS.RELATIONSHIPS)
    .drop()
    .catch(() => false);
  return { created, droppedLegacyRelationships: dropped };
}
