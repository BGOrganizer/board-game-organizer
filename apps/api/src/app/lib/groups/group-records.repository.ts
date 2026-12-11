import {
  defaultGroupDiscoveryRadiusKm,
  type EventRecord,
  type GroupBan,
  type GroupMembership,
  type GroupRecord,
  type GroupRecordListRole,
  legacyGroupRecordListRoles,
  type RecordListOrder,
  type User,
} from "@board-game-organizer/schemas";
import { eventDateWall, eventLocalDateTime } from "@board-game-organizer/shared";
import type { ClientSession, Db, Filter } from "mongodb";
import { COLLECTIONS } from "../db";
import { EventRecordsRepository } from "../events/event-records.repository";
import { ProfileActivitiesRepository } from "../profile/profile-activities.repository";

export interface GroupRecordPage extends Partial<RecordListOrder> {
  limit: number;
  cursor?: string;
  query?: string;
  roles?: readonly GroupRecordListRole[];
  type?: GroupRecord["type"];
}

function isUpcomingGroupEvent(
  event: Pick<EventRecord, "status" | "dates" | "confirmed" | "startTime" | "timeZone">,
  now: string,
) {
  if (event.status === "TERMINATED" || !event.dates?.length || !event.timeZone) return false;
  try {
    const localNow = eventLocalDateTime(now, event.timeZone);
    return event.dates.some(
      (date) =>
        (event.status === "PLANNING" || date.id === event.confirmed?.dateId) &&
        eventDateWall(event, date) > localNow,
    );
  } catch {
    // Historical records may contain an unavailable time zone.
    return false;
  }
}
export interface GroupRecordListPage extends GroupRecordPage {
  friends?: true;
  nearLat?: number;
  nearLng?: number;
  radiusKm?: number;
}

const earthRadiusKm = 6371.0088;

export class GroupRecordsRepository {
  private groups;
  private memberships;
  private bans;
  private events;
  private opts;
  constructor(
    private db: Db,
    session?: ClientSession,
  ) {
    this.groups = db.collection<GroupRecord & { transactionLock?: number }>(COLLECTIONS.GROUPS);
    this.memberships = db.collection<GroupMembership>(COLLECTIONS.GROUP_MEMBERSHIPS);
    this.bans = db.collection<GroupBan>(COLLECTIONS.GROUP_BANS);
    this.events = db.collection(COLLECTIONS.EVENTS);
    this.opts = session ? { session } : {};
  }
  find(id: string) {
    return this.groups.findOne(
      { id, type: { $in: ["PRIVATE", "PUBLIC"] } },
      { ...this.opts, projection: { _id: 0, transactionLock: 0 } },
    );
  }
  lock(id: string) {
    return this.groups.findOneAndUpdate(
      { id, type: { $in: ["PRIVATE", "PUBLIC"] } },
      { $inc: { transactionLock: 1 } },
      { ...this.opts, returnDocument: "after", projection: { _id: 0, transactionLock: 0 } },
    );
  }
  async invitationCandidates(groupId: string, actor: string, page: GroupRecordPage) {
    const now = new Date().toISOString();
    const query = page.query?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.db
      .collection(COLLECTIONS.FRIEND_REQUESTS)
      .aggregate<User>(
        [
          { $match: { fromUserId: actor, status: "accepted" } },
          { $group: { _id: "$toUserId" } },
          {
            $lookup: {
              from: COLLECTIONS.FRIEND_REQUESTS,
              let: { target: "$_id" },
              pipeline: [
                {
                  $match: {
                    toUserId: actor,
                    status: "accepted",
                    $expr: { $eq: ["$fromUserId", "$$target"] },
                  },
                },
                { $limit: 1 },
              ],
              as: "reverse",
            },
          },
          { $match: { "reverse.0": { $exists: true } } },
          {
            $lookup: {
              from: COLLECTIONS.USERS,
              localField: "_id",
              foreignField: "clerkId",
              as: "profile",
            },
          },
          { $unwind: "$profile" },
          { $replaceWith: "$profile" },
          {
            $match: {
              clerkId: { $ne: actor, ...(page.cursor ? { $gt: page.cursor } : {}) },
              ...(query
                ? {
                    $or: ["name", "email", "username"].map((field) => ({
                      [field]: { $regex: query, $options: "i" },
                    })),
                  }
                : {}),
            },
          },
          {
            $lookup: {
              from: COLLECTIONS.GROUP_MEMBERSHIPS,
              localField: "clerkId",
              foreignField: "userId",
              pipeline: [
                { $match: { groupId, status: { $in: ["PENDING", "ACCEPTED"] } } },
                { $limit: 1 },
              ],
              as: "membership",
            },
          },
          {
            $lookup: {
              from: COLLECTIONS.BLOCKS,
              let: { target: "$clerkId" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $or: [
                        {
                          $and: [
                            { $eq: ["$fromUserId", actor] },
                            { $eq: ["$toUserId", "$$target"] },
                          ],
                        },
                        {
                          $and: [
                            { $eq: ["$toUserId", actor] },
                            { $eq: ["$fromUserId", "$$target"] },
                          ],
                        },
                      ],
                    },
                  },
                },
                { $limit: 1 },
              ],
              as: "block",
            },
          },
          {
            $lookup: {
              from: COLLECTIONS.GROUP_BANS,
              localField: "clerkId",
              foreignField: "userId",
              pipeline: [
                {
                  $match: {
                    groupId,
                    revokedAt: { $exists: false },
                    $or: [{ until: null }, { until: { $gt: now } }],
                  },
                },
                { $limit: 1 },
              ],
              as: "ban",
            },
          },
          {
            $match: {
              "membership.0": { $exists: false },
              "block.0": { $exists: false },
              "ban.0": { $exists: false },
            },
          },
          { $sort: { clerkId: 1 } },
          { $limit: page.limit + 1 },
          {
            $project: {
              _id: 0,
              clerkId: 1,
              name: 1,
              email: 1,
              username: 1,
              avatarUrl: 1,
              presence: 1,
            },
          },
        ],
        this.opts,
      )
      .toArray();
  }
  async create(group: GroupRecord) {
    await this.groups.insertOne({ ...group }, this.opts);
    await new ProfileActivitiesRepository(this.db, this.opts.session).record({
      source: `group:${group.id}`,
      userId: group.adminUserId,
      kind: "group_join",
      occurredAt: group.createdAt,
      groupId: group.id,
    });
    return group;
  }
  async save(group: GroupRecord) {
    await this.groups.replaceOne(
      { id: group.id, type: { $in: ["PRIVATE", "PUBLIC"] } },
      group,
      this.opts,
    );
    return group;
  }
  /** Caller holds the Group lock in the same transaction as every dependent deletion. */
  async remove(groupId: string) {
    const events = await this.events
      .find<Pick<EventRecord, "id" | "status" | "dates" | "confirmed" | "startTime" | "timeZone">>(
        { groupId, status: { $in: ["PLANNING", "CONFIRMED", "TERMINATED"] } },
        {
          ...this.opts,
          projection: {
            _id: 0,
            id: 1,
            status: 1,
            dates: 1,
            confirmed: 1,
            startTime: 1,
            timeZone: 1,
          },
        },
      )
      .toArray();
    // ponytail: one atomic transaction; use a separately designed deletion job if group size exceeds MongoDB transaction limits.
    const records = new EventRecordsRepository(this.db, this.opts.session);
    for (const { id: eventId } of events) await records.remove(eventId);
    await this.db.collection(COLLECTIONS.PROFILE_ACTIVITIES).deleteMany({ groupId }, this.opts);
    await this.memberships.deleteMany({ groupId }, this.opts);
    await this.bans.deleteMany({ groupId }, this.opts);
    await this.db.collection(COLLECTIONS.GROUP_ASSETS).deleteMany({ groupId }, this.opts);
    // GLOBAL skill snapshots are personal data shared with other Groups, not Group-owned history.
    await this.db
      .collection(COLLECTIONS.PLAYER_RATINGS)
      .deleteMany({ scope: "GROUP", groupId }, this.opts);
    await this.db
      .collection(COLLECTIONS.RATING_EVENTS)
      .deleteMany({ scope: "GROUP", groupId, tableId: { $exists: true } }, this.opts);
    await this.db
      .collection(COLLECTIONS.NOTIFICATIONS)
      .deleteMany({ href: { $regex: `^/(?:groups|moderation)/${groupId}(?:[/?#]|$)` } }, this.opts);
    await this.groups.deleteOne({ id: groupId, type: { $in: ["PRIVATE", "PUBLIC"] } }, this.opts);
    const now = new Date().toISOString();
    return {
      id: groupId,
      eventIds: events.map((event) => event.id),
      futureEvents: events.some((event) => isUpcomingGroupEvent(event, now)),
    };
  }
  membership(groupId: string, userId: string) {
    return this.memberships.findOne({ groupId, userId }, { ...this.opts, projection: { _id: 0 } });
  }
  async memberIds(group: GroupRecord) {
    const members = await this.memberships.distinct(
      "userId",
      { groupId: group.id, status: "ACCEPTED" },
      this.opts,
    );
    return [...new Set([group.adminUserId, ...members])];
  }
  async managerIds(group: GroupRecord) {
    const rows = await this.memberships
      .find(
        { groupId: group.id, status: "ACCEPTED", role: "MODERATOR" },
        { ...this.opts, projection: { _id: 0, userId: 1 } },
      )
      .toArray();
    const bans = await this.bans
      .find(
        {
          groupId: group.id,
          revokedAt: { $exists: false },
          $or: [{ until: null }, { until: { $gt: new Date().toISOString() } }],
        },
        { ...this.opts, projection: { _id: 0, userId: 1 } },
      )
      .toArray();
    const excluded = new Set(bans.map((row) => row.userId));
    return [...new Set([group.adminUserId, ...rows.map((row) => row.userId)])].filter(
      (id) => !excluded.has(id),
    );
  }
  async saveMembership(row: GroupMembership) {
    const previous =
      row.status === "ACCEPTED" ? await this.membership(row.groupId, row.userId) : null;
    await this.memberships.replaceOne({ groupId: row.groupId, userId: row.userId }, row, {
      ...this.opts,
      upsert: true,
    });
    if (row.status === "ACCEPTED" && previous?.status !== "ACCEPTED")
      await new ProfileActivitiesRepository(this.db, this.opts.session).record({
        source: `membership:${row.id}:${row.version}`,
        userId: row.userId,
        kind: "group_join",
        occurredAt: row.updatedAt,
        groupId: row.groupId,
      });
    return row;
  }
  ban(groupId: string, userId: string) {
    return this.bans.findOne({ groupId, userId }, { ...this.opts, projection: { _id: 0 } });
  }
  async saveBan(row: GroupBan) {
    await this.bans.replaceOne({ groupId: row.groupId, userId: row.userId }, row, {
      ...this.opts,
      upsert: true,
    });
    return row;
  }
  countMembers(groupId: string) {
    return this.memberships.countDocuments({ groupId, status: "ACCEPTED" }, this.opts);
  }
  async countPendingRequests(groupId: string, now: string) {
    const rows = await this.memberships
      .aggregate<{ count: number }>(
        [
          { $match: { groupId, kind: "REQUEST", status: "PENDING" } },
          {
            $lookup: {
              from: COLLECTIONS.GROUP_BANS,
              localField: "userId",
              foreignField: "userId",
              pipeline: [
                {
                  $match: {
                    groupId,
                    revokedAt: { $exists: false },
                    $or: [{ until: null }, { until: { $gt: now } }],
                  },
                },
              ],
              as: "activeBans",
            },
          },
          { $match: { activeBans: { $size: 0 } } },
          { $count: "count" },
        ],
        this.opts,
      )
      .toArray();
    return rows[0]?.count ?? 0;
  }
  countEvents(groupId: string) {
    return this.events.countDocuments(
      { groupId, status: { $in: ["PLANNING", "CONFIRMED", "TERMINATED"] } },
      this.opts,
    );
  }
  private peopleSearch(query?: string) {
    if (!query) return [];
    const $regex = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [
      {
        $lookup: {
          from: COLLECTIONS.USERS,
          localField: "userId",
          foreignField: "clerkId",
          as: "searchProfile",
        },
      },
      {
        $match: {
          $or: ["name", "username", "email"].map((field) => ({
            [`searchProfile.${field}`]: { $regex, $options: "i" },
          })),
        },
      },
    ];
  }
  members(groupId: string, status: "ACCEPTED" | "PENDING", page: GroupRecordPage) {
    const filter: Filter<GroupMembership> = { groupId, status };
    if (page.cursor && page.cursor !== "owner") {
      const [createdAt, id] = page.cursor.split("|");
      filter.$or = [{ createdAt: { $lt: createdAt } }, { createdAt, id: { $lt: id } }];
    }
    return this.memberships
      .aggregate<GroupMembership>(
        [
          { $match: filter },
          ...this.peopleSearch(page.query),
          { $sort: { createdAt: -1, id: -1 } },
          { $limit: page.limit + 1 },
          { $project: { _id: 0, searchProfile: 0 } },
        ],
        this.opts,
      )
      .toArray();
  }
  activeBans(groupId: string, now: string, page: GroupRecordPage) {
    const filter: Filter<GroupBan> = {
      groupId,
      revokedAt: { $exists: false },
      $and: [{ $or: [{ until: null }, { until: { $gt: now } }] }],
    };
    if (page.cursor) {
      const [createdAt, id] = page.cursor.split("|");
      filter.$and?.push({
        $or: [{ createdAt: { $lt: createdAt } }, { createdAt, id: { $lt: id } }],
      });
    }
    return this.bans
      .aggregate<GroupBan>(
        [
          { $match: filter },
          ...this.peopleSearch(page.query),
          { $sort: { createdAt: -1, id: -1 } },
          { $limit: page.limit + 1 },
          { $project: { _id: 0, searchProfile: 0 } },
        ],
        this.opts,
      )
      .toArray();
  }
  /** Mongo equivalent of canReadGroup; used for bounded notification-resource joins. */
  readableStages(userId: string, now: string, moderator = false): Record<string, unknown>[] {
    return [
      { $match: { type: { $in: ["PRIVATE", "PUBLIC"] } } },
      {
        $lookup: {
          from: COLLECTIONS.GROUP_MEMBERSHIPS,
          localField: "id",
          foreignField: "groupId",
          pipeline: [
            {
              $match: {
                userId,
                $or: [{ status: "ACCEPTED" }, { kind: "INVITATION", status: "PENDING" }],
              },
            },
            { $limit: 1 },
          ],
          as: "readMembership",
        },
      },
      {
        $lookup: {
          from: COLLECTIONS.GROUP_BANS,
          localField: "id",
          foreignField: "groupId",
          pipeline: [
            {
              $match: {
                userId,
                revokedAt: { $exists: false },
                $or: [{ until: null }, { until: { $gt: now } }],
              },
            },
            { $limit: 1 },
          ],
          as: "readBan",
        },
      },
      {
        $match: {
          $or: [
            ...(moderator ? [{ type: "PUBLIC" }] : []),
            {
              $and: [
                { "readBan.0": { $exists: false } },
                {
                  $or: [
                    { adminUserId: userId },
                    {
                      approved: { $exists: true },
                      $or: [{ type: "PUBLIC" }, { "readMembership.0": { $exists: true } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ];
  }
  async list(
    userId: string,
    scope: "mine" | "public" | "moderation",
    page: GroupRecordListPage,
    now: string,
    friendIds?: readonly string[],
  ) {
    const friends = scope === "public" ? friendIds : undefined;
    const nearby =
      scope === "public" && page.nearLat !== undefined && page.nearLng !== undefined
        ? [page.nearLng, page.nearLat]
        : undefined;
    if (friends?.length === 0) return [];

    const byName = page.sort === "name";
    const order = page.direction === "asc" ? 1 : -1;
    const after = order === 1 ? "$gt" : "$lt";
    const pipeline: Record<string, unknown>[] = [
      { $match: { type: page.type ?? { $in: ["PRIVATE", "PUBLIC"] } } },
    ];
    if (scope === "public")
      pipeline.push({ $match: { type: "PUBLIC", approved: { $exists: true } } });
    if (scope === "moderation")
      pipeline.push({ $match: { type: "PUBLIC", reviewStatus: "PENDING" } });
    if (page.cursor && !byName) {
      const [createdAt, id] = page.cursor.split("|");
      pipeline.push({
        $match: {
          $or: [{ createdAt: { [after]: createdAt } }, { createdAt, id: { [after]: id } }],
        },
      });
    }
    if (page.query) {
      const $regex = page.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const field = scope === "public" ? "approved.location.address" : "proposal.name";
      pipeline.push({
        $match: {
          $or: [
            { "approved.name": { $regex, $options: "i" } },
            { [field]: { $regex, $options: "i" } },
          ],
        },
      });
    }
    if (nearby)
      pipeline.push(
        {
          $match: {
            "approved.location.latitude": { $gte: -90, $lte: 90 },
            "approved.location.longitude": { $gte: -180, $lte: 180 },
            $expr: {
              $and: [
                { $isNumber: "$approved.location.latitude" },
                { $isNumber: "$approved.location.longitude" },
              ],
            },
          },
        },
        {
          $set: {
            discoveryCoordinates: ["$approved.location.longitude", "$approved.location.latitude"],
          },
        },
        {
          $match: {
            discoveryCoordinates: {
              $geoWithin: {
                $centerSphere: [
                  nearby,
                  (page.radiusKm ?? defaultGroupDiscoveryRadiusKm) / earthRadiusKm,
                ],
              },
            },
          },
        },
      );
    if (friends)
      pipeline.push(
        {
          $lookup: {
            from: COLLECTIONS.GROUP_MEMBERSHIPS,
            localField: "id",
            foreignField: "groupId",
            pipeline: [{ $match: { userId: { $in: friends }, status: "ACCEPTED" } }, { $limit: 1 }],
            as: "friendMembership",
          },
        },
        {
          $match: {
            $or: [{ adminUserId: { $in: friends } }, { "friendMembership.0": { $exists: true } }],
          },
        },
      );
    pipeline.push({
      $lookup: {
        from: COLLECTIONS.GROUP_MEMBERSHIPS,
        let: { group: "$id" },
        pipeline: [
          {
            $match: {
              $expr: { $and: [{ $eq: ["$groupId", "$$group"] }, { $eq: ["$userId", userId] }] },
            },
          },
          { $project: { _id: 0 } },
        ],
        as: "viewerRows",
      },
    });
    if (scope === "mine") {
      const roles = page.roles ?? legacyGroupRecordListRoles;
      const membership = (filter: Filter<GroupMembership>) => ({
        viewerRows: { $elemMatch: filter },
      });
      const owner = { adminUserId: userId };
      const nonOwner = { adminUserId: { $ne: userId } };
      const approved = { approved: { $exists: true } };
      const moderator = membership({ status: "ACCEPTED", role: "MODERATOR" });
      const invited = membership({ status: "PENDING", kind: "INVITATION" });
      const roleFilters = {
        admin: { $or: [owner, moderator] },
        invited,
        accepted: membership({ status: "ACCEPTED" }),
        administrator: owner,
        moderator: { ...nonOwner, ...moderator },
        member: {
          ...nonOwner,
          ...approved,
          ...membership({ status: "ACCEPTED", role: { $ne: "MODERATOR" } }),
        },
        pending: {
          ...nonOwner,
          ...approved,
          $or: [invited, { type: "PUBLIC", ...membership({ status: "PENDING", kind: "REQUEST" }) }],
        },
      } satisfies Record<GroupRecordListRole, Record<string, unknown>>;
      pipeline.push({
        $match: {
          $or: roles.length ? roles.map((role) => roleFilters[role]) : [{ id: { $in: [] } }],
        },
      });
    }
    if (scope !== "moderation")
      pipeline.push(
        {
          $lookup: {
            from: COLLECTIONS.GROUP_BANS,
            let: { group: "$id" },
            pipeline: [
              {
                $match: {
                  userId,
                  revokedAt: { $exists: false },
                  $or: [{ until: null }, { until: { $gt: now } }],
                  $expr: { $eq: ["$groupId", "$$group"] },
                },
              },
            ],
            as: "viewerBans",
          },
        },
        { $match: { "viewerBans.0": { $exists: false } } },
      );
    if (byName) {
      pipeline.push({
        $set: {
          listName: {
            $cond: [
              {
                $or: [
                  { $eq: ["$adminUserId", userId] },
                  {
                    $and: [
                      { $eq: [{ $arrayElemAt: ["$viewerRows.status", 0] }, "ACCEPTED"] },
                      { $eq: [{ $arrayElemAt: ["$viewerRows.role", 0] }, "MODERATOR"] },
                    ],
                  },
                ],
              },
              { $ifNull: ["$proposal.name", "$approved.name"] },
              "$approved.name",
            ],
          },
        },
      });
      if (page.cursor) {
        const separator = page.cursor.lastIndexOf("|");
        const listName = page.cursor.slice(5, separator);
        const id = page.cursor.slice(separator + 1);
        pipeline.push({
          $match: { $or: [{ listName: { [after]: listName } }, { listName, id: { [after]: id } }] },
        });
      }
    }
    pipeline.push(
      { $sort: { [byName ? "listName" : "createdAt"]: order, id: order } },
      { $limit: page.limit + 1 },
      {
        $project: {
          _id: 0,
          transactionLock: 0,
          viewerRows: 0,
          viewerBans: 0,
          ...(friends ? { friendMembership: 0 } : {}),
          ...(nearby ? { discoveryCoordinates: 0 } : {}),
          ...(byName ? { listName: 0 } : {}),
        },
      },
    );
    return this.groups.aggregate<GroupRecord>(pipeline, this.opts).toArray();
  }
}
