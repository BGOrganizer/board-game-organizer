import type {
  EventChatMessage,
  EventSocialAccess,
  EventWallPost,
} from "@board-game-organizer/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { installBrowserIntersections } from "@/test-fixtures/browserIntersections";
import { eventId, plannedEvent } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { EventDetail } from "../EventDetail";

const options = vi.hoisted(() => ({
  apiUrl: "https://event-social.test",
  userId: "owner",
  getToken: async () => "social-token",
}));

vi.mock("@/lib/useCommunityApi", () => ({ useCommunityApi: () => options }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = "2030-06-01T10:00:00.000Z";
const firstId = "8149d92a03e14cd789443961";
const postId = "9ed31dde65b646a195d88fe8";
const commentId = "e8c1176f155f446a984c446b";
const olderId = "08ce2c04a734479ab3c79545";
const photoId = "c260eeb23b4b41fd9dc0bff3";
const author = { id: "friend", username: "friend", role: "moderator" } as const;

function setup(access: EventSocialAccess, status: "PLANNING" | "CONFIRMED" = "PLANNING") {
  const intersections = installBrowserIntersections();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const marks: unknown[] = [];
  const first: EventChatMessage = {
    id: firstId,
    author,
    text: "See you at the event!",
    createdAt: at,
  };
  const page = [first];
  const post: EventWallPost = {
    id: postId,
    author,
    caption: "Event tables",
    createdAt: at,
    photos: [{ id: photoId, width: 400, height: 300 }],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  const posts = [post];
  let publishFailsOnce = true;
  const uploadedPhoto = { id: "c260eeb23b4b41fd9dc0bff4", width: 100, height: 80 };
  const draftPostId = "9ed31dde65b646a195d88fe9";
  const comments: { id: string; author: typeof author; createdAt: string; text: string }[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    const method = init?.method ?? "GET";
    const social = `/api/events/${eventId}/social`;
    const input = init?.body ? JSON.parse(String(init.body)) : null;
    if (pathname.startsWith(social)) {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer social-token");
    }
    if (pathname === social) return Response.json(access);
    if (pathname === `${social}/chat/read`) {
      marks.push(input);
      access.unreadChat = false;
      return Response.json({ unreadChat: false });
    }
    if (pathname === `${social}/chat`) {
      if (method === "POST") {
        const next = {
          ...first,
          id: "c68b4cbe95424113837283d5",
          author: { id: options.userId, username: "owner", role: "admin" } as const,
          text: input.text,
          createdAt: "2030-06-01T10:02:00.000Z",
          clientId: input.clientId,
        };
        page.push(next);
        return Response.json(next, { status: 201 });
      }
      if (searchParams.has("before"))
        return Response.json({
          items: [
            {
              ...first,
              id: olderId,
              text: "An older message",
              createdAt: "2030-05-30T10:00:00.000Z",
            },
          ],
          nextCursor: null,
        });
      return Response.json({
        items: searchParams.has("after") ? [] : page,
        nextCursor: searchParams.has("after") ? null : firstId,
      });
    }
    if (pathname === `${social}/posts`) {
      if (method === "POST") {
        if (publishFailsOnce) {
          publishFailsOnce = false;
          return Response.json({ error: "API_UNAVAILABLE" }, { status: 503 });
        }
        const draft = { ...post, id: draftPostId, caption: input.caption, photos: [uploadedPhoto] };
        posts.unshift(draft);
        return Response.json(draft, { status: 201 });
      }
      return Response.json({ items: posts, nextCursor: null });
    }
    if (pathname === `${social}/posts/${draftPostId}` && method === "DELETE") {
      posts.shift();
      return Response.json({ deleted: true });
    }
    if (pathname === `${social}/photos` && method === "POST")
      return Response.json(uploadedPhoto, { status: 201 });
    if (pathname === `${social}/posts/${postId}/reaction`) {
      post.viewerReaction = input.emoji;
      post.reactions.like = input.emoji === "like" ? 1 : 0;
      return Response.json(post);
    }
    if (pathname === `${social}/posts/${postId}/comments`) {
      if (method === "POST") {
        const comment = { id: commentId, author, createdAt: at, text: input.text };
        comments.push(comment);
        post.commentCount += 1;
        return Response.json(comment, { status: 201 });
      }
      return Response.json({ items: comments, nextCursor: null });
    }
    if (
      pathname === `${social}/photos/${photoId}` ||
      pathname === `${social}/photos/${uploadedPhoto.id}`
    )
      return new Response(new Blob(["photo"], { type: "image/webp" }));
    if (pathname === `/api/events/${eventId}`) return Response.json({ ...plannedEvent, status });
    if (pathname === `/api/events/${eventId}/tables`)
      return Response.json({ items: [], nextCursor: null });
    if (pathname === "/api/notifications/changes")
      return Response.json({
        asOf: at,
        changes: [],
        nextCursor: null,
        tabCounts: { details: 0, participants: 0, tables: 0 },
      });
    return new Response("{}", { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  renderWithI18n(
    <QueryClientProvider client={client}>
      <EventDetail eventId={eventId} />
    </QueryClientProvider>,
  );
  return { client, fetcher, marks, intersections };
}

it("opens from the event header, acknowledges visible chat and retains the selected event tab", async () => {
  const { client, fetcher, marks, intersections } = setup({
    canChat: true,
    canReadWall: false,
    canPost: false,
    unreadChat: true,
    photoUploadsAvailable: false,
  });
  fireEvent.click(await screen.findByRole("tab", { name: "Tables" }));
  const launch = await screen.findByRole("button", { name: "Event chat, unread messages" });
  expect(launch.parentElement?.querySelectorAll("button")[1]).toHaveAccessibleName("New changes");
  fireEvent.click(launch);
  const chat = await screen.findByRole("dialog", { name: "Event chat" });
  expect(await within(chat).findByText("See you at the event!")).toBeVisible();
  expect(marks).toEqual([]);
  act(() => intersections.intersect());
  await waitFor(() => expect(marks).toContainEqual({ throughId: firstId }));
  fireEvent.click(within(chat).getByRole("button", { name: "Older messages" }));
  expect(await within(chat).findByText("An older message")).toBeVisible();
  fireEvent.change(within(chat).getByRole("textbox", { name: "Write a message" }), {
    target: { value: "  I can play  " },
  });
  fireEvent.click(within(chat).getByRole("button", { name: "Send message" }));
  expect(await within(chat).findByText("I can play")).toBeVisible();
  expect(
    fetcher.mock.calls.some(
      ([, init]) => init?.method === "POST" && JSON.parse(String(init.body)).text === "I can play",
    ),
  ).toBe(true);
  fireEvent.click(within(chat).getByRole("button", { name: "Back to event" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Event chat" })).toBeNull());
  expect(screen.getByRole("tab", { name: "Tables" })).toHaveAttribute("aria-selected", "true");
  client.clear();
});

it("limits wall publishing to managers and lets participants open photographs, react and comment", async () => {
  const objectUrl = vi.fn(() => "blob:http://localhost/image");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = vi.fn();
    },
  );
  const { client, fetcher } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: false,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  expect(await screen.findByText("Event tables")).toBeVisible();
  expect(screen.queryByRole("button", { name: "New post" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open photo 1" }));
  const viewer = await screen.findByRole("dialog", { name: "Event photo" });
  expect(await within(viewer).findByRole("img", { name: "Event photo" })).toBeVisible();
  fireEvent.click(within(viewer).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Like" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "true"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Write a comment" }), {
    target: { value: "Thanks!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send comment" }));
  expect(await screen.findByText("Thanks!")).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith(`/photos/${photoId}?size=full`))).toBe(
    true,
  );
  client.clear();
});

it("lets a manager publish photos, retry a failed publication without re-uploading and remove the post", async () => {
  const { client, fetcher } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: true,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  fireEvent.click(await screen.findByRole("button", { name: "New post" }));
  const files = screen.getByLabelText("Photos");
  fireEvent.change(files, {
    target: { files: [new File(["not an image"], "record.txt", { type: "text/plain" })] },
  });
  expect(screen.getByText("Choose a JPEG, PNG or WebP image up to 2 MB.")).toBeVisible();
  expect(screen.getByText("Publish").closest("button")).toBeDisabled();
  fireEvent.change(files, {
    target: { files: [new File(["image"], "board.webp", { type: "image/webp" })] },
  });
  expect(screen.getByText("board.webp")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Caption"), {
    target: { value: "Friday photo" },
  });
  fireEvent.submit(files.closest("form") as HTMLFormElement);
  expect(await screen.findByText("Could not publish the post. Try again.")).toBeVisible();
  fireEvent.submit(files.closest("form") as HTMLFormElement);
  await screen.findByRole("button", { name: "Delete post" });
  const caption = await screen.findByText("Friday photo", { selector: "p" });
  const calls = fetcher.mock.calls.filter(
    ([url, init]) => url.endsWith("/social/photos") && init?.method === "POST",
  );
  expect(calls).toHaveLength(1);
  expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ base64: "aW1hZ2U=" });
  const card = caption.closest('[data-slot="card"]') as HTMLElement;
  fireEvent.click(within(card).getByLabelText("Delete post"));
  const confirmation = await screen.findByRole("dialog", { name: "Delete post" });
  fireEvent.click(within(confirmation).getByText("Delete"));
  await waitFor(() => expect(screen.queryByText("Friday photo")).toBeNull());
  client.clear();
});
