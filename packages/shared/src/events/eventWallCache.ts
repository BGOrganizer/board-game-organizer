import type {
  EventSocialPage,
  EventWallPost,
  EventWallReaction,
} from "@board-game-organizer/schemas";
import type { InfiniteData } from "@tanstack/react-query";

type WallPages<T> = InfiniteData<EventSocialPage<T>, string>;

export function updatePages<T>(data: unknown, update: (items: T[], index: number) => T[]) {
  const pages = data as WallPages<T> | undefined;
  if (!pages) return pages;
  return {
    ...pages,
    pages: pages.pages.map((page, index) => ({ ...page, items: update(page.items, index) })),
  };
}

export function insertWallReceipt<T extends { id: string }>(data: unknown, receipt: T) {
  const pages = data as WallPages<T> | undefined;
  // Receipt IDs can serve as an older-page boundary until the first server page finishes loading.
  if (!pages) return { pages: [{ items: [receipt], nextCursor: receipt.id }], pageParams: [""] };
  const exists = pages.pages.some((page) => page.items.some(({ id }) => id === receipt.id));
  return updatePages<T>(pages, (items, index) =>
    exists
      ? items.map((item) => (item.id === receipt.id ? receipt : item))
      : index === 0
        ? [receipt, ...items]
        : items,
  );
}

export function postChange(postId: string, update: (post: EventWallPost) => EventWallPost) {
  return (data: unknown) =>
    updatePages<EventWallPost>(data, (items) =>
      items.map((item) => (item.id === postId ? update(item) : item)),
    );
}

export function removeWallPost(data: unknown, postId: string) {
  return updatePages<EventWallPost>(data, (items) => items.filter(({ id }) => id !== postId));
}

export const emptyReactions = { like: 0, love: 0, celebrate: 0, trophy: 0 };

export function setViewerReaction(post: EventWallPost, reaction: EventWallReaction | null) {
  if (post.viewerReaction === reaction) return post;
  const reactions = { ...post.reactions };
  if (post.viewerReaction)
    reactions[post.viewerReaction] = Math.max(0, reactions[post.viewerReaction] - 1);
  if (reaction) reactions[reaction]++;
  return { ...post, viewerReaction: reaction, reactions };
}
