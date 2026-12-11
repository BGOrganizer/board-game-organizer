import type { EventChatMessage } from "@board-game-organizer/schemas";
import {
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
const ids = [
  "0".repeat(23) + "1",
  "0".repeat(23) + "2",
  "0".repeat(23) + "3",
  "0".repeat(23) + "4",
];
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
