import {
  createEventWallCommentSchema,
  createEventWallPostSchema,
  eventSocialPageQuerySchema,
  eventWallPhotoQuerySchema,
  readEventChatSchema,
  sendEventChatMessageSchema,
  setEventWallReactionSchema,
  uploadEventWallPhotoSchema,
} from "@board-game-organizer/schemas";
import { z } from "zod";
import * as readChat from "@/app/api/events/[eventId]/social/chat/read/route";
import * as chat from "@/app/api/events/[eventId]/social/chat/route";
import * as photo from "@/app/api/events/[eventId]/social/photos/[photoId]/route";
import * as upload from "@/app/api/events/[eventId]/social/photos/route";
import * as comments from "@/app/api/events/[eventId]/social/posts/[postId]/comments/route";
import * as reaction from "@/app/api/events/[eventId]/social/posts/[postId]/reaction/route";
import * as post from "@/app/api/events/[eventId]/social/posts/[postId]/route";
import * as posts from "@/app/api/events/[eventId]/social/posts/route";
import * as access from "@/app/api/events/[eventId]/social/route";
import { defineOperation } from "./operation";

const page = eventSocialPageQuerySchema.omit({ "x-vercel-protection-bypass": true });
const chatPage = z.strictObject({
  limit: page.shape.limit,
  before: page.shape.cursor,
  after: page.shape.cursor,
});
export const eventSocialOperations = [
  defineOperation({
    name: "get_event_social_access",
    description: "Check whether you can read or post in this event's chat and wall.",
    path: "/api/events/[eventId]/social",
    method: "GET",
    handler: access.GET,
  }),
  defineOperation({
    name: "list_event_chat_messages",
    description:
      "Read a limited page of authorized event chat messages, including during planning.",
    path: "/api/events/[eventId]/social/chat",
    method: "GET",
    handler: chat.GET,
    query: chatPage,
  }),
  defineOperation({
    name: "send_event_chat_message",
    description:
      "Send a text message to this event's chat. Confirm the wording and use a UUID clientId.",
    path: "/api/events/[eventId]/social/chat",
    method: "POST",
    handler: chat.POST,
    body: sendEventChatMessageSchema,
  }),
  defineOperation({
    name: "mark_event_chat_read",
    description: "Acknowledge the event chat through a specific message ID that was shown.",
    path: "/api/events/[eventId]/social/chat/read",
    method: "PATCH",
    handler: readChat.PATCH,
    body: readEventChatSchema,
  }),
  defineOperation({
    name: "list_event_wall_posts",
    description:
      "Read posts, photo references and reactions for an authorized confirmed or finished event.",
    path: "/api/events/[eventId]/social/posts",
    method: "GET",
    handler: posts.GET,
    query: page,
  }),
  defineOperation({
    name: "publish_event_wall_post",
    description:
      "Publish a post to an event you manage. Provide text, previously uploaded photo IDs, or both.",
    path: "/api/events/[eventId]/social/posts",
    method: "POST",
    handler: posts.POST,
    body: createEventWallPostSchema,
  }),
  defineOperation({
    name: "delete_event_wall_post",
    description: "Remove a wall post from an event you manage after confirming with the user.",
    path: "/api/events/[eventId]/social/posts/[postId]",
    method: "DELETE",
    handler: post.DELETE,
  }),
  defineOperation({
    name: "list_event_wall_comments",
    description: "Read a page of participant comments for an authorized event wall post.",
    path: "/api/events/[eventId]/social/posts/[postId]/comments",
    method: "GET",
    handler: comments.GET,
    query: page,
  }),
  defineOperation({
    name: "add_event_wall_comment",
    description: "Comment on a post in an event you participate in.",
    path: "/api/events/[eventId]/social/posts/[postId]/comments",
    method: "POST",
    handler: comments.POST,
    body: createEventWallCommentSchema,
  }),
  defineOperation({
    name: "set_event_wall_reaction",
    description: "Add, change or remove your emoji reaction to an event post. Null removes it.",
    path: "/api/events/[eventId]/social/posts/[postId]/reaction",
    method: "PUT",
    handler: reaction.PUT,
    body: setEventWallReactionSchema,
  }),
  defineOperation({
    name: "upload_event_wall_photo",
    description: "Upload one selected photo to an event you manage and obtain its asset ID.",
    path: "/api/events/[eventId]/social/photos",
    method: "POST",
    handler: upload.POST,
    body: uploadEventWallPhotoSchema,
    sensitive: true,
  }),
  defineOperation({
    name: "read_event_wall_photo",
    description: "Render one private event photo after the API verifies the viewer's access.",
    path: "/api/events/[eventId]/social/photos/[photoId]",
    method: "GET",
    handler: photo.GET,
    query: eventWallPhotoQuerySchema.omit({ "x-vercel-protection-bypass": true }),
    sensitive: true,
  }),
];
