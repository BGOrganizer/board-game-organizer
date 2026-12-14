"use client";

import type {
  EventChatMessage,
  EventSocialAccess,
  EventSocialPage,
  EventSocialUser,
  EventWallComment,
  EventWallPhoto,
  EventWallPost,
  EventWallReaction,
} from "@board-game-organizer/schemas";
import { hashKey, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { withProtectionBypass } from "../../common/api";
import { updateOptimisticBase } from "../../common/optimisticOperation";
import type { UserProfile } from "../../common/types";
import {
  CommunityApiError,
  type CommunityApiOptions,
  communityAccessDenied,
  communityRequest,
} from "../../community/communityApi";
import { profileQueryOptions } from "../../profile/hooks/useProfile";
import {
  emptyReactions,
  insertWallReceipt,
  postChange,
  removeWallPost,
  setViewerReaction,
} from "../eventWallCache";
import { usePendingSocialRows, useSocialMutation } from "./useEventSocialMutation";
import { useRecordListWindow } from "./useRecordListWindow";
import { useWallCommentCooldown } from "./useWallCommentCooldown";

const pageSize = 20;
const route = (eventId: string) => `events/${encodeURIComponent(eventId)}/social`;
const socialKey = (options: CommunityApiOptions, eventId: string) =>
  ["event-social", options.apiUrl, options.userId, eventId] as const;
export type EventSocialDisplayAuthor = Omit<EventSocialUser, "role"> & {
  role?: EventSocialUser["role"];
};
export type EventSocialDisplayRow<T extends { author: EventSocialUser }> =
  | (T & { pending?: never })
  | (Omit<T, "author"> & { author: EventSocialDisplayAuthor; pending: true });
const enabled = (options: CommunityApiOptions, eventId: string) =>
  Boolean(options.apiUrl && options.userId && eventId && options.enabled !== false);
const retryRead = (count: number, error: Error) => !communityAccessDenied(error) && count < 1;
function pagePath(path: string, key: "after" | "before" | "cursor", cursor?: string | null) {
  const params = new URLSearchParams({ limit: String(pageSize) });
  if (cursor) params.set(key, cursor);
  return `${path}?${params}`;
}

export async function eventWallPhotoRequest(
  options: CommunityApiOptions,
  eventId: string,
  photoId: string,
  size: "thumbnail" | "full" = "thumbnail",
) {
  if (!options.userId) throw new CommunityApiError(401, "Unauthorized");
  const token = await options.getToken();
  if (!token) throw new CommunityApiError(401, "Unauthorized");
  return {
    url: withProtectionBypass(
      `${options.apiUrl}/api/${route(eventId)}/photos/${encodeURIComponent(photoId)}?size=${size}`,
      options.protectionBypass,
    ),
    headers: { Authorization: `Bearer ${token}` },
  };
}

export function eventSocialAccessQueryKey(options: CommunityApiOptions, eventId: string) {
  return [...socialKey(options, eventId), "access"] as const;
}

export function useEventSocialAccess(
  options: CommunityApiOptions,
  eventId: string,
  observedAccessAt = 0,
) {
  return useQuery({
    queryKey: eventSocialAccessQueryKey(options, eventId),
    queryFn: ({ signal }) =>
      communityRequest<EventSocialAccess>(options, route(eventId), "GET", undefined, signal),
    enabled: enabled(options, eventId),
    staleTime: 30_000,
    refetchOnMount: ({ state }) => (observedAccessAt > state.dataUpdatedAt ? "always" : true),
    refetchInterval: (query) => (query.state.data?.canChat ? 30_000 : false),
    retry: retryRead,
  });
}

function pendingAuthor(
  client: ReturnType<typeof useQueryClient>,
  options: CommunityApiOptions,
  eventId: string,
  supplied?: EventSocialUser,
): EventSocialDisplayAuthor {
  const profile = client.getQueryData<UserProfile>(profileQueryOptions(options).queryKey);
  const own = profile?.id === options.userId ? profile : undefined;
  const display = supplied?.id === options.userId ? supplied : undefined;
  const access = client.getQueryData<EventSocialAccess & { role?: EventSocialUser["role"] }>(
    eventSocialAccessQueryKey(options, eventId),
  );
  return {
    id: options.userId ?? "",
    username: display?.username ?? own?.username ?? "",
    avatarUrl: display?.avatarUrl ?? own?.avatarUrl,
    role: access?.role ?? display?.role,
  };
}

function mergeMessages(first: readonly EventChatMessage[], second: readonly EventChatMessage[]) {
  return [...new Map([...first, ...second].map((row) => [row.id, row])).values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function useEventChat(
  options: CommunityApiOptions,
  eventId: string,
  active: boolean,
  author?: EventSocialUser,
) {
  const client = useQueryClient();
  const key = socialKey(options, eventId);
  const queryKey = [...key, "chat"] as const;
  const chat = `${route(eventId)}/chat`;
  type ChatSnapshot = EventSocialPage<EventChatMessage> & {
    latestFetchedId?: string;
    moreRecent?: boolean;
  };
  const q = useQuery<ChatSnapshot>({
    queryKey,
    enabled: active && enabled(options, eventId),
    refetchInterval: (query) => (active ? (query.state.data?.moreRecent ? 1_000 : 6_000) : false),
    retry: retryRead,
    queryFn: async ({ signal }): Promise<ChatSnapshot> => {
      const current = client.getQueryData<ChatSnapshot>(queryKey);
      const after = current?.latestFetchedId;
      const page = await communityRequest<EventSocialPage<EventChatMessage>>(
        options,
        pagePath(chat, "after", after),
        "GET",
        undefined,
        signal,
      );
      if (!current || !after) return { ...page, latestFetchedId: page.items.at(-1)?.id };
      return {
        items: mergeMessages(current.items, page.items),
        nextCursor: current.nextCursor,
        latestFetchedId: page.items.at(-1)?.id ?? after,
        moreRecent: Boolean(page.nextCursor),
      };
    },
  });
  const historyKey = [...key, "chat-history"] as const;
  const older = useInfiniteQuery({
    queryKey: historyKey,
    enabled: false,
    initialPageParam: q.data?.nextCursor ?? "",
    queryFn: ({ pageParam, signal }) =>
      communityRequest<EventSocialPage<EventChatMessage>>(
        options,
        pagePath(chat, "before", pageParam),
        "GET",
        undefined,
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: retryRead,
  });
  const send = useSocialMutation(
    key,
    "send-message",
    (text: string, signal, clientId) =>
      communityRequest<EventChatMessage>(options, chat, "POST", { text, clientId }, signal),
    (receipt) => {
      updateOptimisticBase(client, queryKey, (data) => {
        const page = data as ChatSnapshot | undefined;
        return {
          ...page,
          items: mergeMessages(page?.items ?? [], [receipt]),
          nextCursor: page?.nextCursor ?? null,
        };
      });
    },
    { filters: { queryKey, exact: true }, correlate: true },
    { action: "send_event_chat_message", callbacks: options.feedback },
  );
  const accessKey = eventSocialAccessQueryKey(options, eventId);
  const refreshAccess = () => client.invalidateQueries({ queryKey: accessKey, exact: true });
  const markRead = useSocialMutation(
    key,
    "read-chat",
    (throughId: string, signal) =>
      communityRequest<{ throughId?: string; unreadChat?: boolean }>(
        options,
        `${chat}/read`,
        "PATCH",
        { throughId },
        signal,
      ),
    (receipt, throughId) => {
      const { unreadChat } = receipt;
      // Older API builds only acknowledge the write. Keep the dot projection until
      // their follow-up read establishes the authoritative unread state.
      if (receipt.throughId !== throughId || typeof unreadChat !== "boolean")
        return refreshAccess();
      updateOptimisticBase(client, accessKey, (data) => {
        const current = data as EventSocialAccess | undefined;
        return current?.canChat ? { ...current, unreadChat } : current;
      });
      void refreshAccess();
    },
    {
      filters: { queryKey: accessKey, exact: true },
      change: (throughId) => (data) => {
        const access = data as EventSocialAccess | undefined;
        const snapshot = client.getQueryData<ChatSnapshot>(queryKey);
        return access?.unreadChat &&
          access.canChat &&
          snapshot?.latestFetchedId === throughId &&
          !snapshot.moreRecent
          ? { ...access, unreadChat: false }
          : data;
      },
    },
  );
  const denied = communityAccessDenied(q.error) || communityAccessDenied(older.error);
  const confirmedMessages = useMemo(() => {
    if (denied) return [];
    return mergeMessages(
      older.data?.pages.flatMap((page) => page.items) ?? [],
      q.data?.items ?? [],
    );
  }, [q.data, denied, older.data]);
  const pending = usePendingSocialRows<string>(
    key,
    "send-message",
    active && enabled(options, eventId) && !denied,
  );
  const messages: EventSocialDisplayRow<EventChatMessage>[] = pending.length
    ? [
        ...confirmedMessages,
        ...pending.flatMap((draft): EventSocialDisplayRow<EventChatMessage>[] => {
          if (
            confirmedMessages.some(
              (message) =>
                message.id === draft.confirmedId ||
                (draft.clientId &&
                  message.clientId === draft.clientId &&
                  message.author.id === options.userId),
            )
          )
            return [];
          return [
            {
              id: draft.id,
              createdAt: draft.createdAt,
              text: draft.input.trim(),
              author: pendingAuthor(client, options, eventId, author),
              pending: true,
            },
          ];
        }),
      ]
    : confirmedMessages;
  return {
    messages,
    lastConfirmedMessageId: confirmedMessages.at(-1)?.id,
    hasOlder: older.data ? older.hasNextPage : Boolean(q.data?.nextCursor),
    loadOlder: () => older.fetchNextPage({ cancelRefetch: false }),
    loadingOlder: older.isFetching,
    olderError: older.isError,
    isPending: q.isPending,
    isError: q.isError,
    error: q.error ?? older.error,
    refetch: q.refetch,
    send,
    markRead,
  };
}

function useWallPage<T>(
  options: CommunityApiOptions,
  key: readonly unknown[],
  canLoad: boolean,
  path: string,
) {
  const list = useInfiniteQuery({
    queryKey: key,
    enabled: canLoad,
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      communityRequest<EventSocialPage<T>>(
        options,
        pagePath(path, "cursor", pageParam),
        "GET",
        undefined,
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: retryRead,
  });
  const window = useRecordListWindow({
    scope: hashKey(key),
    pages: list.data?.pages,
    hasNextPage: list.hasNextPage,
    isFetching: list.isFetching,
    fetchNextPage: () => list.fetchNextPage({ cancelRefetch: false }),
  });
  return {
    list: { ...list, ...window },
    items: communityAccessDenied(list.error) ? [] : window.items,
  };
}

type UploadWallPhoto = (base64: string) => Promise<EventWallPhoto>;
type WallPhotoPreview = { key: string; uri?: string };
type WallPhotoDraft = WallPhotoPreview & {
  upload: (send: UploadWallPhoto) => Promise<EventWallPhoto>;
};
type PublishWallPost = {
  caption: string;
  draftPhotos: readonly WallPhotoDraft[];
  isActive?: () => boolean;
};
type EventWallDisplayPost = EventSocialDisplayRow<EventWallPost> & {
  localPhotos?: WallPhotoPreview[];
};
type WallReactionChange = { postId: string; emoji: EventWallReaction | null };

export function useEventWall(
  options: CommunityApiOptions,
  eventId: string,
  active: boolean,
  author?: EventSocialUser,
) {
  const client = useQueryClient();
  const key = socialKey(options, eventId);
  const postsKey = [...key, "posts"] as const;
  const filters = { queryKey: postsKey, exact: true };
  const path = `${route(eventId)}/posts`;
  const canLoad = active && enabled(options, eventId);
  const { list, items } = useWallPage<EventWallPost>(options, postsKey, canLoad, path);
  const invalidate = () => client.invalidateQueries(filters);
  const publish = useSocialMutation(
    key,
    "publish-post",
    async (input: PublishWallPost, signal) => {
      const ensureActive = () => {
        if (signal.aborted || input.isActive?.() === false)
          throw Object.assign(new Error("Aborted"), { name: "AbortError" });
      };
      const photoIds: string[] = [];
      for (const draft of input.draftPhotos) {
        ensureActive();
        const photo = await draft.upload((base64) => {
          ensureActive();
          return communityRequest<EventWallPhoto>(
            options,
            `${route(eventId)}/photos`,
            "POST",
            { base64 },
            signal,
          );
        });
        photoIds.push(photo.id);
      }
      ensureActive();
      return communityRequest<EventWallPost>(
        options,
        path,
        "POST",
        { caption: input.caption, photoIds },
        signal,
      );
    },
    (receipt) => {
      updateOptimisticBase(client, postsKey, (data) => insertWallReceipt(data, receipt));
      void invalidate();
    },
    { filters },
    { action: "publish_event_wall_post", callbacks: options.feedback },
  );
  const reactToPost = useSocialMutation(
    key,
    "react-to-post",
    ({ postId, emoji }: WallReactionChange, signal) =>
      communityRequest<EventWallPost>(
        options,
        `${path}/${encodeURIComponent(postId)}/reaction`,
        "PUT",
        { emoji },
        signal,
      ),
    (receipt, input) => {
      updateOptimisticBase(
        client,
        postsKey,
        postChange(input.postId, () => receipt),
      );
      void invalidate();
    },
    {
      filters,
      change: (input) => postChange(input.postId, (post) => setViewerReaction(post, input.emoji)),
    },
    { action: "react_to_event_wall_post", callbacks: options.feedback },
  );
  const deletePost = useSocialMutation(
    key,
    "delete-post",
    (postId: string, signal) =>
      communityRequest<{ deleted: true }>(
        options,
        `${path}/${encodeURIComponent(postId)}`,
        "DELETE",
        undefined,
        signal,
      ),
    (_receipt, postId) => {
      updateOptimisticBase(client, postsKey, (data) => removeWallPost(data, postId));
      void invalidate();
    },
    { filters, change: (postId) => (data) => removeWallPost(data, postId) },
    { action: "delete_event_wall_post", callbacks: options.feedback },
  );
  const pending = usePendingSocialRows<PublishWallPost>(
    key,
    "publish-post",
    canLoad && !communityAccessDenied(list.error),
  );
  const posts: EventWallDisplayPost[] = pending.length
    ? [
        ...pending.reverse().flatMap((draft): EventWallDisplayPost[] =>
          items.some(({ id }) => id === draft.confirmedId)
            ? []
            : [
                {
                  id: draft.id,
                  createdAt: draft.createdAt,
                  caption: draft.input.caption.trim(),
                  author: pendingAuthor(client, options, eventId, author),
                  photos: [],
                  localPhotos: draft.input.draftPhotos.map(({ key, uri }) => ({ key, uri })),
                  commentCount: 0,
                  reactions: emptyReactions,
                  viewerReaction: null,
                  pending: true,
                },
              ],
        ),
        ...items,
      ]
    : items;
  const pendingReactions = usePendingSocialRows<WallReactionChange>(
    key,
    "react-to-post",
    canLoad && !communityAccessDenied(list.error),
  );
  const lockedPostIds = new Set(pendingReactions.map(({ input }) => input.postId));
  return { posts, list, publish, reactToPost, deletePost, lockedPostIds };
}

export function useEventWallComments(
  options: CommunityApiOptions,
  eventId: string,
  postId: string,
  active: boolean,
  author?: EventSocialUser,
) {
  const client = useQueryClient();
  const key = socialKey(options, eventId);
  const commentsKey = [...key, "comments", postId] as const;
  const filters = { queryKey: commentsKey, exact: true };
  const path = `${route(eventId)}/posts/${encodeURIComponent(postId)}/comments`;
  const canLoad = active && enabled(options, eventId) && Boolean(postId);
  const action = `comment-${postId}`;
  const { list, items } = useWallPage<EventWallComment>(options, commentsKey, canLoad, path);
  const { coolingDown, startCooldown } = useWallCommentCooldown();
  const addComment = useSocialMutation(
    key,
    action,
    (text: string, signal) =>
      communityRequest<EventWallComment>(options, path, "POST", { text }, signal),
    (receipt) => {
      updateOptimisticBase(client, commentsKey, (data) => insertWallReceipt(data, receipt));
      startCooldown();
      void client.invalidateQueries(filters);
      void client.invalidateQueries({ queryKey: [...key, "posts"], exact: true });
    },
    { filters },
    { action: "add_event_wall_comment", callbacks: options.feedback },
  );
  const pending = usePendingSocialRows<string>(
    key,
    action,
    canLoad && !communityAccessDenied(list.error),
  );
  const comments: EventSocialDisplayRow<EventWallComment>[] = pending.length
    ? [
        ...pending.reverse().flatMap((draft): EventSocialDisplayRow<EventWallComment>[] =>
          items.some(({ id }) => id === draft.confirmedId)
            ? []
            : [
                {
                  id: draft.id,
                  createdAt: draft.createdAt,
                  text: draft.input.trim(),
                  author: pendingAuthor(client, options, eventId, author),
                  pending: true,
                },
              ],
        ),
        ...items,
      ]
    : items;
  return { comments, list, addComment, coolingDown };
}
