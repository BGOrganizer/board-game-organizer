import {
  EVENT_WALL_COMMENT_INTERVAL_MS,
  EVENT_WALL_EVENT_PHOTOS,
  type EventChatMessage,
  type EventSocialAccess,
  type EventSocialUser,
  type EventWallComment,
  type EventWallPhoto,
  type EventWallPost,
  type EventWallReaction,
} from "@board-game-organizer/schemas";
import { ObjectId } from "mongodb";
import { CommunityError } from "../community.error";
import type { RelationshipRepository } from "../contacts/relationship.repository";
import type { UsersRepository } from "../users/users.repository";
import type { EventRecordsService } from "./event-records.service";
import type {
  EventSocialRepository,
  StoredChatMessage,
  StoredWallComment,
  StoredWallPhoto,
  StoredWallPost,
} from "./event-social.repository";
import { eventWallStorageConfigured, wallPhotoPaths } from "./event-wall-storage";

type Content = StoredChatMessage | StoredWallPost | StoredWallComment;
type CursorPage = { limit: number; cursor?: string };
type PhotoDimensions = Pick<EventWallPhoto, "width" | "height">;

const toId = (id: string) => {
  if (!/^[\da-f]{24}$/.test(id)) throw new CommunityError(400, "INVALID_ID");
  return new ObjectId(id);
};

function page<T extends { _id: ObjectId }, U>(
  rows: T[],
  limit: number,
  project: (rows: T[]) => U[],
) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = last && rows.length > limit ? last._id.toHexString() : null;
  return { items: project(items), nextCursor };
}

function photoProjection({ _id, width, height }: StoredWallPhoto): EventWallPhoto {
  return { id: _id.toHexString(), width, height };
}

export class EventSocialService {
  constructor(
    private readonly events: Pick<EventRecordsService, "socialAudience">,
    private readonly repository: EventSocialRepository,
    private readonly users: Pick<UsersRepository, "findByIds">,
    private readonly relationships: Pick<RelationshipRepository, "getBlockedUserIds">,
  ) {}

  async access(eventId: string, actor: string): Promise<EventSocialAccess> {
    const { role, canReadWall, canPost } = await this.events.socialAudience(actor, eventId);
    let unreadChat = false;
    if (role) {
      const cursor = await this.repository.chatRead(eventId, actor);
      const blocked = await this.relationships.getBlockedUserIds(actor);
      unreadChat = await this.repository.hasUnreadChat(
        eventId,
        actor,
        blocked,
        cursor?.sequence ?? 0,
      );
    }
    return {
      canChat: role !== null,
      canReadWall,
      canPost,
      unreadChat,
      photoUploadsAvailable: canPost && eventWallStorageConfigured(),
      ...(role ? { role } : {}),
    };
  }

  private async authorize(
    eventId: string,
    actor: string,
    area: "chat" | "wall" | "manage",
    write = false,
  ) {
    const audience = await this.events.socialAudience(actor, eventId, write);
    if (
      !audience.role ||
      (area === "wall" && !audience.canReadWall) ||
      (area === "manage" && !audience.canPost)
    )
      throw new CommunityError(403, "EVENT_SOCIAL_ACCESS_DENIED");
    return audience.role;
  }

  private async profiles(rows: Content[]) {
    const ids = [...new Set(rows.map(({ authorId }) => authorId))];
    const profiles = await this.users.findByIds(ids);
    return new Map(profiles.map((profile) => [profile.clerkId, profile]));
  }

  private author(
    row: Content,
    profiles: Awaited<ReturnType<EventSocialService["profiles"]>>,
  ): EventSocialUser {
    const profile = profiles.get(row.authorId);
    return {
      id: row.authorId,
      username: profile?.username ?? "",
      avatarUrl: profile?.avatarUrl,
      role: row.role,
    };
  }

  async chat(
    eventId: string,
    actor: string,
    query: { limit: number; before?: string; after?: string },
  ) {
    await this.authorize(eventId, actor, "chat");
    const blocked = await this.relationships.getBlockedUserIds(actor);
    const cursor = query.before ?? query.after;
    const boundary = cursor ? await this.repository.message(eventId, toId(cursor), []) : null;
    if (cursor && !boundary) throw new CommunityError(404, "EVENT_CHAT_MESSAGE_NOT_FOUND");
    const rows = await this.repository.messagesPage(
      eventId,
      blocked,
      query.limit,
      query.before ? boundary?.sequence : undefined,
      query.after ? boundary?.sequence : undefined,
    );
    const profiles = await this.profiles(rows);
    return page(rows, query.limit, (messages) => {
      if (!query.after) messages.reverse();
      return messages.map((row) => this.messageProjection(row, profiles));
    });
  }

  private messageProjection(
    row: StoredChatMessage,
    profiles: Awaited<ReturnType<EventSocialService["profiles"]>>,
  ): EventChatMessage {
    return {
      id: row._id.toHexString(),
      author: this.author(row, profiles),
      clientId: row.clientId,
      text: row.text,
      createdAt: row.createdAt,
    };
  }

  async sendMessage(eventId: string, actor: string, input: { clientId: string; text: string }) {
    const role = await this.authorize(eventId, actor, "chat", true);
    const retry = await this.repository.retriedMessage(eventId, actor, input.clientId);
    if (retry) {
      if (retry.text !== input.text) throw new CommunityError(409, "EVENT_CHAT_MESSAGE_CHANGED");
      return this.messageProjection(retry, await this.profiles([retry]));
    }
    const now = new Date();
    if (
      (await this.repository.messagesSince(
        eventId,
        actor,
        new Date(now.getTime() - 60_000).toISOString(),
        30,
      )) >= 30
    )
      throw new CommunityError(429, "EVENT_CHAT_RATE_LIMIT");
    const latest = await this.repository.lastMessage(eventId);
    const row: StoredChatMessage = {
      _id: new ObjectId(),
      eventId,
      authorId: actor,
      role,
      createdAt: now.toISOString(),
      sequence: (latest?.sequence ?? 0) + 1,
      ...input,
    };
    await this.repository.insertMessage(row);
    return this.messageProjection(row, await this.profiles([row]));
  }

  async readChat(eventId: string, actor: string, throughId: string) {
    await this.authorize(eventId, actor, "chat", true);
    const blocked = await this.relationships.getBlockedUserIds(actor);
    const message = await this.repository.message(eventId, toId(throughId), blocked);
    if (!message) throw new CommunityError(404, "EVENT_CHAT_MESSAGE_NOT_FOUND");
    const read = await this.repository.setChatRead(eventId, actor, message.sequence);
    const unreadChat = await this.repository.hasUnreadChat(
      eventId,
      actor,
      blocked,
      read?.sequence ?? message.sequence,
    );
    return { throughId, unreadChat };
  }

  async posts(eventId: string, actor: string, query: CursorPage) {
    await this.authorize(eventId, actor, "wall");
    const blocked = await this.relationships.getBlockedUserIds(actor);
    const rows = await this.repository.postsPage(
      eventId,
      blocked,
      query.limit,
      query.cursor ? toId(query.cursor) : undefined,
    );
    const result = page(rows, query.limit, (items) => items);
    return { ...result, items: await this.projectPosts(eventId, actor, blocked, result.items) };
  }

  private async projectPosts(
    eventId: string,
    actor: string,
    blocked: string[],
    rows: StoredWallPost[],
  ): Promise<EventWallPost[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row._id);
    const profiles = await this.profiles(rows);
    const comments = await this.repository.commentCounts(eventId, ids, blocked);
    const reactions = await this.repository.reactionCounts(eventId, ids, blocked, actor);
    const commentsByPost = new Map(
      comments.map((comment) => [comment._id.toHexString(), comment.count]),
    );
    return rows.map((row) => {
      const id = row._id.toHexString();
      const counts: Record<EventWallReaction, number> = {
        like: 0,
        love: 0,
        celebrate: 0,
        trophy: 0,
      };
      let viewerReaction: EventWallReaction | null = null;
      for (const reaction of reactions) {
        if (!reaction._id.postId.equals(row._id)) continue;
        counts[reaction._id.emoji] = reaction.count;
        if (reaction.selected) viewerReaction = reaction._id.emoji;
      }
      return {
        id,
        author: this.author(row, profiles),
        caption: row.caption,
        createdAt: row.createdAt,
        photos: row.photos,
        commentCount: commentsByPost.get(id) ?? 0,
        reactions: counts,
        viewerReaction,
      };
    });
  }

  private async wallPost(eventId: string, id: string, blocked: string[]) {
    const post = await this.repository.post(eventId, toId(id), blocked);
    if (!post) throw new CommunityError(404, "EVENT_WALL_POST_NOT_FOUND");
    return post;
  }

  private async postPhotos(eventId: string, actor: string, photoIds: string[]) {
    if (!photoIds.length) return [];
    const ids = photoIds.map(toId);
    const photos = await this.repository.photosForOwner(eventId, ids, actor);
    return ids.map((id) => {
      const photo = photos.find((row) => id.equals(row._id));
      if (
        !photo ||
        (!photo.postId && (!photo.expiresAt || photo.expiresAt.getTime() <= Date.now()))
      )
        throw new CommunityError(409, "EVENT_WALL_PHOTO_UNAVAILABLE");
      return photo;
    });
  }

  async publicationPaths(eventId: string, actor: string, ids: string[]) {
    await this.authorize(eventId, actor, "manage");
    const photos = await this.postPhotos(eventId, actor, ids);
    return photos
      .filter((photo) => !photo.postId)
      .flatMap(({ paths }) => [paths.full, paths.thumbnail]);
  }

  async publish(
    eventId: string,
    actor: string,
    input: { caption: string; photoIds: string[] },
  ): Promise<EventWallPost> {
    const role = await this.authorize(eventId, actor, "manage", true);
    const photos = await this.postPhotos(eventId, actor, input.photoIds);
    const linked = photos.find(({ postId }) => postId)?.postId;
    if (linked) {
      const existing = await this.wallPost(eventId, linked.toHexString(), []);
      if (
        existing.authorId !== actor ||
        existing.caption !== input.caption ||
        existing.photos.length !== photos.length ||
        !photos.every(
          (photo, index) =>
            linked.equals(photo.postId) && existing.photos[index]?.id === photo._id.toHexString(),
        )
      )
        throw new CommunityError(409, "EVENT_WALL_PHOTO_UNAVAILABLE");
      return (
        await this.projectPosts(eventId, actor, await this.relationships.getBlockedUserIds(actor), [
          existing,
        ])
      )[0];
    }
    const post: StoredWallPost = {
      _id: new ObjectId(),
      eventId,
      authorId: actor,
      role,
      createdAt: new Date().toISOString(),
      caption: input.caption,
      photos: photos.map(photoProjection),
    };
    await this.repository.insertPost(post);
    if (photos.length)
      await this.repository.updatePhotos(
        eventId,
        photos.map(({ _id }) => _id),
        { $set: { postId: post._id }, $unset: { expiresAt: "" } },
      );
    return (await this.projectPosts(eventId, actor, [], [post]))[0];
  }

  private commentProjection(
    row: StoredWallComment,
    profiles: Awaited<ReturnType<EventSocialService["profiles"]>>,
  ): EventWallComment {
    return {
      id: row._id.toHexString(),
      author: this.author(row, profiles),
      text: row.text,
      createdAt: row.createdAt,
    };
  }

  async comments(eventId: string, actor: string, postId: string, query: CursorPage) {
    await this.authorize(eventId, actor, "wall");
    const blocked = await this.relationships.getBlockedUserIds(actor);
    const post = await this.wallPost(eventId, postId, blocked);
    const rows = await this.repository.commentsPage(
      eventId,
      post._id,
      blocked,
      query.limit,
      query.cursor ? toId(query.cursor) : undefined,
    );
    const profiles = await this.profiles(rows);
    return page(rows, query.limit, (comments) =>
      comments.map((row) => this.commentProjection(row, profiles)),
    );
  }

  async comment(eventId: string, actor: string, postId: string, text: string) {
    const role = await this.authorize(eventId, actor, "wall", true);
    const post = await this.wallPost(
      eventId,
      postId,
      await this.relationships.getBlockedUserIds(actor),
    );
    const now = new Date();
    const earliestAllowed = new Date(now.getTime() - EVENT_WALL_COMMENT_INTERVAL_MS + 1);
    if (
      (await this.repository.commentsSince(
        eventId,
        actor,
        earliestAllowed.toISOString(),
        1,
        post._id,
      )) > 0 ||
      (await this.repository.commentsSince(
        eventId,
        actor,
        new Date(now.getTime() - 60_000).toISOString(),
        30,
      )) >= 30
    )
      throw new CommunityError(429, "EVENT_WALL_COMMENT_RATE_LIMIT");
    const row: StoredWallComment = {
      _id: new ObjectId(),
      eventId,
      postId: post._id,
      authorId: actor,
      role,
      createdAt: now.toISOString(),
      text,
    };
    await this.repository.insertComment(row);
    return this.commentProjection(row, await this.profiles([row]));
  }

  async react(eventId: string, actor: string, postId: string, emoji: EventWallReaction | null) {
    await this.authorize(eventId, actor, "wall", true);
    const blocked = await this.relationships.getBlockedUserIds(actor);
    const post = await this.wallPost(eventId, postId, blocked);
    await this.repository.setReaction(eventId, post._id, actor, emoji);
    return (await this.projectPosts(eventId, actor, blocked, [post]))[0];
  }

  async deletePost(eventId: string, actor: string, postId: string) {
    await this.authorize(eventId, actor, "manage", true);
    const post = await this.wallPost(eventId, postId, []);
    await this.repository.removePost(eventId, post._id, new Date());
    return { deleted: true as const };
  }

  async checkUpload(eventId: string, actor: string) {
    await this.authorize(eventId, actor, "manage");
    if (!eventWallStorageConfigured())
      throw new CommunityError(503, "EVENT_PHOTO_STORAGE_UNAVAILABLE");
  }

  async reservePhoto(eventId: string, actor: string, dimensions: PhotoDimensions) {
    await this.authorize(eventId, actor, "manage", true);
    if ((await this.repository.photoCount(eventId)) >= EVENT_WALL_EVENT_PHOTOS)
      throw new CommunityError(409, "EVENT_WALL_PHOTO_LIMIT");
    const _id = new ObjectId();
    const photo: StoredWallPhoto = {
      _id,
      eventId,
      ownerId: actor,
      paths: wallPhotoPaths(eventId, _id.toHexString()),
      ...dimensions,
      ready: false,
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
    };
    await this.repository.insertPhoto(photo);
    return photo;
  }

  async completeUpload(eventId: string, actor: string, photo: StoredWallPhoto) {
    await this.authorize(eventId, actor, "manage", true);
    await this.repository.updatePhotos(eventId, [photo._id], { $set: { ready: true } });
    return photoProjection(photo);
  }

  async photoPath(eventId: string, actor: string, id: string, size: "full" | "thumbnail") {
    await this.authorize(eventId, actor, "wall");
    const photo = await this.repository.photo(eventId, toId(id));
    if (!photo?.postId) throw new CommunityError(404, "EVENT_PHOTO_NOT_FOUND");
    await this.wallPost(
      eventId,
      photo.postId.toHexString(),
      await this.relationships.getBlockedUserIds(actor),
    );
    return photo.paths[size];
  }
}
