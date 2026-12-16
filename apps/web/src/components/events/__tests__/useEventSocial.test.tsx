import type {
  EventChatMessage,
  EventWallComment,
  EventWallPost,
} from "@board-game-organizer/schemas";
import {
  clearSessionQueryCache,
  eventSocialAccessQueryKey,
  eventWallPhotoRequest,
  profileQueryOptions,
  useEventChat,
  useEventSocialAccess,
  useEventWall,
  useEventWallComments,
} from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

const options = {
  apiUrl: "https://api.test",
  userId: "player",
  getToken: vi.fn(async () => "fresh"),
};
const eventId = "event-one";
const ids = [1, 2, 3, 4].map((id) => String(id).padStart(24, "0"));
function message(index: number, text: string): EventChatMessage {
  return {
    id: ids[index],
    text,
    createdAt: `2030-01-01T10:0${index}:00Z`,
    author: { id: "player", username: "player", role: "participant" },
  };
}
const clients: QueryClient[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settled) => {
    resolve = settled;
  });
  return { promise, resolve };
}
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

it("loads older chat pages, sends without jumping the poll cursor, and preserves earlier messages", async () => {
  const feedback = { onOptimisticUpdate: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
  const read = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      expect(body.clientId).toMatch(/^[a-f0-9-]{36}$/);
      return Response.json(message(3, body.text));
    }
    if (init?.method === "PATCH") return Response.json({ throughId: ids[3] });
    if (url.searchParams.get("before") === ids[1]) {
      return Response.json({ items: [message(0, "Earlier")], nextCursor: null });
    }
    if (url.searchParams.get("after") === ids[1]) {
      return Response.json({ items: [message(2, "Unseen"), message(3, "Sent")], nextCursor: null });
    }
    return Response.json({ items: [message(1, "Latest")], nextCursor: ids[1] });
  });
  vi.stubGlobal("fetch", read);
  const model = renderHook(() => useEventChat({ ...options, feedback }, eventId, true), {
    wrapper: wrapper(),
  });
  await waitFor(() =>
    expect(model.result.current.messages.map(({ text }) => text)).toEqual(["Latest"]),
  );
  expect(model.result.current.hasOlder).toBe(true);
  await act(async () => {
    await model.result.current.loadOlder();
  });
  await waitFor(() =>
    expect(model.result.current.messages.map(({ text }) => text)).toEqual(["Earlier", "Latest"]),
  );
  expect(model.result.current.hasOlder).toBe(false);
  await act(async () => {
    await model.result.current.send.mutateAsync("Sent");
  });
  await act(async () => {
    await model.result.current.refetch();
  });
  await waitFor(() =>
    expect(model.result.current.messages.map(({ text }) => text)).toEqual([
      "Earlier",
      "Latest",
      "Unseen",
      "Sent",
    ]),
  );
  await act(async () => {
    await model.result.current.markRead.mutateAsync(ids[3]);
  });
  expect(read).toHaveBeenCalledWith(
    `https://api.test/api/events/${eventId}/social/chat/read`,
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ throughId: ids[3] }) }),
  );
  expect(feedback.onOptimisticUpdate.mock.calls).toEqual([["send_event_chat_message"]]);
  expect(feedback.onSuccess).not.toHaveBeenCalled();
  expect(feedback.onError).not.toHaveBeenCalled();
});

it("keeps independent chat drafts visible and deduplicates a polled receipt ahead of the send response", async () => {
  const fail = deferred<Response>();
  const succeed = deferred<Response>();
  const idsByRequest: string[] = [];
  let polled = false;
  const fetcher = vi.fn(async (_input: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const { clientId } = JSON.parse(String(init.body));
      idsByRequest.push(clientId);
      return idsByRequest.length === 1 ? fail.promise : succeed.promise;
    }
    return Response.json({
      items: polled
        ? [{ ...message(1, "Same text"), clientId: idsByRequest[1] }]
        : [message(0, "Cached")],
      nextCursor: null,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const hookWrapper = wrapper();
  clients.at(-1)?.setQueryData(profileQueryOptions(options).queryKey, {
    id: options.userId,
    username: "cached-player",
  });
  const model = renderHook(() => useEventChat(options, eventId, true), { wrapper: hookWrapper });
  await waitFor(() => expect(model.result.current.lastConfirmedMessageId).toBe(ids[0]));

  const rejected = deferred<unknown>();
  let kept!: Promise<EventChatMessage>;
  act(() => {
    void model.result.current.send.mutateAsync("Same text").catch(rejected.resolve);
    kept = model.result.current.send.mutateAsync("Same text");
  });
  const pending = () => model.result.current.messages.filter((row) => row.pending);
  await waitFor(() => expect(pending()).toHaveLength(2));
  expect(new Set(pending().map((row) => row.id)).size).toBe(2);
  expect(pending()[0].author).toMatchObject({ id: options.userId, username: "cached-player" });
  expect(model.result.current.lastConfirmedMessageId).toBe(ids[0]);
  expect(idsByRequest).toHaveLength(1);

  await act(async () => {
    fail.resolve(Response.json({ error: "FAILED" }, { status: 503 }));
    expect(await rejected.promise).toMatchObject({ status: 503 });
  });
  await waitFor(() => expect(idsByRequest).toHaveLength(2));
  expect(pending()).toHaveLength(1);
  expect(idsByRequest[0]).not.toBe(idsByRequest[1]);
  polled = true;
  await act(async () => {
    await model.result.current.refetch();
  });
  await waitFor(() => {
    expect(pending()).toEqual([]);
    expect(model.result.current.lastConfirmedMessageId).toBe(ids[1]);
  });
  await act(async () => {
    succeed.resolve(Response.json({ ...message(1, "Same text"), clientId: idsByRequest[1] }));
    await kept;
  });
  expect(model.result.current.messages.map(({ id }) => id)).toEqual([ids[0], ids[1]]);
});

it("reuses the chat request identity on an explicit retry after a lost response", async () => {
  const submitted: string[] = [];
  const feedback = { onError: vi.fn() };
  vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
    if (init?.method !== "POST")
      return Response.json({ items: [message(0, "Previous")], nextCursor: null });
    const { clientId, text } = JSON.parse(String(init.body));
    submitted.push(clientId);
    if (submitted.length === 1) throw new TypeError("Connection lost");
    return Response.json({ ...message(1, text), clientId });
  });
  const model = renderHook(() => useEventChat({ ...options, feedback }, eventId, true), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(model.result.current.lastConfirmedMessageId).toBe(ids[0]));
  await act(async () => {
    await expect(model.result.current.send.mutateAsync("See you")).rejects.toThrow(
      "Connection lost",
    );
  });
  expect(model.result.current.messages).toEqual([message(0, "Previous")]);
  expect(feedback.onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "Connection lost" }),
    "verify_saved_changes",
    { rolledBack: false },
  );
  await act(async () => {
    await model.result.current.send.mutateAsync("See you");
  });
  expect(submitted).toEqual([submitted[0], submitted[0]]);
  expect(model.result.current.messages.at(-1)).toMatchObject({ id: ids[1], text: "See you" });
});

it.each([
  ["uses the unread receipt immediately", { unreadChat: true }, true],
  ["keeps the dot cleared through a legacy receipt and its verification read", {}, false],
] as const)("clears chat attention and %s", async (_, receiptFields, unreadBeforeRefresh) => {
  const receipt = deferred<Response>();
  const refresh = deferred<Response>();
  const access = {
    canChat: true,
    canReadWall: true,
    canPost: true,
    unreadChat: true,
    photoUploadsAvailable: true,
  };
  let first = true;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return receipt.promise;
    if (new URL(input).pathname.endsWith("/social/chat"))
      return Response.json({ items: [message(0, "Newest seen")], nextCursor: null });
    if (!first) return refresh.promise;
    first = false;
    return Response.json(access);
  });
  const hookWrapper = wrapper();
  const client = clients.at(-1);
  if (!client) throw new Error("Missing test query client");
  const key = eventSocialAccessQueryKey(options, eventId);
  const model = renderHook(
    () => ({
      chat: useEventChat(options, eventId, true),
      access: useEventSocialAccess(options, eventId),
    }),
    { wrapper: hookWrapper },
  );
  await waitFor(() => {
    expect(model.result.current.chat.lastConfirmedMessageId).toBe(ids[0]);
    expect(model.result.current.access.data?.unreadChat).toBe(true);
  });
  act(() => model.result.current.chat.markRead.mutate(ids[0]));
  await waitFor(() => expect(client.getQueryData(key)).toMatchObject({ unreadChat: false }));
  await act(() => receipt.resolve(Response.json({ throughId: ids[0], ...receiptFields })));
  await waitFor(() => expect(client.getQueryState(key)?.fetchStatus).toBe("fetching"));
  expect(client.getQueryData(key)).toMatchObject({ unreadChat: unreadBeforeRefresh });
  await act(() => refresh.resolve(Response.json(access)));
  await waitFor(() => expect(client.getQueryData(key)).toMatchObject({ unreadChat: true }));
});

it("keeps newer chat unread when marking an earlier message and respects access lost during the write", async () => {
  const receipt = deferred<Response>();
  const access = {
    canChat: true,
    canReadWall: true,
    canPost: true,
    unreadChat: true,
    photoUploadsAvailable: true,
  };
  const revoked = {
    canChat: false,
    canReadWall: false,
    canPost: false,
    unreadChat: false,
    photoUploadsAvailable: false,
  };
  let allowed = true;
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return receipt.promise;
    if (new URL(input).pathname.endsWith("/social/chat"))
      return Response.json({
        items: [message(0, "Earlier"), message(1, "Newest")],
        nextCursor: null,
      });
    return Response.json(allowed ? access : revoked);
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(
    () => ({
      chat: useEventChat(options, eventId, true),
      access: useEventSocialAccess(options, eventId),
    }),
    { wrapper: wrapper() },
  );
  await waitFor(() => {
    expect(model.result.current.chat.lastConfirmedMessageId).toBe(ids[1]);
    expect(model.result.current.access.data?.unreadChat).toBe(true);
  });
  act(() => model.result.current.chat.markRead.mutate(ids[0]));
  await waitFor(() =>
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true),
  );
  expect(model.result.current.access.data?.unreadChat).toBe(true);
  allowed = false;
  await act(async () => {
    await model.result.current.access.refetch();
  });
  await act(() => receipt.resolve(Response.json({ throughId: ids[0], unreadChat: true })));
  await waitFor(() => expect(model.result.current.chat.markRead.isSuccess).toBe(true));
  expect(model.result.current.access.data).toEqual(revoked);
});

it("abandons a failed chat write if the viewer signs out before its response", async () => {
  const reply = deferred<Response>();
  const fetcher = vi.fn(async (_input: string, init?: RequestInit) =>
    init?.method === "POST"
      ? reply.promise
      : Response.json({ items: [message(0, "Previously loaded")], nextCursor: null }),
  );
  vi.stubGlobal("fetch", fetcher);
  const hookWrapper = wrapper();
  const client = clients.at(-1);
  if (!client) throw new Error("Missing test query client");
  const model = renderHook(({ active }) => useEventChat(options, eventId, active), {
    wrapper: hookWrapper,
    initialProps: { active: true },
  });
  await waitFor(() => expect(model.result.current.lastConfirmedMessageId).toBe(ids[0]));
  const failed = deferred<unknown>();
  act(() => {
    void model.result.current.send.mutateAsync("Draft before sign-out").catch(failed.resolve);
  });
  await waitFor(() =>
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true),
  );
  model.rerender({ active: false });
  act(() => clearSessionQueryCache(client));
  const requestCount = fetcher.mock.calls.length;
  await act(async () => {
    reply.resolve(Response.json({ error: "SESSION_ENDED" }, { status: 503 }));
    expect(await failed.promise).toMatchObject({ status: 503 });
  });
  expect(fetcher).toHaveBeenCalledTimes(requestCount);
  expect(
    client.getQueryData(["event-social", options.apiUrl, options.userId, eventId, "chat"]),
  ).toBeUndefined();
});

it("does not dispatch a queued message if the mounted chat changes event before sending", async () => {
  const feedback = { onOptimisticUpdate: vi.fn(), onError: vi.fn() };
  const preparation = deferred<void>();
  const fetcher = vi.fn(async (_input: string, _init?: RequestInit) =>
    Response.json({ items: [message(0, "Previous")], nextCursor: null }),
  );
  vi.stubGlobal("fetch", fetcher);
  const hookWrapper = wrapper();
  const client = clients.at(-1);
  if (!client) throw new Error("Missing test query client");
  const cancelReads = vi
    .spyOn(client, "cancelQueries")
    .mockImplementationOnce(() => preparation.promise);
  const model = renderHook(({ event }) => useEventChat({ ...options, feedback }, event, true), {
    wrapper: hookWrapper,
    initialProps: { event: eventId },
  });
  await waitFor(() => expect(model.result.current.lastConfirmedMessageId).toBe(ids[0]));
  const failure = deferred<unknown>();
  act(() => {
    void model.result.current.send.mutateAsync("Draft before event change").catch(failure.resolve);
  });
  await waitFor(() => expect(cancelReads).toHaveBeenCalled());
  model.rerender({ event: "event-two" });
  await act(async () => {
    preparation.resolve();
    expect(await failure.promise).toMatchObject({ message: "MUTATION_OWNER_CHANGED" });
  });
  expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  expect(feedback.onOptimisticUpdate).not.toHaveBeenCalled();
  expect(feedback.onError).not.toHaveBeenCalled();
});

it("shows pending wall posts and comments and rolls back only the rejected reaction", async () => {
  const feedback = { onOptimisticUpdate: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
  const withFeedback = { ...options, feedback };
  const publishing = deferred<Response>();
  const commenting = deferred<Response>();
  const reacting = deferred<Response>();
  const author = message(0, "").author;
  const initial: EventWallPost = {
    id: ids[0],
    author,
    caption: "Existing wall post",
    createdAt: message(0, "").createdAt,
    photos: [],
    commentCount: 0,
    reactions: { like: 1, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: "like",
  };
  const published: EventWallPost = { ...initial, id: ids[1], caption: "Text-only update" };
  const comment: EventWallComment = {
    id: ids[2],
    author,
    text: "A reply",
    createdAt: initial.createdAt,
  };
  let posts = [initial];
  let comments: EventWallComment[] = [];
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    if (init?.method === "PUT") return reacting.promise;
    if (init?.method === "POST") {
      if (path.endsWith("/comments")) return commenting.promise;
      expect(JSON.parse(String(init.body))).toEqual({ caption: "Text-only update", photoIds: [] });
      return publishing.promise;
    }
    return Response.json({
      items: path.endsWith("/comments") ? comments : posts,
      nextCursor: null,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(
    () => ({
      wall: useEventWall(withFeedback, eventId, true, author),
      comments: useEventWallComments(withFeedback, eventId, initial.id, true),
    }),
    { wrapper: wrapper() },
  );
  await waitFor(() => expect(model.result.current.wall.posts).toEqual([initial]));

  const rejected = deferred<unknown>();
  let posted!: Promise<EventWallPost>;
  let replied!: Promise<EventWallComment>;
  act(() => {
    posted = model.result.current.wall.publish.mutateAsync({
      caption: "Text-only update",
      draftPhotos: [],
    });
    replied = model.result.current.comments.addComment.mutateAsync("A reply");
    void model.result.current.wall.reactToPost
      .mutateAsync({ postId: initial.id, emoji: "love" })
      .catch(rejected.resolve);
  });
  await waitFor(() => {
    expect(model.result.current.wall.posts[0]).toMatchObject({
      pending: true,
      caption: published.caption,
      photos: [],
      author,
    });
    expect(model.result.current.wall.posts[1]).toMatchObject({
      viewerReaction: "love",
      reactions: { like: 0, love: 1 },
    });
    expect(model.result.current.comments.comments[0]).toMatchObject({
      pending: true,
      text: comment.text,
    });
  });
  expect(feedback.onOptimisticUpdate.mock.calls.flat().sort()).toEqual([
    "add_event_wall_comment",
    "publish_event_wall_post",
    "react_to_event_wall_post",
  ]);
  expect(feedback.onSuccess).not.toHaveBeenCalled();

  await act(async () => {
    reacting.resolve(Response.json({ error: "FAILED" }, { status: 409 }));
    expect(await rejected.promise).toMatchObject({ status: 409 });
  });
  await waitFor(() => expect(model.result.current.wall.posts[1]).toEqual(initial));
  expect(model.result.current.wall.posts[0].pending).toBe(true);
  expect(model.result.current.comments.comments[0].pending).toBe(true);

  posts = [published, { ...initial, commentCount: 1 }];
  comments = [comment];
  await act(async () => {
    publishing.resolve(Response.json(published));
    commenting.resolve(Response.json(comment));
    await Promise.all([posted, replied]);
  });
  await waitFor(() => {
    expect(model.result.current.wall.posts).toEqual(posts);
    expect(model.result.current.comments.comments).toEqual(comments);
  });
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledTimes(3);
  expect(feedback.onSuccess).not.toHaveBeenCalled();
  expect(feedback.onError.mock.calls).toEqual([
    [expect.objectContaining({ status: 409 }), "react_to_event_wall_post", { rolledBack: true }],
  ]);
});

it("uses the authoritative reaction receipt and unlocks the post while the refresh is pending", async () => {
  const write = deferred<Response>();
  const refresh = deferred<Response>();
  const original: EventWallPost = {
    id: ids[0],
    author: message(0, "").author,
    createdAt: message(0, "").createdAt,
    caption: "Saved post",
    photos: [],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  const saved: EventWallPost = {
    ...original,
    viewerReaction: "love",
    reactions: { ...original.reactions, love: 2 },
  };
  let written = false;
  vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const receipt = await write.promise;
      written = true;
      return receipt;
    }
    return written ? refresh.promise : Response.json({ items: [original], nextCursor: null });
  });
  const model = renderHook(() => useEventWall(options, eventId, true), { wrapper: wrapper() });
  await waitFor(() => expect(model.result.current.posts).toEqual([original]));
  act(() => model.result.current.reactToPost.mutate({ postId: original.id, emoji: "love" }));
  await waitFor(() => {
    expect(model.result.current.posts[0].reactions.love).toBe(1);
    expect(model.result.current.lockedPostIds.has(original.id)).toBe(true);
  });
  await act(() => write.resolve(Response.json(saved)));
  await waitFor(() => {
    expect(model.result.current.list.isFetching).toBe(true);
    expect(model.result.current.posts).toEqual([saved]);
    expect(model.result.current.lockedPostIds.has(original.id)).toBe(false);
  });
  await act(() => refresh.resolve(Response.json({ items: [saved], nextCursor: null })));
});

it("keeps upload and deletion optimistic from dispatch and rolls back only the failing write", async () => {
  const uploadResponse = deferred<Response>();
  const deleteResponse = deferred<Response>();
  const original: EventWallPost = {
    id: ids[0],
    author: message(0, "").author,
    caption: "Saved post",
    createdAt: message(0, "").createdAt,
    photos: [],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  const fetcher = vi.fn(async (_input: string, init?: RequestInit) => {
    if (init?.method === "POST") return uploadResponse.promise;
    if (init?.method === "DELETE") return deleteResponse.promise;
    return Response.json({ items: [original], nextCursor: null });
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(() => useEventWall(options, eventId, true), { wrapper: wrapper() });
  await waitFor(() => expect(model.result.current.posts).toEqual([original]));

  const failedUpload = deferred<unknown>();
  const failedDelete = deferred<unknown>();
  act(() => {
    void model.result.current.publish
      .mutateAsync({
        caption: "Photo draft",
        draftPhotos: [
          {
            key: "local-image",
            uri: "blob:preview",
            upload: (send) => send("AQID"),
          },
        ],
      })
      .catch(failedUpload.resolve);
    void model.result.current.deletePost.mutateAsync(original.id).catch(failedDelete.resolve);
  });
  await waitFor(() => {
    expect(model.result.current.posts).toHaveLength(1);
    expect(model.result.current.posts[0]).toMatchObject({
      pending: true,
      caption: "Photo draft",
      localPhotos: [{ key: "local-image", uri: "blob:preview" }],
    });
  });
  await act(async () => {
    uploadResponse.resolve(Response.json({ error: "NO_STORAGE" }, { status: 503 }));
    expect(await failedUpload.promise).toMatchObject({ status: 503 });
  });
  await waitFor(() => expect(model.result.current.posts).toEqual([]));
  expect(
    fetcher.mock.calls.filter(([, init]) => init?.method === "POST").map(([url]) => url),
  ).toEqual([`https://api.test/api/events/${eventId}/social/photos`]);
  await act(async () => {
    deleteResponse.resolve(Response.json({ error: "FAILED" }, { status: 503 }));
    expect(await failedDelete.promise).toMatchObject({ status: 503 });
  });
  await waitFor(() => expect(model.result.current.posts).toEqual([original]));
});

it("withdraws the optimistic post without sending photo bytes after access changes during preparation", async () => {
  const feedback = { onOptimisticUpdate: vi.fn(), onError: vi.fn() };
  const preparation = deferred<void>();
  const started = vi.fn();
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ items: [], nextCursor: null }),
  );
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(() => useEventWall({ ...options, feedback }, eventId, true), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(model.result.current.list.isSuccess).toBe(true));

  let active = true;
  const failure = deferred<unknown>();
  act(() => {
    void model.result.current.publish
      .mutateAsync({
        caption: "Prepare a photo",
        isActive: () => active,
        draftPhotos: [
          {
            key: "picture",
            uri: "blob:preview",
            upload: async (send) => {
              started();
              await preparation.promise;
              return send("AQID");
            },
          },
        ],
      })
      .catch(failure.resolve);
  });
  await waitFor(() => {
    expect(started).toHaveBeenCalledOnce();
    expect(model.result.current.posts[0]).toMatchObject({ pending: true });
  });
  active = false;
  await act(async () => {
    preparation.resolve();
    expect(await failure.promise).toMatchObject({ name: "AbortError" });
  });
  await waitFor(() => expect(model.result.current.posts).toEqual([]));
  expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  expect(feedback.onOptimisticUpdate.mock.calls).toEqual([["publish_event_wall_post"]]);
  expect(feedback.onError).not.toHaveBeenCalled();
});

it("replaces a pending wall row with its receipt before the refreshed wall list returns", async () => {
  const refresh = deferred<Response>();
  const saved: EventWallPost = {
    id: ids[1],
    caption: "Saved without waiting for the list",
    createdAt: message(1, "").createdAt,
    author: { id: options.userId, username: "player", role: "admin" },
    photos: [],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  let published = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        published = true;
        return Response.json(saved, { status: 201 });
      }
      return published ? refresh.promise : Response.json({ items: [], nextCursor: null });
    }),
  );
  const model = renderHook(() => useEventWall(options, eventId, true), { wrapper: wrapper() });
  await waitFor(() => expect(model.result.current.list.isSuccess).toBe(true));
  let pending!: Promise<EventWallPost>;
  act(() => {
    pending = model.result.current.publish.mutateAsync({
      caption: saved.caption,
      draftPhotos: [],
    });
  });
  await waitFor(() => {
    expect(model.result.current.list.isFetching).toBe(true);
    expect(model.result.current.publish.isSuccess).toBe(true);
    expect(model.result.current.posts).toEqual([saved]);
  });
  await act(async () => {
    refresh.resolve(Response.json({ items: [saved], nextCursor: null }));
    await pending;
  });
  expect(model.result.current.posts).toEqual([saved]);
});

it("settles comment submission and starts the cooldown before the refreshed list returns", async () => {
  const refresh = deferred<Response>();
  const receipt: EventWallComment = {
    id: ids[1],
    text: "A saved comment",
    createdAt: message(1, "").createdAt,
    author: message(1, "").author,
  };
  let succeeded = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        succeeded = true;
        return Response.json(receipt, { status: 201 });
      }
      return succeeded ? refresh.promise : Response.json({ items: [], nextCursor: null });
    }),
  );
  const model = renderHook(() => useEventWallComments(options, eventId, ids[0], true), {
    wrapper: wrapper(),
  });
  await waitFor(() => expect(model.result.current.list.isSuccess).toBe(true));
  act(() => model.result.current.addComment.mutate(receipt.text));
  await waitFor(() => {
    expect(model.result.current.list.isFetching).toBe(true);
    expect(model.result.current.addComment.isSuccess).toBe(true);
    expect(model.result.current.coolingDown).toBe(true);
    expect(model.result.current.comments).toEqual([receipt]);
  });
  await act(() => refresh.resolve(Response.json({ items: [receipt], nextCursor: null })));
});

it("uses fresh authentication for private photos and fails before sending an anonymous request", async () => {
  await expect(eventWallPhotoRequest(options, eventId, "photo-id")).resolves.toEqual({
    url: `https://api.test/api/events/${eventId}/social/photos/photo-id?size=thumbnail`,
    headers: { Authorization: "Bearer fresh" },
  });
  await expect(
    eventWallPhotoRequest({ ...options, protectionBypass: "fixture" }, eventId, "photo-id", "full"),
  ).resolves.toMatchObject({
    url: `https://api.test/api/events/${eventId}/social/photos/photo-id?size=full&x-vercel-protection-bypass=fixture`,
  });
  await expect(
    eventWallPhotoRequest({ ...options, userId: null }, eventId, "photo-id"),
  ).rejects.toMatchObject({ status: 401 });
  await expect(
    eventWallPhotoRequest({ ...options, getToken: async () => null }, eventId, "photo-id"),
  ).rejects.toMatchObject({ status: 401 });
});

it("routes each wall action through the scoped API and revalidates the open pages", async () => {
  const calls = vi.fn(async (input: string, init?: RequestInit) => {
    if (init?.method === "GET") {
      if (new URL(input).pathname.endsWith("/social"))
        return Response.json({
          canChat: true,
          canReadWall: true,
          canPost: true,
          unreadChat: false,
          photoUploadsAvailable: true,
        });
      return Response.json({ items: [], nextCursor: null });
    }
    return Response.json({ id: ids[0], width: 10, height: 10, deleted: true });
  });
  vi.stubGlobal("fetch", calls);
  const model = renderHook(
    () => ({
      access: useEventSocialAccess(options, eventId),
      wall: useEventWall(options, eventId, true),
      comments: useEventWallComments(options, eventId, ids[0], true),
    }),
    { wrapper: wrapper() },
  );
  await waitFor(() => expect(model.result.current.access.data?.canPost).toBe(true));
  const actions = [
    {
      promise: () =>
        model.result.current.wall.publish.mutateAsync({
          caption: "Party",
          draftPhotos: [{ key: "local-only", upload: (send) => send("AQID") }],
        }),
      path: "/posts",
      method: "POST",
    },
    {
      promise: () =>
        model.result.current.wall.reactToPost.mutateAsync({ postId: ids[0], emoji: "love" }),
      path: `/posts/${ids[0]}/reaction`,
      method: "PUT",
    },
    {
      promise: () => model.result.current.comments.addComment.mutateAsync("Thanks"),
      path: `/posts/${ids[0]}/comments`,
      method: "POST",
    },
    {
      promise: () => model.result.current.wall.deletePost.mutateAsync(ids[0]),
      path: `/posts/${ids[0]}`,
      method: "DELETE",
    },
  ];
  for (const action of actions) {
    await act(async () => {
      await action.promise();
    });
    expect(calls).toHaveBeenCalledWith(
      `https://api.test/api/events/${eventId}/social${action.path}`,
      expect.objectContaining({
        method: action.method,
        headers: expect.objectContaining({ Authorization: "Bearer fresh" }),
      }),
    );
  }
  expect(calls).toHaveBeenCalledWith(
    `https://api.test/api/events/${eventId}/social/photos`,
    expect.objectContaining({ method: "POST", body: JSON.stringify({ base64: "AQID" }) }),
  );
  expect(calls).toHaveBeenCalledWith(
    `https://api.test/api/events/${eventId}/social/posts`,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ caption: "Party", photoIds: [ids[0]] }),
    }),
  );
});

it("keeps the active cursor when no new messages arrive and hides history on access denial", async () => {
  let denied = false;
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input);
    if (denied) return Response.json({ error: "EVENT_SOCIAL_ACCESS_DENIED" }, { status: 403 });
    if (url.searchParams.get("after")) return Response.json({ items: [], nextCursor: null });
    const first = message(1, "First at this time");
    const second = { ...message(2, "Second at this time"), createdAt: first.createdAt };
    return Response.json({ items: [second, first], nextCursor: null });
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(({ active }) => useEventChat(options, eventId, active), {
    initialProps: { active: true },
    wrapper: wrapper(),
  });
  await waitFor(() => {
    expect(model.result.current.messages.map(({ text }) => text)).toEqual([
      "First at this time",
      "Second at this time",
    ]);
  });
  for (const _request of [0, 1]) {
    await act(async () => {
      await model.result.current.refetch();
    });
  }
  expect(
    fetcher.mock.calls.slice(1).map(([url]) => new URL(url).searchParams.get("after")),
  ).toEqual([ids[1], ids[1]]);
  denied = true;
  await act(async () => {
    await model.result.current.refetch();
  });
  await waitFor(() => {
    expect(model.result.current.error).toMatchObject({ status: 403 });
    expect(model.result.current.messages).toEqual([]);
  });
  model.rerender({ active: false });
});

it("retains a successful send immediately, including when chat history was never cached", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(message(0, "Sent"))),
  );
  const model = renderHook(() => useEventChat(options, eventId, false), { wrapper: wrapper() });
  await act(async () => {
    await model.result.current.send.mutateAsync("Sent");
  });
  await waitFor(() => expect(model.result.current.messages).toEqual([message(0, "Sent")]));
});

it("returns the failed action, invalidating access only for a permission failure", async () => {
  const access = {
    canChat: true,
    canReadWall: true,
    canPost: true,
    unreadChat: false,
    photoUploadsAvailable: true,
  };
  let status = 503;
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    if (init?.method !== "GET") return Response.json({ error: "ACTION_FAILED" }, { status });
    return new URL(input).pathname.endsWith("/social")
      ? Response.json(access)
      : Response.json({ items: [], nextCursor: null });
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(
    () => ({
      access: useEventSocialAccess(options, eventId),
      wall: useEventWall(options, eventId, true),
    }),
    { wrapper: wrapper() },
  );
  await waitFor(() => expect(model.result.current.access.data).toEqual(access));
  await act(async () => {
    await expect(
      model.result.current.wall.publish.mutateAsync({ caption: "Draft", draftPhotos: [] }),
    ).rejects.toMatchObject({ status: 503 });
  });
  const accessCalls = () =>
    fetcher.mock.calls.filter(([url]) => new URL(url).pathname.endsWith("/social"));
  expect(accessCalls()).toHaveLength(1);
  status = 403;
  access.canPost = false;
  await act(async () => {
    await expect(
      model.result.current.wall.publish.mutateAsync({ caption: "Draft", draftPhotos: [] }),
    ).rejects.toMatchObject({ status: 403 });
  });
  await waitFor(() => expect(model.result.current.access.data?.canPost).toBe(false));
  expect(accessCalls()).toHaveLength(2);
});

it("pages wall posts through the scoped cursor and hides cached photos when access is revoked", async () => {
  let denied = false;
  const fetcher = vi.fn(async (input: string) => {
    if (denied) return Response.json({ error: "EVENT_SOCIAL_ACCESS_DENIED" }, { status: 403 });
    const cursor = new URL(input).searchParams.get("cursor");
    return Response.json(
      cursor
        ? { items: [{ id: ids[1] }], nextCursor: null }
        : { items: [{ id: ids[0] }], nextCursor: ids[0] },
    );
  });
  vi.stubGlobal("fetch", fetcher);
  const model = renderHook(() => useEventWall(options, eventId, true), { wrapper: wrapper() });
  await waitFor(() => expect(model.result.current.posts.map(({ id }) => id)).toEqual([ids[0]]));
  await act(async () => {
    await model.result.current.list.fetchNextPage();
  });
  await waitFor(() =>
    expect(model.result.current.posts.map(({ id }) => id)).toEqual([ids[0], ids[1]]),
  );
  expect(fetcher.mock.calls.map(([url]) => new URL(url).searchParams.get("cursor"))).toContain(
    ids[0],
  );
  denied = true;
  await act(async () => {
    await model.result.current.list.refetch();
  });
  await waitFor(() => {
    expect(model.result.current.list.error).toMatchObject({ status: 403 });
    expect(model.result.current.posts).toEqual([]);
  });
});

it("does not apply a late chat receipt after the active account changes", async () => {
  let finish: (value: Response) => void = () => {};
  const request = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const send = vi.fn(() => request);
  vi.stubGlobal("fetch", send);
  const model = renderHook(({ userId }) => useEventChat({ ...options, userId }, eventId, false), {
    initialProps: { userId: "player" },
    wrapper: wrapper(),
  });
  let posted: Promise<EventChatMessage>;
  act(() => {
    posted = model.result.current.send.mutateAsync("My old account");
  });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  model.rerender({ userId: "another-account" });
  await act(async () => {
    finish(Response.json(message(0, "My old account")));
    await posted;
  });
  expect(model.result.current.messages).toEqual([]);
});

it("reuses the current account's chat access on immediate Event detail reentry", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const scope = wrapper();
  const client = clients.at(-1);
  const access = {
    canChat: true,
    canReadWall: false,
    canPost: false,
    unreadChat: true,
    photoUploadsAvailable: false,
  };
  client?.setQueryData(eventSocialAccessQueryKey(options, eventId), access);
  const first = renderHook(() => useEventSocialAccess(options, eventId), { wrapper: scope });
  expect(first.result.current.data).toEqual(access);
  first.unmount();
  const second = renderHook(() => useEventSocialAccess(options, eventId), { wrapper: scope });
  expect(second.result.current.data).toEqual(access);
  expect(fetcher).not.toHaveBeenCalled();
});
