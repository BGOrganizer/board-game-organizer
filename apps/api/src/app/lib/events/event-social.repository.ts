import {
  EVENT_WALL_EVENT_PHOTOS,
  type EventSocialUser,
  type EventWallPhoto,
  type EventWallReaction,
} from "@board-game-organizer/schemas";
import type { ClientSession, Db, Filter, ObjectId, UpdateFilter } from "mongodb";
import { COLLECTIONS } from "../db";

const viewerKey = (eventId: string, userId: string) => `${eventId}:${userId}`;
const reactionKey = (eventId: string, postId: ObjectId, userId: string) =>
  `${eventId}:${postId}:${userId}`;

interface SocialContent {
  _id: ObjectId;
  eventId: string;
  authorId: string;
  role: EventSocialUser["role"];
  createdAt: string;
}
export interface StoredChatMessage extends SocialContent {
  clientId: string;
  sequence: number;
  text: string;
}
export interface StoredWallPost extends SocialContent {
  caption: string;
  photos: EventWallPhoto[];
  commentRevision?: number;
}
export interface StoredWallComment extends SocialContent {
  postId: ObjectId;
  text: string;
}
interface ChatRead {
  _id: string;
  eventId: string;
  userId: string;
  sequence: number;
}
interface WallReaction {
  _id: string;
  eventId: string;
  postId: ObjectId;
  actorId: string;
  emoji: EventWallReaction;
}
export interface StoredWallPhoto {
  _id: ObjectId;
  eventId: string;
  ownerId: string;
  paths: { full: string; thumbnail: string };
  width: number;
  height: number;
  ready: boolean;
  expiresAt?: Date;
  postId?: ObjectId;
}

export class EventSocialRepository {
  private messages;
  private reads;
  private posts;
  private comments;
  private reactions;
  private photos;
  private options;

  constructor(db: Db, session?: ClientSession) {
    this.messages = db.collection<StoredChatMessage>(COLLECTIONS.EVENT_CHAT_MESSAGES);
    this.reads = db.collection<ChatRead>(COLLECTIONS.EVENT_CHAT_READS);
    this.posts = db.collection<StoredWallPost>(COLLECTIONS.EVENT_WALL_POSTS);
    this.comments = db.collection<StoredWallComment>(COLLECTIONS.EVENT_WALL_COMMENTS);
    this.reactions = db.collection<WallReaction>(COLLECTIONS.EVENT_WALL_REACTIONS);
    this.photos = db.collection<StoredWallPhoto>(COLLECTIONS.EVENT_WALL_PHOTOS);
    this.options = { session };
  }

  messagesPage(eventId: string, blocked: string[], limit: number, before?: number, after?: number) {
    const filter: Filter<StoredChatMessage> = { eventId, authorId: { $nin: blocked } };
    if (before !== undefined) filter.sequence = { $lt: before };
    if (after !== undefined) filter.sequence = { $gt: after };
    return this.messages
      .find(filter, this.options)
      .sort({ sequence: after === undefined ? -1 : 1 })
      .limit(limit + 1)
      .toArray();
  }

  message(eventId: string, id: ObjectId, blocked: string[]) {
    return this.messages.findOne({ eventId, _id: id, authorId: { $nin: blocked } }, this.options);
  }

  retriedMessage(eventId: string, authorId: string, clientId: string) {
    return this.messages.findOne({ eventId, authorId, clientId }, this.options);
  }

  lastMessage(eventId: string) {
    return this.messages.findOne({ eventId }, { ...this.options, sort: { sequence: -1 } });
  }

  async insertMessage(message: StoredChatMessage) {
    await this.messages.insertOne(message, this.options);
  }

  messagesSince(eventId: string, authorId: string, since: string, limit: number) {
    return this.messages.countDocuments(
      { eventId, authorId, createdAt: { $gte: since } },
      {
        ...this.options,
        limit,
      },
    );
  }

  chatRead(eventId: string, userId: string) {
    return this.reads.findOne({ _id: viewerKey(eventId, userId) }, this.options);
  }

  async hasUnreadChat(eventId: string, userId: string, blocked: string[], through: number) {
    return Boolean(
      await this.messages.findOne(
        { eventId, authorId: { $nin: [userId, ...blocked] }, sequence: { $gt: through } },
        { ...this.options, projection: { _id: 1 } },
      ),
    );
  }

  async setChatRead(eventId: string, userId: string, sequence: number) {
    return this.reads.findOneAndUpdate(
      { _id: viewerKey(eventId, userId) },
      { $setOnInsert: { eventId, userId }, $max: { sequence } },
      { ...this.options, upsert: true, returnDocument: "after" },
    );
  }

  postsPage(eventId: string, blocked: string[], limit: number, cursor?: ObjectId) {
    return this.posts
      .find(
        {
          eventId,
          authorId: { $nin: blocked },
          ...(cursor ? { _id: { $lt: cursor } } : {}),
        },
        this.options,
      )
      .sort({ _id: -1 })
      .limit(limit + 1)
      .toArray();
  }

  post(eventId: string, id: ObjectId, blocked: string[]) {
    return this.posts.findOne({ eventId, _id: id, authorId: { $nin: blocked } }, this.options);
  }

  async insertPost(post: StoredWallPost) {
    await this.posts.insertOne(post, this.options);
  }

  commentsPage(
    eventId: string,
    postId: ObjectId,
    blocked: string[],
    limit: number,
    cursor?: ObjectId,
  ) {
    return this.comments
      .find(
        {
          eventId,
          postId,
          authorId: { $nin: blocked },
          ...(cursor ? { _id: { $gt: cursor } } : {}),
        },
        this.options,
      )
      .sort({ _id: 1 })
      .limit(limit + 1)
      .toArray();
  }

  async insertComment(comment: StoredWallComment) {
    // Comment writes also update the post so concurrent transactions retry the cooldown check.
    await this.posts.updateOne(
      { _id: comment.postId },
      { $inc: { commentRevision: 1 } },
      this.options,
    );
    await this.comments.insertOne(comment, this.options);
  }

  commentsSince(
    eventId: string,
    authorId: string,
    since: string,
    limit: number,
    postId?: ObjectId,
  ) {
    return this.comments.countDocuments(
      { eventId, authorId, createdAt: { $gte: since }, ...(postId && { postId }) },
      {
        ...this.options,
        limit,
      },
    );
  }

  commentCounts(eventId: string, postIds: ObjectId[], blocked: string[]) {
    return this.comments
      .aggregate<{ _id: ObjectId; count: number }>(
        [
          { $match: { eventId, postId: { $in: postIds }, authorId: { $nin: blocked } } },
          { $group: { _id: "$postId", count: { $sum: 1 } } },
        ],
        this.options,
      )
      .toArray();
  }

  reactionCounts(eventId: string, postIds: ObjectId[], blocked: string[], actor: string) {
    return this.reactions
      .aggregate<{
        _id: { postId: ObjectId; emoji: EventWallReaction };
        count: number;
        selected: number;
      }>(
        [
          { $match: { eventId, postId: { $in: postIds }, actorId: { $nin: blocked } } },
          {
            $group: {
              _id: { postId: "$postId", emoji: "$emoji" },
              count: { $sum: 1 },
              selected: { $max: { $cond: [{ $eq: ["$actorId", actor] }, 1, 0] } },
            },
          },
        ],
        this.options,
      )
      .toArray();
  }

  async setReaction(
    eventId: string,
    postId: ObjectId,
    actorId: string,
    emoji: EventWallReaction | null,
  ) {
    const _id = reactionKey(eventId, postId, actorId);
    if (emoji === null) {
      await this.reactions.deleteOne({ _id }, this.options);
    } else {
      await this.reactions.replaceOne(
        { _id },
        { eventId, postId, actorId, emoji },
        { ...this.options, upsert: true },
      );
    }
  }

  photo(eventId: string, id: ObjectId) {
    return this.photos.findOne({ _id: id, eventId, ready: true }, this.options);
  }

  photosForOwner(eventId: string, ids: ObjectId[], ownerId: string) {
    return this.photos
      .find({ _id: { $in: ids }, eventId, ownerId, ready: true }, this.options)
      .toArray();
  }

  photoCount(eventId: string) {
    return this.photos.countDocuments(
      { eventId },
      { ...this.options, limit: EVENT_WALL_EVENT_PHOTOS },
    );
  }

  expiredPhotos(now: Date, limit: number, eventId?: string) {
    return this.photos
      .find(
        {
          ...(eventId ? { eventId } : {}),
          postId: { $exists: false },
          expiresAt: { $lte: now },
        },
        this.options,
      )
      .sort({ expiresAt: 1, _id: 1 })
      .limit(limit)
      .toArray();
  }

  async claimExpiredPhoto(photo: StoredWallPhoto, expiresAt: Date) {
    const result = await this.photos.updateOne(
      {
        eventId: photo.eventId,
        _id: photo._id,
        expiresAt: photo.expiresAt,
        postId: { $exists: false },
      },
      { $set: { ready: false, expiresAt } },
      this.options,
    );
    return result.modifiedCount === 1;
  }

  async insertPhoto(photo: StoredWallPhoto) {
    await this.photos.insertOne(photo, this.options);
  }

  async updatePhotos(eventId: string, ids: ObjectId[], update: UpdateFilter<StoredWallPhoto>) {
    await this.photos.updateMany({ eventId, _id: { $in: ids } }, update, this.options);
  }

  async removePhoto(eventId: string, id: ObjectId) {
    await this.photos.deleteOne({ eventId, _id: id, postId: { $exists: false } }, this.options);
  }

  async removePost(eventId: string, postId: ObjectId, now: Date) {
    await this.posts.deleteOne({ eventId, _id: postId }, this.options);
    await this.comments.deleteMany({ eventId, postId }, this.options);
    await this.reactions.deleteMany({ eventId, postId }, this.options);
    await this.photos.updateMany(
      { eventId, postId },
      {
        $unset: { postId: "" },
        $set: { ready: false, expiresAt: now },
      },
      this.options,
    );
  }
}
