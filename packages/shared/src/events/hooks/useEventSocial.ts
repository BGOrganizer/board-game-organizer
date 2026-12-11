"use client";

import type {
  EventChatMessage,
  EventSocialAccess,
  EventSocialPage,
  EventWallComment,
  EventWallPhoto,
  EventWallPost,
  EventWallReaction,
} from "@board-game-organizer/schemas";
import {
  hashKey,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useRef } from "react";
import { withProtectionBypass } from "../../common/api";
import { withClientRequestId } from "../../common/clientMutation";
import {
  beginOptimisticOperation,
  optimisticMutationSignal,
} from "../../common/optimisticOperation";
import {
  CommunityApiError,
  type CommunityApiOptions,
  communityAccessDenied,
  communityRequest,
} from "../../community/communityApi";
import { useRecordListWindow } from "./useRecordListWindow";

const pageSize = 20;
const route = (eventId: string) => `events/${encodeURIComponent(eventId)}/social`;
const socialKey = (options: CommunityApiOptions, eventId: string) =>
  ["event-social", options.apiUrl, options.userId, eventId] as const;
type SocialKey = ReturnType<typeof socialKey>;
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

export function useEventSocialAccess(options: CommunityApiOptions, eventId: string) {
  return useQuery({
    queryKey: eventSocialAccessQueryKey(options, eventId),
    queryFn: ({ signal }) =>
      communityRequest<EventSocialAccess>(options, route(eventId), "GET", undefined, signal),
    enabled: enabled(options, eventId),
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.data?.canChat ? 30_000 : false),
    retry: retryRead,
  });
}

function useSocialMutation<T, R>(
  key: SocialKey,
  name: string,
  run: (input: T, signal: AbortSignal) => Promise<R>,
  receive?: (receipt: R, input: T) => void,
) {
  const client = useQueryClient();
  const mutationKey = [...key, name] as const;
  const identity = hashKey(mutationKey);
  const owner = useRef(identity);
  owner.current = identity;
  return useMutation({
    mutationKey,
    scope: { id: identity },
    onMutate: () => {
      if (owner.current !== identity) throw new Error("MUTATION_OWNER_CHANGED");
      return beginOptimisticOperation(
        client,
        mutationKey,
        { queryKey: key, predicate: () => false },
        undefined,
        [],
        undefined,
        identity,
      );
    },
    mutationFn: async (input: T, { mutationKey }) => {
      const signal = await optimisticMutationSignal(client, mutationKey, input);
      if (owner.current !== identity) throw new Error("MUTATION_OWNER_CHANGED");
      return run(input, signal);
    },
    onSuccess: (receipt, input, operation) => {
      if (operation?.active && owner.current === identity) receive?.(receipt, input);
      operation?.commit();
    },
    onError: (error, _input, operation) => {
      if (operation?.active && communityAccessDenied(error))
        void client.invalidateQueries({ queryKey: key });
      operation?.rollback();
    },
  });
}

function mergeMessages(first: readonly EventChatMessage[], second: readonly EventChatMessage[]) {
  return [...new Map([...first, ...second].map((row) => [row.id, row])).values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function useEventChat(options: CommunityApiOptions, eventId: string, active: boolean) {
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
    async (text: string, signal) =>
      communityRequest<EventChatMessage>(
        options,
        chat,
        "POST",
        {
          text,
          clientId: withClientRequestId<{ clientRequestId?: string }>({}).clientRequestId,
        },
        signal,
      ),
    (receipt) => {
      client.setQueryData<ChatSnapshot>(queryKey, (page) => ({
        ...page,
        items: mergeMessages(page?.items ?? [], [receipt]),
        nextCursor: page?.nextCursor ?? null,
      }));
    },
  );
  const markRead = useSocialMutation(
    key,
    "read-chat",
    (throughId: string, signal) =>
      communityRequest<unknown>(options, `${chat}/read`, "PATCH", { throughId }, signal),
    () => {
      void client.invalidateQueries({
        queryKey: eventSocialAccessQueryKey(options, eventId),
        exact: true,
      });
    },
  );
  const messages = useMemo(() => {
    if (communityAccessDenied(q.error) || communityAccessDenied(older.error)) return [];
    return mergeMessages(
      older.data?.pages.flatMap((page) => page.items) ?? [],
      q.data?.items ?? [],
    );
  }, [q.data, q.error, older.data, older.error]);
  return {
    messages,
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

export function useEventWall(options: CommunityApiOptions, eventId: string, active: boolean) {
  const client = useQueryClient();
  const key = socialKey(options, eventId);
  const postsKey = [...key, "posts"] as const;
  const path = `${route(eventId)}/posts`;
  const { list, items } = useWallPage<EventWallPost>(
    options,
    postsKey,
    active && enabled(options, eventId),
    path,
  );
  const invalidate = () => {
    void client.invalidateQueries({ queryKey: postsKey, exact: true });
  };
  const publish = useSocialMutation(
    key,
    "publish-post",
    (input: { caption: string; photoIds: string[] }, signal) =>
      communityRequest<EventWallPost>(options, path, "POST", input, signal),
    invalidate,
  );
  const uploadPhoto = useSocialMutation(key, "upload-photo", (base64: string, signal) =>
    communityRequest<EventWallPhoto>(
      options,
      `${route(eventId)}/photos`,
      "POST",
      { base64 },
      signal,
    ),
  );
  const reactToPost = useSocialMutation(
    key,
    "react-to-post",
    ({ postId, emoji }: { postId: string; emoji: EventWallReaction | null }, signal) =>
      communityRequest<EventWallPost>(
        options,
        `${path}/${encodeURIComponent(postId)}/reaction`,
        "PUT",
        { emoji },
        signal,
      ),
    invalidate,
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
    invalidate,
  );
  return { posts: items, list, publish, uploadPhoto, reactToPost, deletePost };
}

export function useEventWallComments(
  options: CommunityApiOptions,
  eventId: string,
  postId: string,
  active: boolean,
) {
  const client = useQueryClient();
  const key = socialKey(options, eventId);
  const commentsKey = [...key, "comments", postId] as const;
  const path = `${route(eventId)}/posts/${encodeURIComponent(postId)}/comments`;
  const { list, items } = useWallPage<EventWallComment>(
    options,
    commentsKey,
    active && enabled(options, eventId) && Boolean(postId),
    path,
  );
  const addComment = useSocialMutation(
    key,
    `comment-${postId}`,
    (text: string, signal) =>
      communityRequest<EventWallComment>(options, path, "POST", { text }, signal),
    () => {
      void client.invalidateQueries({ queryKey: commentsKey, exact: true });
      void client.invalidateQueries({ queryKey: [...key, "posts"], exact: true });
    },
  );
  return { comments: items, list, addComment };
}
