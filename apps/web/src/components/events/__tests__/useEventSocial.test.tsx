import type { EventChatMessage } from "@board-game-organizer/schemas";
import {
  eventSocialAccessQueryKey,
  eventWallPhotoRequest,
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
  const model = renderHook(() => useEventChat(options, eventId, true), { wrapper: wrapper() });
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
      promise: () => model.result.current.wall.uploadPhoto.mutateAsync("AQID"),
      path: "/photos",
      method: "POST",
    },
    {
      promise: () =>
        model.result.current.wall.publish.mutateAsync({ caption: "Party", photoIds: [ids[0]] }),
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
      model.result.current.wall.publish.mutateAsync({ caption: "Draft", photoIds: [ids[0]] }),
    ).rejects.toMatchObject({ status: 503 });
  });
  const accessCalls = () =>
    fetcher.mock.calls.filter(([url]) => new URL(url).pathname.endsWith("/social"));
  expect(accessCalls()).toHaveLength(1);
  status = 403;
  access.canPost = false;
  await act(async () => {
    await expect(
      model.result.current.wall.publish.mutateAsync({ caption: "Draft", photoIds: [ids[0]] }),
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
