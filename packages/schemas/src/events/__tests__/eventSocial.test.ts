import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createEventWallCommentSchema,
  createEventWallPostSchema,
  EVENT_CHAT_TEXT_LIMIT,
  EVENT_WALL_POST_PHOTOS,
  eventChatPageQuerySchema,
  eventSocialPageQuerySchema,
  eventWallPhotoQuerySchema,
  readEventChatSchema,
  sendEventChatMessageSchema,
  setEventWallReactionSchema,
  uploadEventWallPhotoSchema,
} from "../dto/eventSocial";

const id = "6789abcdef0123456789abcd";
const clientId = "11111111-1111-4111-8111-111111111111";

describe("event social inputs", () => {
  it("uses a single validated cursor and a bounded page size", () => {
    expect(eventChatPageQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(eventChatPageQuerySchema.parse({ after: id, limit: "50" })).toEqual({
      after: id,
      limit: 50,
    });
    expect(eventChatPageQuerySchema.parse({ before: id })).toEqual({ before: id, limit: 20 });
    for (const invalid of [{ before: id, after: id }, { before: "a" }, { limit: 51 }]) {
      expect(eventChatPageQuerySchema.safeParse(invalid).success).toBe(false);
    }
    expect(eventSocialPageQuerySchema.parse({ cursor: id })).toEqual({ cursor: id, limit: 20 });
    expect(eventSocialPageQuerySchema.safeParse({ cursor: "", limit: 0 }).success).toBe(false);
  });

  it("rejects forged identities, empty messages and oversize text", () => {
    expect(sendEventChatMessageSchema.parse({ clientId, text: " Hello  " })).toEqual({
      clientId,
      text: "Hello",
    });
    for (const invalid of [
      { clientId, text: "  " },
      { clientId: "bad", text: "Hello" },
      { clientId, text: "x".repeat(EVENT_CHAT_TEXT_LIMIT + 1) },
      { clientId, text: "Hello", author: "other" },
    ]) {
      expect(sendEventChatMessageSchema.safeParse(invalid).success).toBe(false);
    }
    expect(readEventChatSchema.parse({ throughId: id })).toEqual({ throughId: id });
    expect(readEventChatSchema.safeParse({ throughId: "../other" }).success).toBe(false);
    expect(createEventWallCommentSchema.parse({ text: " Great game " })).toEqual({
      text: "Great game",
    });
  });

  it("requires a caption or unique photo IDs and normalizes omitted fields", () => {
    expect(z.toJSONSchema(createEventWallPostSchema, { io: "input" })).toMatchObject({
      anyOf: [{ required: ["caption"] }, { required: ["photoIds"] }],
    });
    expect(createEventWallPostSchema.parse({ caption: " Our first game " })).toEqual({
      caption: "Our first game",
      photoIds: [],
    });
    expect(createEventWallPostSchema.parse({ photoIds: [id] })).toEqual({
      caption: "",
      photoIds: [id],
    });
    expect(createEventWallPostSchema.parse({ caption: " ", photoIds: [id] })).toEqual({
      caption: "",
      photoIds: [id],
    });
    expect(createEventWallPostSchema.safeParse({}).success).toBe(false);
    for (const photos of [[], [id, id], new Array(EVENT_WALL_POST_PHOTOS + 1).fill(id)]) {
      expect(createEventWallPostSchema.safeParse({ caption: "", photoIds: photos }).success).toBe(
        false,
      );
    }
  });

  it("requires supported reactions and variants", () => {
    for (const emoji of ["like", "love", "celebrate", "trophy", null]) {
      expect(setEventWallReactionSchema.parse({ emoji })).toEqual({ emoji });
    }
    expect(setEventWallReactionSchema.safeParse({ emoji: "custom" }).success).toBe(false);
    expect(uploadEventWallPhotoSchema.safeParse({ base64: "bm90IGltYWdl" }).success).toBe(true);
    expect(uploadEventWallPhotoSchema.safeParse({ base64: "invalid!?" }).success).toBe(false);
    expect(eventWallPhotoQuerySchema.parse({})).toEqual({ size: "thumbnail" });
    expect(eventWallPhotoQuerySchema.parse({ size: "full" })).toEqual({ size: "full" });
    expect(eventWallPhotoQuerySchema.safeParse({ size: "raw" }).success).toBe(false);
  });
});
