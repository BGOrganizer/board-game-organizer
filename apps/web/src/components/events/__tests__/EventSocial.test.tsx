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
import { EventSocialIdentity } from "../social/EventSocialIdentity";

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

const socialPath = `/api/events/${eventId}/social`;

type OverrideResponse = (
  path: string,
  method: string,
  params: URLSearchParams,
) => Promise<Response> | Response | undefined;

function setup(
  access: EventSocialAccess,
  status: "PLANNING" | "CONFIRMED" = "PLANNING",
  overrideSocial?: OverrideResponse,
  socialAccess?: EventSocialAccess,
) {
  const objectUrl = vi.fn(() => "blob:http://localhost/image");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = vi.fn();
    },
  );
  const intersections = installBrowserIntersections();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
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
    const social = socialPath;
    const input = init?.body ? JSON.parse(String(init.body)) : null;
    if (pathname.startsWith(social)) {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer social-token");
      const override = await overrideSocial?.(pathname.slice(social.length), method, searchParams);
      if (override) return override;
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
    if (pathname === `/api/events/${eventId}`)
      return Response.json({ ...plannedEvent, status, socialAccess });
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
  const view = renderWithI18n(
    <QueryClientProvider client={client}>
      <EventDetail eventId={eventId} />
    </QueryClientProvider>,
  );
  return { client, fetcher, marks, intersections, view };
}

it("keeps the role with the wall author's name and reconciles an unresolved author", () => {
  const { rerender } = renderWithI18n(
    <EventSocialIdentity author={{ id: "host", username: "" }} createdAt={at} />,
  );
  expect(screen.getByText("Username unavailable")).toBeVisible();
  expect(screen.queryByText("Moderator")).toBeNull();
  rerender(<EventSocialIdentity author={author} createdAt={at} />);
  const name = screen.getByText("@friend");
  expect(name.nextElementSibling).toHaveTextContent("Moderator");
  expect(screen.queryByText("Username unavailable")).toBeNull();
});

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
  const content = chat.closest('[data-slot="drawer-content"]');
  const backdrop = content?.closest('[data-slot="drawer-backdrop"]');
  expect(chat).toHaveAttribute("data-input-reveal", "off");
  expect(content).toHaveClass("top-[var(--app-visible-top,0px)]");
  expect(backdrop).toHaveClass("top-[var(--app-visible-top,0px)]");
  expect(await within(chat).findByText("See you at the event!")).toBeVisible();
  expect(within(chat).getByText("@friend")).toBeVisible();
  expect(within(chat).getByText("fr")).toBeVisible();
  expect(within(chat).queryByText("Moderator")).toBeNull();
  expect(marks).toEqual([]);
  act(() => intersections.intersect());
  await waitFor(() => expect(marks).toContainEqual({ throughId: firstId }));
  fireEvent.click(within(chat).getByRole("button", { name: "Older messages" }));
  expect(await within(chat).findByText("An older message")).toBeVisible();
  fireEvent.change(within(chat).getByRole("textbox", { name: "Write a message" }), {
    target: { value: "  I can play  " },
  });
  fireEvent.click(within(chat).getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(within(chat).getByText("I can play")).toBeVisible());
  expect(await within(chat).findByText("@owner")).toBeVisible();
  expect(within(chat).queryByText("ow")).toBeNull();
  expect(within(chat).queryByText("Admin")).toBeNull();
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([, init]) =>
          init?.method === "POST" && JSON.parse(String(init.body)).text === "I can play",
      ),
    ).toBe(true),
  );
  fireEvent.click(within(chat).getByRole("button", { name: "Back to event" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Event chat" })).toBeNull());
  expect(screen.getByRole("tab", { name: "Tables" })).toHaveAttribute("aria-selected", "true");
  client.clear();
});

it("limits wall publishing to managers and lets participants open photographs, react and comment", async () => {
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
  const like = screen.getByRole("button", { name: "Like" });
  await waitFor(() => {
    expect(like).toHaveAttribute("aria-pressed", "true");
    expect(like).toBeEnabled();
  });
  fireEvent.click(like);
  await waitFor(() => {
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(like).toBeEnabled();
  });
  const reactions = fetcher.mock.calls
    .filter(([url]) => url.endsWith(`/posts/${postId}/reaction`))
    .map(([, init]) => JSON.parse(String(init?.body)));
  expect(reactions).toEqual([{ emoji: "like" }, { emoji: null }]);
  fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
  expect(await screen.findByText("No comments yet")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: "Write a comment" }), {
    target: { value: "Thanks!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send comment" }));
  await waitFor(() => expect(screen.getByText("Thanks!")).toBeVisible());
  expect(fetcher.mock.calls.some(([url]) => url.endsWith(`/photos/${photoId}?size=full`))).toBe(
    true,
  );
  client.clear();
});

it("lets a manager recover failed publication and deletion without duplicating photo uploads", async () => {
  let deletionAvailable = false;
  const rejectedDeletion = Promise.withResolvers<Response>();
  const { client, fetcher } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: true,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
    (_path, method) => {
      if (method === "DELETE" && !deletionAvailable) return rejectedDeletion.promise;
    },
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  fireEvent.click(await screen.findByRole("button", { name: "New post" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Photos")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "New post" }));
  const files = screen.getByLabelText("Photos");
  const form = files.closest("form") as HTMLFormElement;
  expect(screen.getByText("Publish").closest("button")).toBeDisabled();
  fireEvent.submit(form);
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  fireEvent.change(files, {
    target: {
      files: Array.from(
        { length: 9 },
        (_, i) => new File(["image"], `board-${i}.webp`, { type: "image/webp" }),
      ),
    },
  });
  expect(screen.getByText("Select up to 8 photos.")).toBeVisible();
  fireEvent.change(files, {
    target: { files: [new File(["not an image"], "record.txt", { type: "text/plain" })] },
  });
  expect(screen.getByText("Choose a JPEG, PNG or WebP image up to 2 MB.")).toBeVisible();
  expect(screen.getByText("Publish").closest("button")).toBeDisabled();
  fireEvent.change(files, {
    target: { files: [new File(["image"], "board.webp", { type: "image/webp" })] },
  });
  expect(await screen.findByRole("img", { name: "board.webp" })).toBeVisible();
  fireEvent.change(files, { target: { files: null } });
  expect(screen.getByRole("img", { name: "board.webp" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
  expect(screen.queryByRole("img", { name: "board.webp" })).toBeNull();
  expect(screen.getByText("Publish").closest("button")).toBeDisabled();
  fireEvent.change(files, {
    target: { files: [new File(["image"], "board.webp", { type: "image/webp" })] },
  });
  fireEvent.change(screen.getByLabelText("Caption"), {
    target: { value: "Friday photo" },
  });

  // Preserve the draft when the host reports a file whose content is unavailable.
  const readerResult = vi.spyOn(FileReader.prototype, "result", "get").mockReturnValueOnce(null);
  fireEvent.submit(form);
  expect(await screen.findByText("Could not publish the post. Try again.")).toBeVisible();
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  readerResult.mockRestore();
  const unreadableFile = vi
    .spyOn(FileReader.prototype, "readAsDataURL")
    .mockImplementationOnce(function (this: FileReader) {
      this.dispatchEvent(new ProgressEvent("error"));
    });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(await screen.findByText("Could not publish the post. Try again.")).toBeVisible();
  expect(screen.getByLabelText("Caption")).toHaveValue("Friday photo");
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  unreadableFile.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(await screen.findByText("Could not publish the post. Try again.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  const card = await waitFor(() => {
    const caption = screen.getByText("Friday photo", { selector: "p" });
    const row = caption.closest('[data-slot="card"]');
    if (!(row instanceof HTMLElement)) throw new Error("Expected the published wall post");
    expect(within(row).getByLabelText("Delete post")).toBeEnabled();
    return row;
  });
  const caption = within(card).getByText("Friday photo", { selector: "p" });
  const calls = fetcher.mock.calls.filter(
    ([url, init]) => url.endsWith("/social/photos") && init?.method === "POST",
  );
  expect(calls).toHaveLength(1);
  expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ base64: "aW1hZ2U=" });
  fireEvent.click(within(card).getByLabelText("Delete post"));
  const dialog = await screen.findByRole("dialog", { name: "Delete post" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete post" })).toBeNull());
  expect(caption).toBeVisible();
  fireEvent.click(within(card).getByLabelText("Delete post"));
  const confirmation = within(await screen.findByRole("dialog", { name: "Delete post" }));
  fireEvent.click(confirmation.getByText("Delete"));
  await waitFor(() => expect(caption).not.toBeInTheDocument());
  await act(() => rejectedDeletion.resolve(serviceUnavailable()));
  expect(await confirmation.findByText("Could not delete post. Try again.")).toBeVisible();
  expect(screen.getByText("Friday photo", { selector: "p" })).toBeInTheDocument();
  deletionAvailable = true;
  fireEvent.click(confirmation.getByText("Delete"));
  await waitFor(() => expect(screen.queryByText("Friday photo")).toBeNull());
  client.clear();
});

it("shows the local photo in the pending post during upload and restores the editor if it fails", async () => {
  const upload = Promise.withResolvers<Response>();
  const { client, fetcher } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: true,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
    (path, method) => (path === "/photos" && method === "POST" ? upload.promise : undefined),
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  fireEvent.click(await screen.findByRole("button", { name: "New post" }));
  fireEvent.change(screen.getByLabelText("Photos"), {
    target: { files: [new File(["image"], "memory.webp", { type: "image/webp" })] },
  });
  fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "A pending photo" } });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  const pending = await screen.findByRole("img", { name: "Selected photo" });
  expect(pending.querySelector("img")).toHaveAttribute("src", "blob:http://localhost/image");
  expect(screen.queryByLabelText("Caption")).toBeNull();
  expect(screen.getByText("A pending photo", { selector: "p" })).toBeInTheDocument();

  await act(() => upload.resolve(serviceUnavailable()));
  expect(await screen.findByText("Could not publish the post. Try again.")).toBeVisible();
  expect(screen.getByLabelText("Caption")).toHaveValue("A pending photo");
  expect(await screen.findByRole("img", { name: "memory.webp" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "Selected photo" })).toBeNull();
  expect(
    fetcher.mock.calls.some(
      ([url, init]) => url.endsWith("/social/posts") && init?.method === "POST",
    ),
  ).toBe(false);
  client.clear();
});

function serviceUnavailable() {
  return Response.json({ error: "API_UNAVAILABLE" }, { status: 503 });
}

it.each([true, false])(
  "keeps photo-only publication safe when leaving the Wall before the response (saved: %s)",
  async (saved) => {
    const publication = Promise.withResolvers<Response>();
    const published = {
      id: olderId,
      caption: "",
      author,
      createdAt: at,
      photos: [{ id: photoId, width: 400, height: 300 }],
      commentCount: 0,
      reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
      viewerReaction: null,
    } satisfies EventWallPost;
    const { client, fetcher, view } = setup(
      {
        canChat: true,
        canReadWall: true,
        canPost: true,
        unreadChat: false,
        photoUploadsAvailable: true,
      },
      "CONFIRMED",
      (path, method) => {
        if (path === "/posts" && method === "POST") return publication.promise;
        if (path === "/posts" && method === "GET")
          return Response.json({ items: [], nextCursor: null });
      },
    );
    Object.defineProperty(URL, "createObjectURL", { value: undefined });
    fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
    fireEvent.click(await screen.findByRole("button", { name: "New post" }));
    const camera = screen.getByLabelText("Camera");
    fireEvent.change(camera, {
      target: { files: [new File(["image"], "camera.webp", { type: "image/webp" })] },
    });
    expect(await screen.findByText("camera.webp")).toBeVisible();
    const form = camera.closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    const pending = await screen.findByRole("img", { name: "Selected photo" });
    expect(pending.querySelector("img")).toBeNull();
    const requests = () => fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
    await waitFor(() => expect(requests()).toHaveLength(2));
    view.unmount();
    await act(() => publication.resolve(saved ? Response.json(published) : serviceUnavailable()));
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(requests().map(([url]) => new URL(url).pathname)).toEqual([
      `${socialPath}/photos`,
      `${socialPath}/posts`,
    ]);
    expect(screen.queryByLabelText("Caption")).toBeNull();
    client.clear();
  },
);

it("recovers the chat history and retries a message without discarding its draft", async () => {
  let loadInitial = false;
  let loadOlder = false;
  let sendMessage = false;
  let acknowledgementAvailable = false;
  const { client, fetcher, marks, intersections } = setup(
    {
      canChat: true,
      canReadWall: false,
      canPost: false,
      unreadChat: true,
      photoUploadsAvailable: false,
    },
    "PLANNING",
    (path, method, params) => {
      if (path === "/chat/read" && !acknowledgementAvailable) return serviceUnavailable();
      if (path !== "/chat") return;
      if (method === "POST") return sendMessage ? undefined : serviceUnavailable();
      return (params.has("before") ? loadOlder : loadInitial) ? undefined : serviceUnavailable();
    },
  );
  fireEvent.click(await screen.findByRole("button", { name: "Event chat, unread messages" }));
  const chat = within(await screen.findByRole("dialog", { name: "Event chat" }));
  expect(await chat.findByText("Could not load messages")).toBeVisible();
  loadInitial = true;
  fireEvent.click(chat.getByRole("button", { name: "Try again" }));
  expect(await chat.findByText("See you at the event!")).toBeVisible();

  const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => intersections.intersect());
  expect(marks).toHaveLength(0);
  hidden.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => {
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true);
    expect(client.isMutating()).toBe(0);
  });
  expect(marks).toHaveLength(0);
  acknowledgementAvailable = true;
  act(() => intersections.intersect());
  await waitFor(() => expect(marks).toContainEqual({ throughId: firstId }));
  act(() => intersections.intersect());
  expect(marks).toHaveLength(1);

  fireEvent.click(chat.getByRole("button", { name: "Older messages" }));
  const retry = await chat.findByRole("button", { name: "Try again" });
  loadOlder = true;
  fireEvent.click(retry);
  expect(await chat.findByText("An older message")).toBeVisible();

  const draft = chat.getByRole("textbox", { name: "Write a message" });
  const button = chat.getByRole("button", { name: "Send message" });
  expect(button).toBeDisabled();
  fireEvent.submit(draft.closest("form") as HTMLFormElement);
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  fireEvent.change(draft, { target: { value: "Try this plan" } });
  fireEvent.keyDown(draft, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(draft, { key: "Enter", isComposing: true });
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  fireEvent.keyDown(draft, { key: "Enter" });
  expect(await chat.findByText("Could not send message. Try again.")).toBeVisible();
  expect(draft).toHaveValue("Try this plan");
  sendMessage = true;
  fireEvent.click(button);
  await waitFor(() => expect(chat.getByText("Try this plan", { selector: "p" })).toBeVisible());
  expect(draft).toHaveValue("");
  client.clear();
});

it("shows an empty conversation without reading a nonexistent message", async () => {
  const { client, intersections, marks } = setup(
    {
      canChat: true,
      canReadWall: false,
      canPost: false,
      unreadChat: false,
      photoUploadsAvailable: false,
    },
    "PLANNING",
    (path) => (path === "/chat" ? Response.json({ items: [], nextCursor: null }) : undefined),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Event chat" }));
  expect(await screen.findByText("No messages yet")).toBeVisible();
  act(() => intersections.intersect());
  expect(marks).toEqual([]);
  client.clear();
});

it("publishes a text-only post optimistically while photo storage is unavailable", async () => {
  let serviceOnline = false;
  let published: EventWallPost | undefined;
  const write = Promise.withResolvers<Response>();
  const { client, fetcher } = setup(
    {
      canChat: false,
      canReadWall: true,
      canPost: true,
      unreadChat: false,
      photoUploadsAvailable: false,
    },
    "CONFIRMED",
    (path, method) => {
      if (path === "/posts") if (method === "POST") return write.promise;
      if (path === "/posts")
        return serviceOnline
          ? Response.json({ items: published ? [published] : [], nextCursor: null })
          : serviceUnavailable();
    },
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  expect(await screen.findByText("Could not load posts")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Event chat" })).toBeNull();
  expect(screen.getByText("Photo uploads are unavailable")).toBeVisible();
  serviceOnline = true;
  const wall = screen.getByRole("region", { name: "Event wall" });
  fireEvent.click(within(wall).getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No posts yet")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "New post" }));
  expect(screen.queryByText("Caption")).toBeNull();
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Caption" }), {
    target: { value: "Bring some snacks" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(await screen.findByText("Bring some snacks")).toBeVisible();
  expect(screen.getByRole("button", { name: "Comments (0)" })).toBeDisabled();
  published = {
    id: postId,
    author,
    caption: "Bring some snacks",
    createdAt: at,
    photos: [],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  await act(() => write.resolve(Response.json(published, { status: 201 })));
  await waitFor(() => expect(screen.getByRole("button", { name: "Comments (0)" })).toBeEnabled());
  expect(fetcher.mock.calls.some(([url]) => url.includes("/photos"))).toBe(false);
  client.clear();
});

it("shows the social affordances before unread attention is fetched", async () => {
  const approved = {
    canChat: true,
    canReadWall: true,
    canPost: false,
    unreadChat: false,
    photoUploadsAvailable: false,
  };
  const request = Promise.withResolvers<Response>();
  const { client } = setup(
    approved,
    "CONFIRMED",
    (path) => (path === "" ? request.promise : undefined),
    approved,
  );
  expect(await screen.findByRole("button", { name: "Event chat" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "Wall" })).toBeVisible();
  await act(() => request.resolve(Response.json({ ...approved, unreadChat: true })));
  expect(await screen.findByRole("button", { name: "Event chat, unread messages" })).toBeVisible();
  client.clear();
});

it("moves between photos and recovers failed loads and writes in a comment thread", async () => {
  const additionalPhoto = "c260eeb23b4b41fd9dc0bff5";
  const nextComment = "e8c1176f155f446a984c446c";
  let commentsOnline = false;
  let nextPageOnline = false;
  let commentWriteOnline = false;
  const commentWrite = Promise.withResolvers<Response>();
  let commentRequests = 0;
  let reactionOnline = false;
  const reactionResponse = Promise.withResolvers<void>();
  let hasNewComment = false;
  let selected = false;
  const post = () => ({
    id: postId,
    author,
    caption: "Two photos",
    createdAt: at,
    photos: [
      { id: photoId, width: 400, height: 300 },
      { id: additionalPhoto, width: 320, height: 200 },
    ],
    commentCount: hasNewComment ? 3 : 2,
    reactions: { like: selected ? 1 : 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: selected ? "like" : null,
  });
  const newComment = {
    id: "e8c1176f155f446a984c446d",
    author,
    createdAt: at,
    text: "Looking forward to the next event",
  };
  const { client } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: false,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
    (path, method, params) => {
      if (path === "/posts") return Response.json({ items: [post()], nextCursor: null });
      if (path === `/photos/${additionalPhoto}`) return serviceUnavailable();
      if (path === `/posts/${postId}/reaction`) {
        if (!reactionOnline) return serviceUnavailable();
        return reactionResponse.promise.then(() => {
          selected = !selected;
          return Response.json(post());
        });
      }
      if (path !== `/posts/${postId}/comments`) return;
      if (method === "POST") {
        commentRequests += 1;
        if (!commentWriteOnline) return serviceUnavailable();
        return commentWrite.promise;
      }
      if (!commentsOnline) return serviceUnavailable();
      if (params.has("cursor")) {
        if (!nextPageOnline) return serviceUnavailable();
        return Response.json({
          items: [
            { id: nextComment, author, createdAt: at, text: "The venue was great" },
            ...(hasNewComment ? [newComment] : []),
          ],
          nextCursor: null,
        });
      }
      return Response.json({
        items: [{ id: commentId, author, createdAt: at, text: "Thanks for having us" }],
        nextCursor: commentId,
      });
    },
  );

  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open photo 1" }));
  const viewer = within(await screen.findByRole("dialog", { name: "Event photo" }));
  expect(await viewer.findByRole("img", { name: "Event photo" })).toBeVisible();
  expect(viewer.getByRole("button", { name: "Previous photo" })).toBeDisabled();
  fireEvent.click(viewer.getByRole("button", { name: "Next photo" }));
  expect(await viewer.findByRole("img", { name: "Photo unavailable" })).toBeVisible();
  expect(viewer.getByRole("button", { name: "Next photo" })).toBeDisabled();
  fireEvent.click(viewer.getByRole("button", { name: "Previous photo" }));
  expect(await viewer.findByRole("img", { name: "Event photo" })).toBeVisible();
  fireEvent.click(viewer.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  const react = screen.getByRole("button", { name: "Like" });
  fireEvent.click(react);
  expect(await screen.findByText("Could not update reaction. Try again.")).toBeVisible();
  expect(react).toHaveAttribute("aria-pressed", "false");
  reactionOnline = true;
  fireEvent.click(react);
  await waitFor(() => expect(react).toHaveAttribute("aria-pressed", "true"));
  expect(react).toBeDisabled();
  expect(screen.getByRole("button", { name: "Open photo 1" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Comments (2)" })).toBeDisabled();
  const changing = react.closest("[aria-busy=true]");
  expect(changing).toHaveClass("opacity-55");
  fireEvent.click(react);
  expect(react).toHaveAttribute("aria-pressed", "true");
  reactionResponse.resolve();
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(react).toBeEnabled();
  expect(react).toHaveAttribute("aria-pressed", "true");

  fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
  const thread = within(screen.getByRole("region", { name: "Comments" }));
  expect(await thread.findByText("Could not load comments")).toBeVisible();
  commentsOnline = true;
  fireEvent.click(thread.getByRole("button", { name: "Try again" }));
  expect(await thread.findByText("Thanks for having us")).toBeVisible();
  fireEvent.click(thread.getByRole("button", { name: "Load more comments" }));
  const retry = await thread.findByRole("button", { name: "Try again" });
  nextPageOnline = true;
  fireEvent.click(retry);
  expect(await thread.findByText("The venue was great")).toBeVisible();

  const draft = thread.getByRole("textbox", { name: "Write a comment" });
  const form = draft.closest("form") as HTMLFormElement;
  const send = thread.getByRole("button", { name: "Send comment" });
  expect(send).toBeDisabled();
  fireEvent.submit(form);
  expect(commentRequests).toBe(0);
  fireEvent.change(draft, { target: { value: "Looking forward to the next event" } });
  fireEvent.click(send);
  expect(await thread.findByText("Could not send comment. Try again.")).toBeVisible();
  expect(draft).toHaveValue("Looking forward to the next event");
  commentWriteOnline = true;
  fireEvent.click(send);
  await waitFor(() => {
    expect(send).toBeDisabled();
    expect(commentRequests).toBe(2);
  });
  fireEvent.change(draft, { target: { value: "A second comment" } });
  fireEvent.submit(form);
  expect(commentRequests).toBe(2);
  hasNewComment = true;
  await act(() => commentWrite.resolve(Response.json(newComment, { status: 201 })));
  expect(
    await thread.findByText("Looking forward to the next event", { selector: "p" }),
  ).toBeVisible();
  expect(draft).toHaveValue("A second comment");
  expect(commentRequests).toBe(2);
  expect(thread.queryByText("Wait a moment before commenting again.")).toBeNull();
  expect(send).toBeDisabled();
  await waitFor(() => expect(send).toBeEnabled(), { timeout: 3500 });
  fireEvent.click(await screen.findByRole("button", { name: "Comments (3)" }));
  expect(screen.queryByRole("region", { name: "Comments" })).toBeNull();
  client.clear();
});

it("loads the next wall page on scroll and keeps the existing posts available if it fails", async () => {
  const heldPage = Promise.withResolvers<Response>();
  const first: EventWallPost = {
    id: postId,
    author,
    caption: "Current wall post",
    createdAt: at,
    photos: [{ id: photoId, width: 400, height: 300 }],
    commentCount: 0,
    reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
    viewerReaction: null,
  };
  let requests = 0;
  let recovered = false;
  const { client } = setup(
    {
      canChat: true,
      canReadWall: true,
      canPost: true,
      unreadChat: false,
      photoUploadsAvailable: true,
    },
    "CONFIRMED",
    (path, method, params) => {
      if (path !== "/posts" || method !== "GET") return;
      if (!params.has("cursor")) return Response.json({ items: [first], nextCursor: postId });
      expect(params.get("cursor")).toBe(postId);
      requests += 1;
      if (requests === 1) return heldPage.promise;
      if (!recovered) return serviceUnavailable();
      return Response.json({
        items: [{ ...first, id: olderId, caption: "", commentCount: 1 }],
        nextCursor: null,
      });
    },
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Wall" }));
  const firstPost = await screen.findByText("Current wall post");
  expect(requests).toBe(0);
  fireEvent.wheel(window);
  await waitFor(() => expect(requests).toBe(1));
  fireEvent.wheel(window);
  await act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)));
  expect(requests).toBe(1);

  await act(() => heldPage.resolve(serviceUnavailable()));
  const retry = await screen.findByRole("button", { name: "Could not load posts. Try again" });
  expect(firstPost).toBeVisible();
  expect(requests).toBe(2);
  fireEvent.wheel(window);
  await act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)));
  expect(requests).toBe(2);

  recovered = true;
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: "Comments (1)" })).toBeVisible();
  expect(firstPost).toBeVisible();
  fireEvent.wheel(window);
  await act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)));
  expect(requests).toBe(3);
  client.clear();
});

it("retains the chat scroll position and a new draft while a send is pending", async () => {
  const send = Promise.withResolvers<Response>();
  const nextId = "c68b4cbe95424113837283d5";
  let incoming = true;
  const { client, fetcher, marks, intersections } = setup(
    {
      canChat: true,
      canReadWall: false,
      canPost: false,
      unreadChat: true,
      photoUploadsAvailable: false,
    },
    "PLANNING",
    (path, method, params) => {
      if (path !== "/chat") return;
      if (method === "POST") return send.promise;
      if (!incoming || !params.has("after")) return;
      incoming = false;
      return Response.json({
        items: [
          {
            id: commentId,
            author,
            text: "A new message from another player",
            createdAt: "2030-06-01T10:01:00.000Z",
          },
        ],
        nextCursor: null,
      });
    },
  );
  fireEvent.click(await screen.findByRole("button", { name: "Event chat, unread messages" }));
  const chat = within(await screen.findByRole("dialog", { name: "Event chat" }));
  const list = await chat.findByRole("list", { name: "Messages" });
  const viewport = list.parentElement as HTMLElement;
  const marker = viewport.lastElementChild as HTMLElement;
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
  const geometry = vi
    .spyOn(marker, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 200, 1, 1));
  act(() => intersections.intersect(true));
  act(() => intersections.intersect(false));
  expect(marks).toHaveLength(0);

  let scrollHeight = 620;
  Object.defineProperties(viewport, {
    scrollHeight: { get: () => scrollHeight },
    clientHeight: { value: 100 },
  });
  viewport.scrollTop = 42;
  fireEvent.scroll(viewport);
  fireEvent.click(chat.getByRole("button", { name: "Older messages" }));
  scrollHeight = 800;
  expect(await chat.findByText("An older message")).toBeVisible();
  expect(viewport.scrollTop).toBe(222);

  await act(() =>
    client.refetchQueries({ predicate: (query) => query.queryKey.at(-1) === "chat" }),
  );
  expect(await chat.findByText("A new message from another player")).toBeVisible();
  expect(viewport.scrollTop).toBe(222);

  const draft = chat.getByRole("textbox", { name: "Write a message" });
  const button = chat.getByRole("button", { name: "Send message" });
  fireEvent.change(draft, { target: { value: "First draft" } });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeDisabled());
  fireEvent.change(draft, { target: { value: "Second draft" } });
  fireEvent.submit(draft.closest("form") as HTMLFormElement);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  geometry.mockReturnValue(new DOMRect(0, 90, 1, 1));
  await act(() =>
    send.resolve(
      Response.json({
        id: nextId,
        author,
        createdAt: "2030-06-01T10:02:00.000Z",
        text: "First draft",
      }),
    ),
  );
  expect(await chat.findByText("First draft")).toBeVisible();
  expect(draft).toHaveValue("Second draft");
  expect(button).toBeEnabled();
  expect(viewport.scrollTop).toBe(scrollHeight);
  act(() => intersections.intersect());
  await waitFor(() => expect(marks).toContainEqual({ throughId: nextId }));
  client.clear();
});
