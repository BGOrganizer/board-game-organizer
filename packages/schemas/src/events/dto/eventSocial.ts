import { z } from "zod";

export const EVENT_CHAT_TEXT_LIMIT = 1_000;
export const EVENT_WALL_TEXT_LIMIT = 500;
export const EVENT_WALL_COMMENT_INTERVAL_MS = 2_000;
export const EVENT_WALL_PHOTO_BYTES = 2_000_000;
export const EVENT_WALL_EVENT_PHOTOS = 20;
export const EVENT_WALL_POST_PHOTOS = 8;

const socialId = z.string().regex(/^[0-9a-f]{24}$/);
const pageLimit = z.coerce.number().int().min(1).max(50).default(20);
const bypass = z.string().trim().min(1).max(512).optional();
const text = (limit: number) => z.string().trim().min(1).max(limit);
export const eventWallReactionSchema = z.enum(["like", "love", "celebrate", "trophy"]);
export type EventWallReaction = z.infer<typeof eventWallReactionSchema>;
export const eventSocialPageQuerySchema = z.strictObject({
  cursor: socialId.optional(),
  limit: pageLimit,
  "x-vercel-protection-bypass": bypass,
});
export const eventChatPageQuerySchema = z
  .strictObject({
    before: socialId.optional(),
    after: socialId.optional(),
    limit: pageLimit,
    "x-vercel-protection-bypass": bypass,
  })
  .refine(({ before, after }) => !(before && after), "Use only one pagination cursor");
export const sendEventChatMessageSchema = z.strictObject({
  text: text(EVENT_CHAT_TEXT_LIMIT),
  clientId: z.uuid(),
});
export const readEventChatSchema = z.strictObject({ throughId: socialId });
const wallCaption = z.string().trim().max(EVENT_WALL_TEXT_LIMIT);
const wallPhotoIds = z
  .array(socialId)
  .max(EVENT_WALL_POST_PHOTOS)
  .refine((ids) => new Set(ids).size === ids.length);
export const createEventWallPostSchema = z.union([
  z.strictObject({ caption: wallCaption.min(1), photoIds: wallPhotoIds.default([]) }),
  z.strictObject({ caption: wallCaption.default(""), photoIds: wallPhotoIds.min(1) }),
]);
export const createEventWallCommentSchema = z.strictObject({ text: text(EVENT_WALL_TEXT_LIMIT) });
export const setEventWallReactionSchema = z.strictObject({
  emoji: eventWallReactionSchema.nullable(),
});
export const uploadEventWallPhotoSchema = z.strictObject({
  base64: z
    .base64()
    .min(4)
    .max(Math.ceil(EVENT_WALL_PHOTO_BYTES / 3) * 4),
});
export const eventWallPhotoQuerySchema = z.strictObject({
  size: z.enum(["thumbnail", "full"]).default("thumbnail"),
  "x-vercel-protection-bypass": bypass,
});

export interface EventSocialCapabilities {
  canChat: boolean;
  canReadWall: boolean;
  canPost: boolean;
  photoUploadsAvailable: boolean;
  role?: EventSocialUser["role"];
}
export interface EventSocialAccess extends EventSocialCapabilities {
  unreadChat: boolean;
}
export interface EventSocialUser {
  id: string;
  username: string;
  avatarUrl?: string | null;
  role: "admin" | "moderator" | "participant" | "demonstrator";
}
export interface EventChatMessage {
  id: string;
  author: EventSocialUser;
  text: string;
  createdAt: string;
  clientId?: string;
}
export interface EventWallPhoto {
  id: string;
  width: number;
  height: number;
}
export interface EventWallPost {
  id: string;
  author: EventSocialUser;
  caption: string;
  createdAt: string;
  photos: EventWallPhoto[];
  commentCount: number;
  reactions: Record<EventWallReaction, number>;
  viewerReaction: EventWallReaction | null;
}
export interface EventWallComment {
  id: string;
  author: EventSocialUser;
  text: string;
  createdAt: string;
}
export interface EventSocialPage<T> {
  items: T[];
  nextCursor: string | null;
}
