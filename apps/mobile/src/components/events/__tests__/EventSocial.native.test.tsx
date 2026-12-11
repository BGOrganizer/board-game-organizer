import { URL } from "node:url";
import type {
  EventChatMessage,
  EventSocialAccess,
  EventWallComment,
  EventWallPost,
} from "@board-game-organizer/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import { scrollNativeListToEnd } from "@/test/nativeListGeometry";
import { EventChat } from "../EventChat";
import { EventWall } from "../EventWall";
import { EventWallPhoto } from "../EventWallPhoto";

const picker = vi.hoisted(() => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("expo-image-picker", () => picker);
vi.mock("expo-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("expo-router")>()),
  useNavigation: () => ({ getState: () => ({ type: "stack" }) }),
}));
vi.mock("expo-router/react-navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("expo-router/react-navigation")>()),
  useIsFocused: () => true,
}));

const eventId = "fe3e1a56-652f-4fa2-84d9-6534c7f7dc01";
const postId = "000000000000000000000010";
const photoId = "000000000000000000000021";
const olderMessageId = "000000000000000000000002";
const latestMessageId = "000000000000000000000003";
const path = `/api/events/${eventId}/social`;
const options = {
  apiUrl: "https://event-social-native.test",
  userId: "owner",
  getToken: async () => "fixture-token",
};
const access: EventSocialAccess = {
  canChat: true,
  canReadWall: true,
  canPost: true,
  unreadChat: true,
  photoUploadsAvailable: true,
};
const author = { id: "host", username: "host", avatarUrl: null, role: "moderator" } as const;
const createdAt = "2030-07-14T16:00:00.000Z";
const latest: EventChatMessage = {
  id: latestMessageId,
  author,
  createdAt,
  text: "Planning starts soon",
};
const post: EventWallPost = {
  id: postId,
  caption: "Thanks for playing",
  author,
  createdAt,
  commentCount: 1,
  photos: [{ id: photoId, width: 800, height: 600 }],
  reactions: { like: 1, love: 0, celebrate: 0, trophy: 0 },
  viewerReaction: null,
};
const json = (body: unknown, status = 200) => Response.json(body, { status });
type RequestRow = { url: string; method: string; body: Record<string, unknown> };

let queryClient: QueryClient;
let requests: RequestRow[];
let state: {
  access: EventSocialAccess;
  accessStatus: number;
  chatStatus: number;
  historyStatus: number;
  chatEmpty: boolean;
  sendStatus: number;
  photoStatus: number;
  publishStatus: number;
  deleteStatus: number;
  reactionStatus: number;
  commentStatus: number;
  nextPosts: EventWallPost[];
  nextPostsStatus: number;
  posts: EventWallPost[];
  comments: EventWallComment[];
};
let oldAppState: typeof AppState.currentState;
beforeEach(() => {
  oldAppState = AppState.currentState;
  AppState.currentState = "active";
  requests = [];
  state = {
    access,
    accessStatus: 200,
    chatStatus: 200,
    historyStatus: 200,
    chatEmpty: false,
    sendStatus: 200,
    photoStatus: 200,
    publishStatus: 200,
    deleteStatus: 200,
    reactionStatus: 200,
    commentStatus: 200,
    nextPosts: [],
    nextPostsStatus: 200,
    posts: [post],
    comments: [{ id: latestMessageId, author, createdAt, text: "See you next time" }],
  };
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  picker.launchImageLibraryAsync.mockReset();
  vi.stubGlobal(
    "FileReader",
    class {
      static LOADING = 1;
      readyState = 0;
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.result = "data:image/webp;base64,UklGRg==";
        this.onload?.();
      }
      abort() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.origin !== options.apiUrl) throw new Error("Unexpected fixture API");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture-token");
      const http = init?.method ?? "GET";
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      requests.push({ url: url.pathname, method: http, body });
      if (url.pathname === path)
        return json(
          state.accessStatus === 200 ? state.access : { error: "EVENT_NOT_FOUND" },
          state.accessStatus,
        );
      if (url.pathname === `${path}/chat`) {
        if (http === "POST") {
          if (state.sendStatus !== 200)
            return json({ error: "Fixture send failed" }, state.sendStatus);
          return json({
            id: "000000000000000000000004",
            author: { ...author, id: options.userId, username: "owner", role: "participant" },
            createdAt: "2030-07-14T16:00:01.000Z",
            text: body.text,
          });
        }
        if (state.chatStatus !== 200)
          return json({ error: "Fixture chat unavailable" }, state.chatStatus);
        if (url.searchParams.has("before") && state.historyStatus !== 200)
          return json({ error: "Fixture older chat unavailable" }, state.historyStatus);
        if (state.chatEmpty) return json({ items: [], nextCursor: null });
        return json(
          url.searchParams.has("before")
            ? {
                items: [{ ...latest, id: olderMessageId, text: "Earlier message" }],
                nextCursor: null,
              }
            : { items: [latest], nextCursor: latestMessageId },
        );
      }
      if (url.pathname === `${path}/chat/read`) return json({ unreadChat: false });
      if (url.pathname === `${path}/posts`) {
        if (http === "POST") {
          if (state.publishStatus !== 200)
            return json({ error: "Fixture publication failed" }, state.publishStatus);
          const created = {
            ...post,
            id: "000000000000000000000011",
            caption: String(body.caption),
            commentCount: 0,
          };
          state.posts = [created, ...state.posts];
          return json(created);
        }
        if (url.searchParams.has("cursor")) {
          if (state.nextPostsStatus !== 200)
            return json({ error: "Fixture next wall page unavailable" }, state.nextPostsStatus);
          return json({ items: state.nextPosts, nextCursor: null });
        }
        return json({ items: state.posts, nextCursor: state.nextPosts.length ? postId : null });
      }
      if (url.pathname === `${path}/posts/${postId}/reaction`) {
        if (state.reactionStatus !== 200)
          return json({ error: "Fixture reaction failed" }, state.reactionStatus);
        state.posts =
          body.emoji === "love"
            ? [{ ...post, viewerReaction: "love", reactions: { ...post.reactions, love: 1 } }]
            : [post];
        return json(state.posts[0]);
      }
      if (url.pathname === `${path}/posts/${postId}/comments`) {
        if (http === "POST") {
          if (state.commentStatus !== 200)
            return json({ error: "Fixture comment failed" }, state.commentStatus);
          const created = { ...state.comments[0], id: olderMessageId, text: String(body.text) };
          state.comments = [...state.comments, created];
          return json(created);
        }
        return json({ items: state.comments, nextCursor: null });
      }
      if (url.pathname === `${path}/posts/${postId}` && http === "DELETE") {
        if (state.deleteStatus !== 200)
          return json({ error: "Fixture deletion failed" }, state.deleteStatus);
        state.posts = [];
        return json({ deleted: true });
      }
      if (url.pathname === `${path}/photos` && http === "POST") return json(post.photos[0]);
      if (url.pathname === `${path}/photos/${photoId}`) {
        if (state.photoStatus !== 200)
          return json({ error: "Photo unavailable" }, state.photoStatus);
        return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
          headers: { "content-type": "image/webp" },
        });
      }
      throw new Error(`Unexpected fixture request: ${http} ${url.pathname}`);
    }),
  );
});
afterEach(async () => {
  await cleanup();
  queryClient.clear();
  AppState.currentState = oldAppState;
  vi.unstubAllGlobals();
});

function Fixture({
  mode,
  capabilities = access,
}: {
  mode: "chat" | "wall" | "photo";
  capabilities?: EventSocialAccess;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <NativeTestProviders>
        {mode === "chat" ? (
          <EventChat options={options} eventId={eventId} />
        ) : mode === "wall" ? (
          <EventWall
            options={options}
            eventId={eventId}
            access={capabilities}
            active
            header={null}
          />
        ) : (
          <EventWallPhoto
            options={options}
            eventId={eventId}
            photoId={photoId}
            size="thumbnail"
            style={{ width: 124, height: 124 }}
          />
        )}
      </NativeTestProviders>
    </QueryClientProvider>
  );
}

it("loads older chat pages, keeps a failed draft, and reconciles the successful message", async () => {
  state.historyStatus = 503;
  await render(<Fixture mode="chat" />);
  expect(await screen.findByText(latest.text)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("event-chat-older"));
  const retryHistory = await screen.findByRole("button", { name: "Try again" }, { timeout: 4000 });
  expect(screen.getByText(latest.text)).toBeOnTheScreen();
  state.historyStatus = 200;
  await fireEvent.press(retryHistory);
  expect(await screen.findByText("Earlier message")).toBeOnTheScreen();
  const input = screen.getByTestId("event-chat-input");
  await fireEvent.changeText(input, "  See you tonight  ");
  state.sendStatus = 503;
  await fireEvent.press(screen.getByTestId("event-chat-send"));
  expect(await screen.findByText("Could not send message")).toBeOnTheScreen();
  expect(input.props.value).toBe("  See you tonight  ");
  state.sendStatus = 200;
  await fireEvent.press(screen.getByTestId("event-chat-send"));
  expect(await screen.findByText("See you tonight")).toBeOnTheScreen();
  expect(requests.filter(({ method }) => method === "POST").map(({ body }) => body.text)).toEqual([
    "See you tonight",
    "See you tonight",
  ]);
  expect(screen.getByTestId("event-chat-input").props.value).toBe("");
});

it.each(["denied capability", "forbidden conversation"] as const)(
  "fails closed for %s",
  async (scenario) => {
    if (scenario === "denied capability") state.access = { ...access, canChat: false };
    else state.chatStatus = 403;
    await render(<Fixture mode="chat" />);
    expect(await screen.findByText("This event chat is unavailable")).toBeOnTheScreen();
    expect(screen.queryByTestId("event-chat-input")).toBeNull();
    expect(screen.queryByText(latest.text)).toBeNull();
  },
);

it.each(["access", "messages"] as const)(
  "keeps a failed chat %s fetch distinct from an empty conversation after retry",
  async (resource) => {
    if (resource === "access") state.accessStatus = 503;
    else state.chatStatus = 503;
    state.chatEmpty = true;
    await render(<Fixture mode="chat" />);
    expect(
      await screen.findByText("Could not load event chat", {}, { timeout: 4000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByText("No messages yet")).toBeNull();
    state.accessStatus = 200;
    state.chatStatus = 200;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No messages yet")).toBeOnTheScreen();
    expect(screen.getByTestId("event-chat-send")).toBeDisabled();
  },
);

it("allows a participant to react and comment while withholding the composer", async () => {
  await render(<Fixture mode="wall" capabilities={{ ...access, canPost: false }} />);
  expect(await screen.findByText(post.caption)).toBeOnTheScreen();
  expect(screen.queryByTestId("event-wall-new-post")).toBeNull();
  await fireEvent.press(screen.getByTestId("event-wall-reaction-love"));
  await waitFor(() =>
    expect(screen.getByTestId("event-wall-reaction-love").props.accessibilityState.selected).toBe(
      true,
    ),
  );
  state.reactionStatus = 503;
  await fireEvent.press(screen.getByTestId("event-wall-reaction-love"));
  expect(await screen.findByText("Could not update reaction")).toBeOnTheScreen();
  expect(screen.getByTestId("event-wall-reaction-love")).toBeSelected();
  state.reactionStatus = 200;
  await fireEvent.press(screen.getByTestId("event-wall-reaction-love"));
  await waitFor(() => expect(screen.getByTestId("event-wall-reaction-love")).not.toBeSelected());
  expect(requests.filter(({ method }) => method === "PUT").map(({ body }) => body.emoji)).toEqual([
    "love",
    null,
    null,
  ]);
  await fireEvent.press(screen.getByTestId("event-wall-open-comments"));
  expect(
    await screen.findByText("See you next time", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  await fireEvent.changeText(
    screen.getByTestId("event-wall-comment-input", { includeHiddenElements: true }),
    "Thanks!",
  );
  state.commentStatus = 503;
  await fireEvent.press(
    screen.getByTestId("event-wall-send-comment", { includeHiddenElements: true }),
  );
  expect(
    await screen.findByText("Could not send comment", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  expect(
    screen.getByTestId("event-wall-comment-input", { includeHiddenElements: true }).props.value,
  ).toBe("Thanks!");
  state.commentStatus = 200;
  await fireEvent.press(
    screen.getByTestId("event-wall-send-comment", { includeHiddenElements: true }),
  );
  expect(await screen.findByText("Thanks!", { includeHiddenElements: true })).toBeOnTheScreen();
  expect(requests.some(({ method, url }) => method === "POST" && url.endsWith("/comments"))).toBe(
    true,
  );
});

it("keeps the first wall page visible and retries a failed next page", async () => {
  const olderPost = { ...post, id: "000000000000000000000008", caption: "Older wall post" };
  state.nextPosts = [olderPost];
  state.nextPostsStatus = 503;
  await render(<Fixture mode="wall" />);
  expect(await screen.findByText(post.caption)).toBeOnTheScreen();
  await scrollNativeListToEnd(screen.getByTestId("event-wall-posts"));
  expect(
    await screen.findByText("Could not load event wall", {}, { timeout: 4000 }),
  ).toBeOnTheScreen();
  expect(screen.getByText(post.caption)).toBeOnTheScreen();
  state.nextPostsStatus = 200;
  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(olderPost.caption)).toBeOnTheScreen();
});

it("uploads selected photos, publishes their IDs, and loads the protected full image", async () => {
  picker.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///fixture.webp", base64: "UklGRg==" }],
  });
  await render(<Fixture mode="wall" />);
  expect(await screen.findByText(post.caption)).toBeOnTheScreen();
  await fireEvent.press(await screen.findByTestId("event-wall-open-photo"));
  await waitFor(() => expect(requests.filter(({ url }) => url.endsWith(photoId))).toHaveLength(2));
  await fireEvent.press(screen.getByRole("button", { name: "Close", includeHiddenElements: true }));
  await fireEvent.press(screen.getByTestId("event-wall-new-post"));
  await fireEvent.changeText(
    screen.getByTestId("event-wall-caption", { includeHiddenElements: true }),
    "New memory",
  );
  await fireEvent.press(
    screen.getByTestId("event-wall-choose-photos", { includeHiddenElements: true }),
  );
  await waitFor(() =>
    expect(screen.getByTestId("event-wall-publish", { includeHiddenElements: true })).toBeEnabled(),
  );
  state.publishStatus = 503;
  await fireEvent.press(screen.getByTestId("event-wall-publish", { includeHiddenElements: true }));
  expect(
    await screen.findByText("Could not publish event post", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  state.publishStatus = 200;
  await fireEvent.press(screen.getByTestId("event-wall-publish", { includeHiddenElements: true }));
  expect(await screen.findByText("New memory")).toBeOnTheScreen();
  expect(requests.filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([
    { base64: "UklGRg==" },
    { caption: "New memory", photoIds: [photoId] },
    { caption: "New memory", photoIds: [photoId] },
  ]);
});

it("lets the manager retry deleting a post while photo uploads are unavailable", async () => {
  state.deleteStatus = 503;
  await render(<Fixture mode="wall" capabilities={{ ...access, photoUploadsAvailable: false }} />);
  expect(await screen.findByText("Photo uploads are unavailable")).toBeOnTheScreen();
  expect(await screen.findByText(post.caption)).toBeOnTheScreen();
  expect(screen.queryByTestId("event-wall-new-post")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Delete post" }));
  expect(
    await screen.findByText("Delete post?", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByTestId("confirmation-action-0", { includeHiddenElements: true }),
  );
  expect(
    await screen.findByText("Could not delete post", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  state.deleteStatus = 200;
  await fireEvent.press(
    screen.getByTestId("confirmation-action-0", { includeHiddenElements: true }),
  );
  expect(await screen.findByText("No posts yet")).toBeOnTheScreen();
  expect(screen.queryByText(post.caption)).toBeNull();
});

it("ignores canceled picking, rejects unavailable and oversized assets, then removes a photo", async () => {
  picker.launchImageLibraryAsync
    .mockResolvedValueOnce({ canceled: true, assets: null })
    .mockRejectedValueOnce(new Error("System photo access unavailable"))
    .mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: "file:///unavailable.webp" },
        { uri: "file:///large.webp", base64: "A".repeat(2_700_000) },
        { uri: "file:///selected.webp", base64: "UklGRg==" },
        { uri: "file:///selected.webp", base64: "UklGRg==" },
      ],
    });
  await render(<Fixture mode="wall" />);
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  const hidden = { includeHiddenElements: true };
  const choosePhotos = () =>
    fireEvent.press(screen.getByTestId("event-wall-choose-photos", hidden));
  const publish = () => screen.getByTestId("event-wall-publish", hidden);
  await choosePhotos();
  expect(publish()).toBeDisabled();
  expect(screen.queryByText("Could not select photos", hidden)).toBeNull();
  await choosePhotos();
  expect(await screen.findByText("Could not select photos", hidden)).toBeOnTheScreen();
  await choosePhotos();
  expect(await screen.findByText("Choose a supported photo up to 2 MB", hidden)).toBeOnTheScreen();
  expect(screen.getAllByLabelText("Selected photo", hidden)).toHaveLength(1);
  expect(publish()).toBeEnabled();
  await fireEvent.press(screen.getByRole("button", { name: "Remove photo", ...hidden }));
  expect(screen.queryByLabelText("Selected photo", hidden)).toBeNull();
  expect(publish()).toBeDisabled();
  expect(requests.some(({ method }) => method === "POST")).toBe(false);
});

it("offers an authenticated retry for a failed photo and drops it when the screen unmounts", async () => {
  state.photoStatus = 503;
  await render(<Fixture mode="photo" />);
  const retry = await screen.findByRole("button", { name: "Retry loading photo" });
  state.photoStatus = 200;
  await fireEvent.press(retry);
  expect(await screen.findByLabelText("Event photo")).toBeOnTheScreen();
  await act(() => queryClient.clear());
  expect(requests.filter(({ url }) => url.endsWith(photoId))).toHaveLength(2);
});
