import type { EventWallPost } from "@board-game-organizer/schemas";
import { describe, expect, it } from "vitest";
import {
  emptyReactions,
  insertWallReceipt,
  postChange,
  removeWallPost,
  setViewerReaction,
} from "../eventWallCache";

const post: EventWallPost = {
  id: "first",
  author: { id: "owner", username: "organizer", role: "admin" },
  caption: "Welcome",
  createdAt: "2030-01-01T10:00:00Z",
  photos: [],
  commentCount: 0,
  reactions: emptyReactions,
  viewerReaction: null,
};
const older = { ...post, id: "older" };
const posts = {
  pages: [
    { items: [post], nextCursor: "older" },
    { items: [older], nextCursor: null },
  ],
  pageParams: ["", "older"],
};

describe("wall receipts", () => {
  it("seeds a cold page from the receipt or prepends it only to the first loaded page", () => {
    const receipt = { ...post, id: "new" };
    expect(insertWallReceipt(undefined, receipt)).toEqual({
      pages: [{ items: [receipt], nextCursor: receipt.id }],
      pageParams: [""],
    });
    expect(insertWallReceipt(posts, receipt)).toEqual({
      ...posts,
      pages: [{ items: [receipt, post], nextCursor: "older" }, posts.pages[1]],
    });
  });

  it("replaces a receipt already present on a retained page without moving it or duplicating it", () => {
    const receipt = { ...older, caption: "Updated" };
    expect(insertWallReceipt(posts, receipt)).toEqual({
      ...posts,
      pages: [posts.pages[0], { items: [receipt], nextCursor: null }],
    });
  });

  it("removes a single post without advancing any retained page cursor", () => {
    expect(removeWallPost(posts, older.id)).toEqual({
      ...posts,
      pages: [posts.pages[0], { items: [], nextCursor: null }],
    });
    expect(posts.pages[1].items).toEqual([older]);
  });

  it("leaves an unloaded wall unchanged when projecting a reaction or deletion", () => {
    const applyLove = postChange(older.id, (value) => setViewerReaction(value, "love"));
    expect(applyLove(undefined)).toBeUndefined();
    expect(removeWallPost(undefined, older.id)).toBeUndefined();
  });
});

describe("optimistic wall reactions", () => {
  it("updates only the selected post and reconciles repeat or removed reactions", () => {
    const applyLove = postChange(older.id, (value) => setViewerReaction(value, "love"));
    const changed = applyLove(posts);
    const loved: EventWallPost = {
      ...older,
      viewerReaction: "love",
      reactions: { ...emptyReactions, love: 1 },
    };
    expect(changed).toEqual({
      ...posts,
      pages: [posts.pages[0], { items: [loved], nextCursor: null }],
    });
    expect(setViewerReaction(loved, "love")).toBe(loved);
    expect(setViewerReaction(loved, null)).toEqual(older);
    expect(post.viewerReaction).toBeNull();
  });

  it("moves one reaction to the newly selected option without making any count negative", () => {
    const stale: EventWallPost = { ...post, viewerReaction: "like" };
    expect(setViewerReaction(stale, "trophy")).toEqual({
      ...post,
      viewerReaction: "trophy",
      reactions: { ...emptyReactions, trophy: 1 },
    });
  });
});
