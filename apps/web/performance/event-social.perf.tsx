import type {
  EventChatMessage,
  EventSocialAccess,
  EventSocialPage,
  EventSocialUser,
  EventWallComment,
  EventWallPost,
} from "@board-game-organizer/schemas";
import { eventSocialAccessQueryKey, useEventSocialAccess } from "@board-game-organizer/shared";
import { configure, measureRenders } from "@callstack/reassure-measure";
import {
  defaultScheduler,
  type InfiniteData,
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EventChatDrawer } from "@/components/events/social/EventChatDrawer";
import { EventWall } from "@/components/events/social/EventWall";
import { installBrowserIntersections } from "@/test-fixtures/browserIntersections";
import { eventId, plannedEvent } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { assertRenderMeasurement } from "./assertRenderMeasurement";

const options = {
  apiUrl: "https://event-social-render.test",
  userId: "owner",
  getToken: async () => "event-social-fixture",
};
const socialPath = `/api/events/${eventId}/social`;
const accessKey = eventSocialAccessQueryKey(options, eventId);
const socialKey = accessKey.slice(0, -1);
const date = "2030-06-03T18:00:00.000Z";
const owner: EventSocialUser = { id: "owner", username: "owner", role: "admin" };
const player: EventSocialUser = { id: "player", username: "player", role: "participant" };
const access: EventSocialAccess = {
  canChat: true,
  canReadWall: true,
  canPost: true,
  unreadChat: true,
  photoUploadsAvailable: true,
};
const message: EventChatMessage = {
  id: "8149d92a03e14cd789443961",
  author: player,
  text: "See you at the event",
  createdAt: date,
};
const firstComment: EventWallComment = {
  id: "e8c1176f155f446a984c446b",
  author: player,
  text: "Thanks for organizing",
  createdAt: date,
};
const savedPhoto = { id: "c260eeb23b4b41fd9dc0bff3", width: 400, height: 300 };
const uploadedPhoto = { id: "c260eeb23b4b41fd9dc0bff4", width: 320, height: 200 };
const initialPost: EventWallPost = {
  id: "9ed31dde65b646a195d88fe8",
  author: owner,
  caption: "Friday game night",
  createdAt: date,
  photos: [savedPhoto],
  commentCount: 1,
  reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
  viewerReaction: null,
};
const commentPath = `/posts/${initialPost.id}/comments`;
const reactionPath = `/posts/${initialPost.id}/reaction`;
let client: QueryClient | undefined;
let intersections: ReturnType<typeof installBrowserIntersections>;
const closeChat = vi.fn();
const calls: { method: string; path: string; body: unknown }[] = [];

function page<T>(items: T[]): EventSocialPage<T> {
  return { items, nextCursor: null };
}
function cachedPage<T>(items: T[]): InfiniteData<EventSocialPage<T>, string> {
  return { pages: [page(items)], pageParams: [""] };
}
function renderSocial(element: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client = queryClient;
  calls.length = 0;
  closeChat.mockClear();
  intersections = installBrowserIntersections();
  queryClient.setQueryData(accessKey, access);
  queryClient.setQueryData([...socialKey, "chat"], {
    ...page([message]),
    latestFetchedId: message.id,
  });
  queryClient.setQueryData([...socialKey, "posts"], cachedPage([initialPost]));
  queryClient.setQueryData([...socialKey, "comments", initialPost.id], cachedPage([firstComment]));
  queryClient.setQueryData(
    ["event-wall-photo", options.apiUrl, options.userId, eventId, savedPhoto.id, "thumbnail"],
    new Blob(["thumbnail"], { type: "image/webp" }),
  );
  let posts = [initialPost];
  let comments = [firstComment];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe(options.apiUrl);
      expect(url.pathname.startsWith(socialPath)).toBe(true);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer event-social-fixture");
      const path = url.pathname.slice(socialPath.length);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      if (path === "" && method === "GET") return Response.json({ ...access, unreadChat: false });
      if (path === "/chat/read" && method === "PATCH") {
        expect(body).toEqual({ throughId: message.id });
        return Response.json({ unreadChat: false });
      }
      if (path === "/chat" && method === "POST") {
        return Response.json({
          id: "c68b4cbe95424113837283d5",
          author: owner,
          text: body.text,
          createdAt: "2030-06-03T18:01:00.000Z",
          clientId: body.clientId,
        });
      }
      if (path === commentPath) {
        if (method === "GET") return Response.json(page(comments));
        if (method === "POST") {
          const comment = {
            ...firstComment,
            id: "e8c1176f155f446a984c446c",
            author: owner,
            text: body.text,
          };
          comments = [...comments, comment];
          posts = posts.map((post) =>
            post.id === initialPost.id ? { ...post, commentCount: comments.length } : post,
          );
          return Response.json(comment);
        }
      }
      if (path === reactionPath && method === "PUT") {
        posts = posts.map((post) =>
          post.id === initialPost.id
            ? { ...post, viewerReaction: "like", reactions: { ...post.reactions, like: 1 } }
            : post,
        );
        return Response.json(posts[0]);
      }
      if (path === "/photos" && method === "POST") return Response.json(uploadedPhoto);
      if (path === "/posts") {
        if (method === "GET") return Response.json(page(posts));
        if (method === "POST") {
          expect(body.photoIds).toEqual([uploadedPhoto.id]);
          const post = {
            ...initialPost,
            id: "9ed31dde65b646a195d88fe9",
            caption: body.caption,
            photos: [uploadedPhoto],
            commentCount: 0,
          };
          posts = [post, ...posts];
          return Response.json(post);
        }
      }
      if (
        method === "GET" &&
        [savedPhoto.id, uploadedPhoto.id].some((id) => path === `/photos/${id}`)
      ) {
        return new Response(new Blob(["private image"], { type: "image/webp" }));
      }
      throw new Error(`Unexpected event social request: ${method} ${path}`);
    }),
  );
  return renderWithI18n(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

function cleanupSocial() {
  cleanup();
  client?.clear();
  client = undefined;
}
beforeEach(() => {
  // Deliver real Query notifications inside the measured React action instead of racing timers.
  notifyManager.setScheduler(queueMicrotask);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:http://localhost/event-social-photo";
      static revokeObjectURL = vi.fn();
    },
  );
});
afterEach(() => {
  cleanupSocial();
  notifyManager.setScheduler(defaultScheduler);
  vi.unstubAllGlobals();
});
configure({
  testingLibrary: { render: renderSocial, cleanup: cleanupSocial },
  runs: 10,
  warmupRuns: 1,
});

const chatScenario =
  "Event chat: open cached messages, acknowledge the visible message and send a reply";
function ChatWithAccess() {
  const { data } = useEventSocialAccess(options, eventId);
  return data?.canChat ? (
    <EventChatDrawer
      options={options}
      eventId={eventId}
      title={plannedEvent.name}
      onClose={closeChat}
    />
  ) : null;
}
test(chatScenario, async () => {
  const result = await measureRenders(<ChatWithAccess />, {
    scenario: async () => {
      const chat = within(await screen.findByRole("dialog", { name: "Event chat" }));
      expect(chat.getByText(plannedEvent.name)).toBeVisible();
      expect(chat.getByText(message.text)).toBeVisible();
      expect(chat.getByText("@player")).toBeVisible();
      expect(calls).toEqual([]);
      await act(async () => intersections.intersect());
      await waitFor(() =>
        expect(client?.getQueryData<EventSocialAccess>(accessKey)?.unreadChat).toBe(false),
      );
      const draft = chat.getByRole("textbox", { name: "Write a message" });
      fireEvent.change(draft, { target: { value: "I will bring the games" } });
      await act(async () => {
        fireEvent.click(chat.getByRole("button", { name: "Send message" }));
      });
      await waitFor(() => expect(chat.getByText("I will bring the games")).toBeVisible());
      expect(await chat.findByText("@owner")).toBeVisible();
      expect(draft).toHaveValue("");
      expect(calls).toEqual([
        { method: "PATCH", path: "/chat/read", body: { throughId: message.id } },
        { method: "GET", path: "", body: undefined },
        {
          method: "POST",
          path: "/chat",
          body: { text: "I will bring the games", clientId: expect.any(String) },
        },
      ]);
      fireEvent.click(chat.getByRole("button", { name: "Back to event" }));
      expect(closeChat).toHaveBeenCalledOnce();
    },
  });
  assertRenderMeasurement(result, chatScenario);
});

const wallScenario = "Event wall: read cached posts, view a photo, comment, react and publish";
test(wallScenario, async () => {
  const result = await measureRenders(
    <EventWall options={options} eventId={eventId} access={access} />,
    {
      scenario: async () => {
        const wall = within(screen.getByRole("region", { name: "Event wall" }));
        expect(wall.getByText(initialPost.caption)).toBeVisible();
        expect(wall.getByText("@owner")).toBeVisible();
        expect(wall.getByText("Admin")).toBeVisible();
        const photo = wall.getByRole("button", { name: "Open photo 1" });
        expect(photo.querySelector("img")).toHaveAttribute(
          "src",
          "blob:http://localhost/event-social-photo",
        );
        expect(calls).toEqual([]);
        await act(async () => {
          fireEvent.click(photo);
        });
        const viewer = within(await screen.findByRole("dialog", { name: "Event photo" }));
        expect(await viewer.findByRole("img", { name: "Event photo" })).toBeVisible();
        fireEvent.click(viewer.getByRole("button", { name: "Close" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

        const like = wall.getByRole("button", { name: "Like" });
        await act(async () => {
          fireEvent.click(like);
        });
        await waitFor(() => expect(like).toHaveAttribute("aria-pressed", "true"));
        fireEvent.click(wall.getByRole("button", { name: "Comments (1)" }));
        const thread = within(wall.getByRole("region", { name: "Comments" }));
        expect(thread.getByText(firstComment.text)).toBeVisible();
        const comment = thread.getByRole("textbox", { name: "Write a comment" });
        fireEvent.change(comment, { target: { value: "Let's play again next week" } });
        await act(async () =>
          fireEvent.click(thread.getByRole("button", { name: "Send comment" })),
        );
        await waitFor(() => expect(thread.getByText("Let's play again next week")).toBeVisible());
        expect(comment).toHaveValue("");
        expect(await wall.findByRole("button", { name: "Comments (2)" })).toHaveAttribute(
          "aria-expanded",
          "true",
        );

        fireEvent.click(wall.getByRole("button", { name: "New post" }));
        const upload = wall.getByLabelText("Photos");
        fireEvent.change(upload, {
          target: { files: [new File(["game image"], "games.webp", { type: "image/webp" })] },
        });
        expect(await wall.findByRole("img", { name: "games.webp" })).toBeVisible();
        fireEvent.change(wall.getByLabelText("Caption"), { target: { value: "Our second game" } });
        await act(async () => {
          fireEvent.submit(upload.closest("form") as HTMLFormElement);
        });
        await waitFor(() =>
          expect(wall.getByText("Our second game", { selector: "p" })).toBeVisible(),
        );
        await waitFor(() => {
          const post = wall.getByText("Our second game", { selector: "p" }).closest("li");
          if (!post) throw new Error("Expected the published wall post");
          const publishedPhoto = within(post).getByRole("button", { name: "Open photo 1" });
          expect(publishedPhoto.querySelector("img")).toBeVisible();
        });
        expect(wall.queryByLabelText("Photos")).toBeNull();
        expect(wall.getByText(initialPost.caption)).toBeVisible();
        expect(calls.filter(({ method }) => method !== "GET")).toEqual([
          { method: "PUT", path: reactionPath, body: { emoji: "like" } },
          { method: "POST", path: commentPath, body: { text: "Let's play again next week" } },
          { method: "POST", path: "/photos", body: { base64: "Z2FtZSBpbWFnZQ==" } },
          {
            method: "POST",
            path: "/posts",
            body: { caption: "Our second game", photoIds: [uploadedPhoto.id] },
          },
        ]);
        expect(
          calls.some(
            ({ path, method }) => path === `/photos/${uploadedPhoto.id}` && method === "GET",
          ),
        ).toBe(true);
      },
    },
  );
  assertRenderMeasurement(result, wallScenario);
});
