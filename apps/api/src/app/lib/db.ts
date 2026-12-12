import { type ClientSession, type Db, MongoClient } from "mongodb";

let client: MongoClient;

async function getClient() {
  if (!client) {
    client = new MongoClient(process.env.MONGODB_URI!);
    await client.connect();
  }
  return client;
}

export async function getDb(name = process.env.MONGODB_DB_NAME!): Promise<Db> {
  return (await getClient()).db(name);
}

export async function withTransaction<T>(
  fn: (session: ClientSession, db: Db) => Promise<T>,
  dbName = process.env.MONGODB_DB_NAME!,
): Promise<T> {
  const c = await getClient();
  const session = c.startSession();
  let result: T;
  try {
    await session.withTransaction(async () => {
      result = await fn(session, c.db(dbName));
    });
    return result!;
  } finally {
    await session.endSession();
  }
}

export const COLLECTIONS = {
  USERS: "users",
  PROFILE_ACTIVITIES: "profileActivities",
  FOLLOWS: "follows",
  FRIEND_REQUESTS: "friendRequests",
  BLOCKS: "blocks",
  INVITES: "invites",
  RELATIONSHIPS: "relationships",
  CONTACT_LINKS: "contactLinks",
  MATCHES: "matches",
  FAVORITE_LOCATIONS: "favoriteLocations",
  MATCH_INVITATIONS: "matchInvitations",
  GROUPS: "groups",
  GROUP_MEMBERSHIPS: "groupMemberships",
  GROUP_BANS: "groupBans",
  GROUP_ASSETS: "groupAssets",
  GROUP_INVITATIONS: "groupInvitations",
  ORGANIZATIONS: "organizations",
  ORGANIZATION_MEMBERSHIPS: "organizationMemberships",
  ORGANIZATION_ASSETS: "organizationAssets",
  EVENTS: "events",
  EVENT_TABLES: "eventTables",
  TABLE_GUEST_CONTACTS: "tableGuestContacts",
  TABLE_REGISTRATIONS: "tableRegistrations",
  EVENT_VOTES: "eventVotes",
  EVENT_PROPOSALS: "eventProposals",
  EVENT_CHAT_MESSAGES: "eventChatMessages",
  EVENT_CHAT_READS: "eventChatReads",
  EVENT_WALL_POSTS: "eventWallPosts",
  EVENT_WALL_COMMENTS: "eventWallComments",
  EVENT_WALL_REACTIONS: "eventWallReactions",
  EVENT_WALL_PHOTOS: "eventWallPhotos",
  EVENT_BOOKINGS: "eventBookings",
  PLAYER_RATINGS: "playerRatings",
  RATING_EVENTS: "ratingEvents",
  NOTIFICATIONS: "notifications",
  PUSH_SUBSCRIPTIONS: "pushSubscriptions",
  BOARD_GAMES: "boardGames",
  BGG_QUOTA: "bggQuota",
  BGG_ACCOUNTS: "bggAccounts",
  BGG_COLLECTION_GAMES: "bggCollectionGames",
} as const;
