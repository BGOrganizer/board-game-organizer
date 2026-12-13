import { URL } from "node:url";
import type {
  EventChatMessage,
  EventSocialAccess,
  EventWallComment,
  EventWallPost,
} from "@board-game-organizer/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { AppState, DeviceEventEmitter, Linking, Platform } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EventChatScreen from "@/app/event/chat";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import {
  measureNativeList,
  measureNativeListCells,
  scrollNativeListToEnd,
} from "@/test/nativeListGeometry";
import { EventChat } from "../EventChat";
import { EventWall } from "../EventWall";
import { EventWallPhoto } from "../EventWallPhoto";

const picker = vi.hoisted(() => ({
  getCameraPermissionsAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));
const navigation = vi.hoisted(() => ({
  focused: true,
  authorized: true,
  routeEventId: undefined as string | undefined,
}));
vi.mock("expo-image-picker", () => picker);
vi.mock("expo-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("expo-router")>()),
  useNavigation: () => ({ getState: () => ({ type: "stack" }) }),
  useLocalSearchParams: () => ({ eventId: navigation.routeEventId }),
}));
vi.mock("expo-router/react-navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("expo-router/react-navigation")>()),
  useIsFocused: () => navigation.focused,
}));
vi.mock("@/lib/useCommunityApi", () => ({
  useCommunityApi: () =>
    navigation.authorized ? options : { ...options, userId: undefined, enabled: false },
}));

const eventId = "fe3e1a56-652f-4fa2-84d9-6534c7f7dc01";
const postId = "000000000000000000000010";
const photoId = "000000000000000000000021";
const secondPhotoId = "000000000000000000000022";
const secondPhoto = "UklGRw==";
const olderMessageId = "000000000000000000000002";
const latestMessageId = "000000000000000000000003";
const path = `/api/events/${eventId}/social`;
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((fulfill, fail) => {
    resolve = fulfill;
    reject = fail;
  });
  return { promise, resolve, reject };
}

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
  backlog: EventChatMessage[];
  sendStatus: number;
  pendingMessage?: Promise<void>;
  photoStatus: number;
  photoDecode: "success" | "error" | "invalid" | "pending";
  finishPhotoDecode?: (failure?: boolean) => void;
  abortedPhotoDecodes: number;
  pendingPhotoBody?: Promise<Blob>;
  readingPhotoBody: boolean;
  rejectSecondUpload: boolean;
  pendingUpload?: Promise<void>;
  pendingPublish?: Promise<void>;
  pendingDelete?: Promise<void>;
  publishStatus: number;
  deleteStatus: number;
  reactionStatus: number;
  pendingReaction?: Promise<void>;
  commentStatus: number;
  listCommentsStatus: number;
  nextComments: EventWallComment[];
  nextCommentsStatus: number;
  pendingComment?: Promise<void>;
  listPostsStatus: number;
  nextPosts: EventWallPost[];
  nextPostsStatus: number;
  posts: EventWallPost[];
  comments: EventWallComment[];
};
let oldAppState: typeof AppState.currentState;
const platformDescriptor = Object.getOwnPropertyDescriptor(Platform, "OS");
beforeEach(() => {
  oldAppState = AppState.currentState;
  AppState.currentState = "active";
  navigation.focused = navigation.authorized = true;
  navigation.routeEventId = eventId;
  requests = [];
  state = {
    access,
    accessStatus: 200,
    chatStatus: 200,
    historyStatus: 200,
    chatEmpty: false,
    backlog: [],
    sendStatus: 200,
    photoStatus: 200,
    photoDecode: "success",
    abortedPhotoDecodes: 0,
    readingPhotoBody: false,
    rejectSecondUpload: false,
    publishStatus: 200,
    deleteStatus: 200,
    reactionStatus: 200,
    commentStatus: 200,
    listCommentsStatus: 200,
    nextComments: [],
    nextCommentsStatus: 200,
    listPostsStatus: 200,
    nextPosts: [],
    nextPostsStatus: 200,
    posts: [post],
    comments: [{ id: latestMessageId, author, createdAt, text: "See you next time" }],
  };
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  picker.launchImageLibraryAsync.mockReset();
  picker.launchCameraAsync.mockReset();
  picker.requestCameraPermissionsAsync.mockReset();
  picker.getCameraPermissionsAsync
    .mockReset()
    .mockResolvedValue({ granted: true, canAskAgain: true });
  vi.stubGlobal(
    "FileReader",
    class {
      static LOADING = 1;
      readyState = 0;
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        if (state.photoDecode === "error") {
          this.onerror?.();
          return;
        }
        const complete = (failure?: boolean) => {
          this.readyState = 2;
          if (failure) {
            this.onerror?.();
            return;
          }
          this.result = state.photoDecode === "invalid" ? null : "data:image/webp;base64,UklGRg==";
          this.onload?.();
        };
        if (state.photoDecode === "pending") {
          this.readyState = 1;
          state.finishPhotoDecode = complete;
        } else complete();
      }
      abort() {
        state.abortedPhotoDecodes++;
        this.readyState = 2;
      }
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
          await state.pendingMessage;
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
            : url.searchParams.has("after")
              ? { items: [], nextCursor: null }
              : { items: [...state.backlog, latest], nextCursor: latestMessageId },
        );
      }
      if (url.pathname === `${path}/chat/read`) return json({ unreadChat: false });
      if (url.pathname === `${path}/posts`) {
        if (http === "POST") {
          await state.pendingPublish;
          if (state.publishStatus !== 200)
            return json({ error: "Fixture publication failed" }, state.publishStatus);
          const created = {
            ...post,
            id: "000000000000000000000011",
            caption: String(body.caption),
            photos: (body.photoIds as string[]).map((id) => ({ ...post.photos[0], id })),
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
        if (state.listPostsStatus !== 200)
          return json({ error: "Fixture wall unavailable" }, state.listPostsStatus);
        return json({ items: state.posts, nextCursor: state.nextPosts.length ? postId : null });
      }
      if (url.pathname === `${path}/posts/${postId}/reaction`) {
        await state.pendingReaction;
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
          const created = {
            author,
            createdAt,
            id: String(state.comments.length + 10).padStart(24, "0"),
            text: String(body.text),
          };
          await state.pendingComment;
          state.comments = [...state.comments, created];
          return json(created);
        }
        if (state.listCommentsStatus !== 200)
          return json({ error: "Fixture comments unavailable" }, state.listCommentsStatus);
        if (url.searchParams.has("cursor")) {
          if (state.nextCommentsStatus !== 200)
            return json(
              { error: "Fixture next comment page unavailable" },
              state.nextCommentsStatus,
            );
          return json({ items: state.nextComments, nextCursor: null });
        }
        return json({
          items: state.comments,
          nextCursor: state.nextComments.length ? latestMessageId : null,
        });
      }
      if (url.pathname === `${path}/posts/${postId}` && http === "DELETE") {
        await state.pendingDelete;
        if (state.deleteStatus !== 200)
          return json({ error: "Fixture deletion failed" }, state.deleteStatus);
        state.posts = [];
        return json({ deleted: true });
      }
      if (url.pathname === `${path}/photos` && http === "POST") {
        await state.pendingUpload;
        if (body.base64 !== secondPhoto) return json(post.photos[0]);
        if (state.rejectSecondUpload) return json({ error: "Fixture upload failed" }, 503);
        return json({ ...post.photos[0], id: secondPhotoId });
      }
      if (url.pathname === `${path}/photos/${photoId}`) {
        if (state.photoStatus !== 200)
          return json({ error: "Photo unavailable" }, state.photoStatus);
        const response = new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
          headers: { "content-type": "image/webp" },
        });
        const pending = state.pendingPhotoBody;
        if (pending) {
          response.blob = () => {
            state.readingPhotoBody = true;
            return pending;
          };
        }
        return response;
      }
      throw new Error(`Unexpected fixture request: ${http} ${url.pathname}`);
    }),
  );
});
afterEach(async () => {
  await cleanup();
  queryClient.clear();
  AppState.currentState = oldAppState;
  if (platformDescriptor) Object.defineProperty(Platform, "OS", platformDescriptor);
  vi.unstubAllGlobals();
});

function Fixture({
  mode,
  capabilities = access,
  enabled = true,
}: {
  mode: "chat" | "wall" | "photo" | "route";
  capabilities?: EventSocialAccess;
  enabled?: boolean;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <NativeTestProviders>
        {mode === "route" ? (
          <EventChatScreen />
        ) : mode === "chat" ? (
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
            options={{ ...options, enabled }}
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

it.each([
  { os: "android", show: "keyboardDidShow", hide: "keyboardDidHide" },
  { os: "ios", show: "keyboardWillShow", hide: "keyboardWillHide" },
] as const)(
  "keeps the $os composer above the keyboard and restores it when the keyboard closes",
  async ({ os, show, hide }) => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: os });
    const headerHeight = 68;
    await render(
      <HeaderHeightContext.Provider value={headerHeight}>
        <Fixture mode="chat" />
      </HeaderHeightContext.Provider>,
    );
    const input = await screen.findByTestId("event-chat-input");
    const viewport = screen.getByTestId("event-chat-viewport");
    const closedHeight = 844 - headerHeight;
    const keyboardTop = 550;
    const resize = (height: number) =>
      fireEvent.layout(viewport, { x: 0, y: 0, width: 390, height });
    const frame = {
      duration: 0,
      easing: "keyboard",
      endCoordinates: { screenX: 0, screenY: keyboardTop, width: 390, height: 844 - keyboardTop },
    };

    await resize(closedHeight);
    await fireEvent(input, "focus");
    await act(() => DeviceEventEmitter.emit(show, frame));
    expect(viewport).toHaveStyle({ paddingBottom: 844 - keyboardTop });
    await fireEvent.changeText(input, "Keyboard draft");
    expect(screen.getByTestId("event-chat-send")).toBeEnabled();

    await act(() => DeviceEventEmitter.emit(hide, frame));
    expect(viewport).toHaveStyle({ paddingBottom: 0 });
    expect(input).toHaveDisplayValue("Keyboard draft");

    // A window that has already resized to the keyboard needs no extra padding.
    await resize(keyboardTop - headerHeight);
    await act(() => DeviceEventEmitter.emit(show, frame));
    expect(viewport).toHaveStyle({ paddingBottom: 0 });
    await act(() => DeviceEventEmitter.emit(hide, frame));
  },
);

it("loads older chat pages, keeps a failed draft, and reconciles the successful message", async () => {
  state.historyStatus = 503;
  await render(<Fixture mode="chat" />);
  expect(await screen.findByText(latest.text)).toBeOnTheScreen();
  expect(screen.getByText("@host")).toBeOnTheScreen();
  expect(screen.getByLabelText("@host")).toBeOnTheScreen();
  expect(screen.queryByText("Moderator")).toBeNull();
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
  expect(await screen.findByText("@owner")).toBeOnTheScreen();
  expect(screen.queryByLabelText("@owner")).toBeNull();
  expect(screen.queryByText("Participant")).toBeNull();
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

it("resolves the chat route, keeps its draft scoped, and clears access on logout", async () => {
  navigation.routeEventId = undefined;
  const view = await render(<Fixture mode="route" />);
  expect(screen.getByText("This event chat is unavailable")).toBeOnTheScreen();
  expect(requests).toHaveLength(0);
  navigation.routeEventId = eventId;
  await view.rerender(<Fixture mode="route" />);
  expect(await screen.findByText(latest.text)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId("event-chat-input"), "Local session draft");
  navigation.authorized = false;
  await view.rerender(<Fixture mode="route" />);
  expect(screen.queryByText(latest.text)).toBeNull();
  expect(screen.queryByTestId("event-chat-input")).toBeNull();
  navigation.authorized = true;
  await view.rerender(<Fixture mode="route" />);
  expect(await screen.findByText(latest.text)).toBeOnTheScreen();
  expect(screen.getByTestId("event-chat-input").props.value).toBe("");
  expect(requests.some(({ method }) => method === "POST")).toBe(false);
});

it("reads only the latest chat message when visible in the focused foreground route", async () => {
  AppState.currentState = "background";
  navigation.focused = false;
  state.backlog = [
    {
      ...latest,
      id: olderMessageId,
      createdAt: "2030-07-14T15:15:00.000Z",
      author: {
        ...author,
        username: "Organizer",
        role: "admin",
        avatarUrl: "https://cdn.test/host.png",
      },
      text: "Older visible message",
    },
  ];
  const view = await render(<Fixture mode="chat" />);
  await waitFor(() => expect(requests.some(({ url }) => url === path)).toBe(true));
  expect(requests.some(({ url }) => url.endsWith("/chat"))).toBe(false);
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
  expect(requests.some(({ url }) => url.endsWith("/chat"))).toBe(false);
  navigation.focused = true;
  await view.rerender(<Fixture mode="chat" />);
  expect(await screen.findByText(latest.text)).toBeOnTheScreen();
  expect(screen.getByText("@Organizer")).toBeOnTheScreen();
  expect(screen.queryByText("Administrator")).toBeNull();
  const list = screen.getByTestId("event-chat-messages");
  const readRequests = () =>
    requests.filter(({ url, method }) => url.endsWith("/chat/read") && method === "PATCH");
  const scroll = (y: number) =>
    fireEvent.scroll(list, {
      timeStamp: performance.now(),
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 390, height: 212 },
        layoutMeasurement: { width: 390, height: 70 },
        zoomScale: 1,
      },
    });
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "background" }));
  await measureNativeList(list, { contentHeight: 212, viewportHeight: 70 });
  await measureNativeListCells(list, { cellHeight: 90 });
  await scroll(115);
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
  expect(readRequests()).toHaveLength(0);
  await scroll(0);
  await waitFor(() =>
    expect(readRequests().map(({ body }) => body.throughId)).toEqual([latestMessageId]),
  );
  await scroll(115);
  await scroll(0);
  expect(readRequests()).toHaveLength(1);
});

it("keeps a second draft written while the first chat message is being sent", async () => {
  Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
  const pending = deferred<void>();
  state.pendingMessage = pending.promise;
  state.backlog = [
    {
      ...latest,
      id: olderMessageId,
      createdAt: "2030-07-14T15:15:00.000Z",
      author: { ...author, username: "", role: "participant" },
      text: "Message from a deleted profile",
    },
  ];
  await render(<Fixture mode="chat" />);
  expect(await screen.findByText("Message from a deleted profile")).toBeOnTheScreen();
  const input = await screen.findByTestId("event-chat-input");
  const send = screen.getByTestId("event-chat-send");
  await fireEvent.changeText(input, "First message");
  await fireEvent.press(send);
  await waitFor(() => expect(send).toBeDisabled());
  await fireEvent.changeText(input, "A new draft");
  await act(() => pending.resolve());
  expect(await screen.findByText("First message")).toBeOnTheScreen();
  expect(input.props.value).toBe("A new draft");
  expect(requests.filter(({ method }) => method === "POST")).toHaveLength(1);
});

it("shows a manager’s identity on a wall post and a fallback for an unavailable commenter", async () => {
  state.posts = [
    {
      ...post,
      author: {
        ...author,
        username: "organizer",
        role: "admin",
        avatarUrl: "https://cdn.test/host.png",
      },
    },
  ];
  state.comments = [
    {
      ...state.comments[0],
      author: { ...author, username: "", avatarUrl: null, role: "participant" },
    },
  ];
  await render(<Fixture mode="wall" />);
  expect(await screen.findByText("@organizer")).toBeOnTheScreen();
  expect(screen.getByText("Administrator")).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("event-wall-open-comments"));
  const hidden = { includeHiddenElements: true };
  expect(await screen.findByText("Username unavailable", hidden)).toBeOnTheScreen();
  expect(screen.getByText("Participant", hidden)).toBeOnTheScreen();
  expect(screen.queryByText("@", hidden)).toBeNull();
});

it("allows a participant to react and comment while withholding the composer", async () => {
  state.comments = [
    { ...state.comments[0], author: { ...author, username: "player", role: "participant" } },
  ];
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
  expect(screen.getByText("@player", { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.getByText("Participant", { includeHiddenElements: true })).toBeOnTheScreen();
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

it.each([403, 503])("keeps a failed wall load (%s) distinct from an empty wall", async (status) => {
  state.listPostsStatus = status;
  state.posts = [];
  await render(<Fixture mode="wall" />);
  expect(
    await screen.findByText("Could not load event wall", {}, { timeout: 4000 }),
  ).toBeOnTheScreen();
  expect(screen.queryByText("No posts yet")).toBeNull();
  if (status === 403) {
    expect(screen.queryByTestId("event-wall-new-post")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  } else {
    state.listPostsStatus = 200;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No posts yet")).toBeOnTheScreen();
  }
});

it.each([403, 503])(
  "blocks sending denied comments and retries a transient list failure (%s)",
  async (status) => {
    state.listCommentsStatus = status;
    state.comments = [];
    const hidden = { includeHiddenElements: true };
    await render(<Fixture mode="wall" />);
    await fireEvent.press(await screen.findByTestId("event-wall-open-comments"));
    expect(
      await screen.findByText("Could not load comments", hidden, { timeout: 4000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByText("No comments yet", hidden)).toBeNull();
    if (status === 403) {
      expect(screen.queryByTestId("event-wall-comment-input", hidden)).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again", ...hidden })).toBeNull();
    } else {
      state.listCommentsStatus = 200;
      await fireEvent.press(screen.getByRole("button", { name: "Try again", ...hidden }));
      expect(await screen.findByText("No comments yet", hidden)).toBeOnTheScreen();
      expect(screen.getByTestId("event-wall-send-comment", hidden)).toBeDisabled();
    }
  },
);

it("shows a photo-only post without inserting a placeholder caption", async () => {
  state.posts = [{ ...post, caption: "" }];
  await render(<Fixture mode="wall" />);
  expect(await screen.findByTestId("event-wall-open-photo")).toBeOnTheScreen();
  expect(screen.queryByText(post.caption)).toBeNull();
});

it.each([
  {
    os: "android",
    show: "keyboardDidShow",
    hide: "keyboardDidHide",
    open: "event-wall-open-comments",
    input: "event-wall-comment-input",
    action: "event-wall-send-comment",
  },
  {
    os: "ios",
    show: "keyboardWillShow",
    hide: "keyboardWillHide",
    open: "event-wall-new-post",
    input: "event-wall-caption",
    action: "event-wall-cancel-post",
  },
] as const)(
  "keeps the $os wall composer in the keyboard-safe viewport",
  async ({ os, show, hide, open, input, action }) => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: os });
    const hidden = { includeHiddenElements: true };
    await render(<Fixture mode="wall" />);
    await fireEvent.press(await screen.findByTestId(open));
    const field = await screen.findByTestId(input, hidden);
    const viewport = screen.getByTestId("event-wall-sheet-viewport", hidden);
    expect(screen.getByTestId("event-wall-sheet-content", hidden)).toHaveStyle({
      top: 0,
      bottom: 0,
    });
    const resize = (height: number) =>
      fireEvent.layout(viewport, { x: 0, y: 0, width: 390, height });
    const keyboardTop = 470;
    const height = 844;
    const frame = {
      duration: 0,
      easing: "keyboard",
      endCoordinates: {
        screenX: 0,
        screenY: keyboardTop,
        width: 390,
        height: height - keyboardTop,
      },
    };

    await resize(height);
    await fireEvent(field, "focus");
    await act(() => DeviceEventEmitter.emit(show, frame));
    expect(viewport).toHaveStyle({ paddingBottom: height - keyboardTop });
    await fireEvent.changeText(field, "Keyboard draft");
    expect(screen.getByTestId(action, hidden)).toBeEnabled();

    if (input === "event-wall-caption") {
      for (const [content, expected] of [
        [85, 85],
        [240, 144],
        [24, 44],
      ]) {
        await fireEvent(field, "contentSizeChange", {
          nativeEvent: { contentSize: { width: 300, height: content } },
        });
        expect(field).toHaveStyle({ height: expected });
        expect(viewport).toHaveStyle({ paddingBottom: height - keyboardTop });
      }
    }

    if (os === "android") {
      expect(await screen.findByText("See you next time", hidden)).toBeOnTheScreen();
      await scrollNativeListToEnd(screen.getByTestId("event-wall-comments-list", hidden));
      expect(field).toHaveDisplayValue("Keyboard draft");
      expect(viewport).toHaveStyle({ paddingBottom: height - keyboardTop });
      await resize(keyboardTop);
      expect(viewport).toHaveStyle({ paddingBottom: 0 });
    }

    await act(() => DeviceEventEmitter.emit(hide, frame));
    expect(viewport).toHaveStyle({ paddingBottom: 0 });
    expect(field).toHaveDisplayValue("Keyboard draft");
  },
);

it("keeps loaded comments while retrying the next page, preserves an edited draft, and closes", async () => {
  const olderComment: EventWallComment = {
    id: "000000000000000000000001",
    author: { ...author, username: "@game-teacher", role: "demonstrator" },
    createdAt: "2030-07-14T15:15:00.000Z",
    text: "An earlier memory",
  };
  state.nextComments = [olderComment];
  state.nextCommentsStatus = 503;
  const hidden = { includeHiddenElements: true };
  await render(<Fixture mode="wall" />);
  await fireEvent.press(await screen.findByTestId("event-wall-open-comments"));
  expect(await screen.findByText("See you next time", hidden)).toBeOnTheScreen();
  await scrollNativeListToEnd(screen.getByTestId("event-wall-comments-list", hidden));
  expect(
    await screen.findByText("Could not load comments", hidden, { timeout: 4000 }),
  ).toBeOnTheScreen();
  expect(screen.getByText("See you next time", hidden)).toBeOnTheScreen();
  state.nextCommentsStatus = 200;
  await fireEvent.press(screen.getByRole("button", { name: "Try again", ...hidden }));
  expect(await screen.findByText(olderComment.text, hidden)).toBeOnTheScreen();
  expect(screen.getByText("Demonstrator", hidden)).toBeOnTheScreen();

  const comment = deferred<void>();
  state.pendingComment = comment.promise;
  const input = screen.getByTestId("event-wall-comment-input", hidden);
  const send = screen.getByTestId("event-wall-send-comment", hidden);
  await fireEvent(input, "focus", { nativeEvent: { target: 103 } });
  await fireEvent.changeText(input, "First comment");
  await fireEvent.press(send);
  await waitFor(() => expect(send).toBeDisabled());
  expect(await screen.findByText("First comment", hidden)).toBeOnTheScreen();
  await fireEvent(input, "blur", { nativeEvent: { target: 103 } });
  expect(input).toBeOnTheScreen();
  await fireEvent.changeText(input, "Still working on a new thought");
  await act(() => comment.resolve());
  expect(await screen.findByText("First comment", hidden)).toBeOnTheScreen();
  expect(screen.queryByText("Wait a moment before commenting again.", hidden)).toBeNull();
  expect(input.props.value).toBe("Still working on a new thought");
  expect(send).toBeDisabled();
  await waitFor(() => expect(send).toBeEnabled(), { timeout: 3500 });
  await fireEvent.press(send);
  expect(await screen.findByText("Still working on a new thought", hidden)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Close", ...hidden }));
  expect(screen.queryByTestId("event-wall-comment-input", hidden)).toBeNull();
  expect(requests.filter(({ method }) => method === "POST")).toHaveLength(2);
});

it.each([
  ["event-wall-take-photo", picker.launchCameraAsync],
  ["event-wall-choose-photos", picker.launchImageLibraryAsync],
] as const)("returns to the same draft after cropping with %s", async (button, launch) => {
  const hidden = { includeHiddenElements: true };
  const selection = deferred<{ canceled: false; assets: { uri: string; base64: string }[] }>();
  picker.getCameraPermissionsAsync.mockResolvedValue({ granted: true });
  launch.mockReturnValueOnce(selection.promise);
  await render(<Fixture mode="wall" />);
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  await fireEvent.changeText(screen.getByTestId("event-wall-caption", hidden), "Draft before crop");
  await fireEvent.press(screen.getByTestId(button, hidden));
  await waitFor(() => expect(launch).toHaveBeenCalled());
  expect(screen.queryByTestId("event-wall-composer-overlay", hidden)).toBeNull();
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "background" }));
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
  await act(() =>
    selection.resolve({
      canceled: false,
      assets: [{ uri: "file:///cropped.jpg", base64: "UklGRg==" }],
    }),
  );
  expect(screen.getByTestId("event-wall-caption", hidden)).toHaveDisplayValue("Draft before crop");
  expect(screen.getByLabelText("Selected photo", hidden)).toBeOnTheScreen();
  expect(requests.some(({ method }) => method === "POST")).toBe(false);
  await fireEvent.press(screen.getByTestId("event-wall-publish", hidden));
  expect(await screen.findByText("Draft before crop")).toBeOnTheScreen();
});

it("disables the post actions while projecting the reaction and enables them after confirmation", async () => {
  const first = deferred<void>();
  state.pendingReaction = first.promise;
  await render(<Fixture mode="wall" />);
  const button = () => screen.getByTestId("event-wall-reaction-love");
  await screen.findByText(post.caption);
  await fireEvent.press(button());
  await waitFor(() => expect(button()).toHaveAccessibleName("Love (1)"));
  expect(button()).toBeSelected();
  expect(button()).toBeDisabled();
  expect(screen.getByTestId("event-wall-open-comments")).toBeDisabled();
  expect(screen.getByTestId("event-wall-open-photo")).toBeDisabled();
  await fireEvent.press(button());
  expect(requests.filter(({ method }) => method === "PUT")).toHaveLength(1);
  expect(button()).toBeSelected();
  await act(() => first.resolve());
  await waitFor(() => expect(button()).toBeEnabled());
  await fireEvent.press(button());
  await waitFor(() =>
    expect(requests.filter(({ method }) => method === "PUT").map(({ body }) => body.emoji)).toEqual(
      ["love", null],
    ),
  );
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(button()).not.toBeSelected();
});

it("crops camera and library photos, uploads both, and loads the protected full image", async () => {
  picker.getCameraPermissionsAsync
    .mockResolvedValueOnce({ granted: false, canAskAgain: true })
    .mockResolvedValueOnce({ granted: true, canAskAgain: true });
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  picker.launchCameraAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///fixture.webp", base64: "UklGRg==" }],
  });
  picker.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///second.webp", base64: secondPhoto }],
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
    screen.getByTestId("event-wall-take-photo", { includeHiddenElements: true }),
  );
  await fireEvent.press(
    screen.getByTestId("event-wall-choose-photos", { includeHiddenElements: true }),
  );
  const crop = expect.objectContaining({ allowsEditing: true, allowsMultipleSelection: false });
  expect(picker.requestCameraPermissionsAsync).toHaveBeenCalledOnce();
  expect(picker.launchCameraAsync).toHaveBeenCalledWith(crop);
  expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith(crop);
  await waitFor(() =>
    expect(screen.getByTestId("event-wall-publish", { includeHiddenElements: true })).toBeEnabled(),
  );
  state.rejectSecondUpload = true;
  await fireEvent.press(screen.getByTestId("event-wall-publish", { includeHiddenElements: true }));
  expect(
    await screen.findByText("Could not publish event post", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  state.rejectSecondUpload = false;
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
    { base64: secondPhoto },
    { base64: secondPhoto },
    { caption: "New memory", photoIds: [photoId, secondPhotoId] },
    { caption: "New memory", photoIds: [photoId, secondPhotoId] },
  ]);
});

it("lets the manager retry deleting a post while photo uploads are unavailable", async () => {
  const deletion = deferred<void>();
  state.pendingDelete = deletion.promise;
  state.deleteStatus = 503;
  await render(<Fixture mode="wall" capabilities={{ ...access, photoUploadsAvailable: false }} />);
  expect(await screen.findByText("Photo uploads are unavailable")).toBeOnTheScreen();
  expect(await screen.findByText(post.caption)).toBeOnTheScreen();
  expect(screen.getByTestId("event-wall-new-post")).toBeEnabled();
  await fireEvent.press(screen.getByRole("button", { name: "Delete post" }));
  expect(
    await screen.findByText("Delete post?", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByTestId("confirmation-action-0", { includeHiddenElements: true }),
  );
  await waitFor(() =>
    expect(screen.queryByText(post.caption, { includeHiddenElements: true })).toBeNull(),
  );
  await act(() => deletion.resolve());
  expect(
    await screen.findByText("Could not delete post", { includeHiddenElements: true }),
  ).toBeOnTheScreen();
  expect(screen.getByText(post.caption, { includeHiddenElements: true })).toBeOnTheScreen();
  state.deleteStatus = 200;
  await fireEvent.press(
    screen.getByTestId("confirmation-action-0", { includeHiddenElements: true }),
  );
  expect(await screen.findByText("No posts yet")).toBeOnTheScreen();
  expect(screen.queryByText(post.caption)).toBeNull();
});

it("shows a text-only post immediately without photo storage and reconciles the saved row", async () => {
  const request = deferred<void>();
  state.pendingPublish = request.promise;
  const hidden = { includeHiddenElements: true };
  await render(<Fixture mode="wall" capabilities={{ ...access, photoUploadsAvailable: false }} />);
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  const caption = screen.getByTestId("event-wall-caption", hidden);
  expect(caption).toHaveAccessibleName("Caption");
  expect(screen.queryByText("Caption", hidden)).toBeNull();
  expect(screen.queryByTestId("event-wall-take-photo", hidden)).toBeNull();
  expect(screen.queryByTestId("event-wall-choose-photos", hidden)).toBeNull();
  expect(screen.getByTestId("event-wall-publish", hidden)).toBeDisabled();
  await fireEvent(caption, "focus", { nativeEvent: { target: 101 } });
  await fireEvent.changeText(caption, "  Text-only memory  ");
  await fireEvent.press(screen.getByTestId("event-wall-publish", hidden));
  expect(await screen.findByText("Text-only memory")).toBeOnTheScreen();
  expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
  const pending = screen.getAllByTestId("event-wall-open-comments")[0];
  expect(pending).toBeDisabled();
  await act(() => request.resolve());
  await waitFor(() => expect(screen.getAllByTestId("event-wall-open-comments")[0]).toBeEnabled());
  expect(screen.getAllByText("Text-only memory")).toHaveLength(1);
  expect(requests.filter(({ method }) => method === "POST")).toEqual([
    { url: `${path}/posts`, method: "POST", body: { caption: "Text-only memory", photoIds: [] } },
  ]);
});

it("keeps camera capture behind consent and removes the Settings action when permission is restored", async () => {
  picker.getCameraPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  picker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: null });
  await render(<Fixture mode="wall" />);
  const hidden = { includeHiddenElements: true };
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  await fireEvent.press(screen.getByTestId("event-wall-take-photo", hidden));
  expect(await screen.findByText("Camera permission is required", hidden)).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Open settings", ...hidden })).toBeEnabled();
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  picker.getCameraPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Open settings", ...hidden })).toBeNull();
    expect(screen.queryByText("Camera permission is required", hidden)).toBeNull();
  });
  await fireEvent.press(screen.getByTestId("event-wall-take-photo", hidden));
  expect(picker.launchCameraAsync).toHaveBeenCalledOnce();
  expect(screen.queryByLabelText("Selected photo", hidden)).toBeNull();
});

it("keeps the camera unavailable during Settings recovery and reports system failures", async () => {
  picker.getCameraPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  const openSettings = vi
    .spyOn(Linking, "openSettings")
    .mockRejectedValueOnce(new Error("Settings unavailable"));
  const hidden = { includeHiddenElements: true };
  try {
    await render(<Fixture mode="wall" />);
    await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
    await fireEvent.press(screen.getByTestId("event-wall-take-photo", hidden));
    const settings = () => screen.getByRole("button", { name: "Open settings", ...hidden });
    expect(settings()).toBeEnabled();

    picker.getCameraPermissionsAsync.mockClear();
    await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "background" }));
    expect(picker.getCameraPermissionsAsync).not.toHaveBeenCalled();
    await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
    expect(picker.getCameraPermissionsAsync).toHaveBeenCalledOnce();
    expect(settings()).toBeEnabled();
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();

    picker.getCameraPermissionsAsync.mockRejectedValueOnce(new Error("Permission unavailable"));
    await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
    expect(await screen.findByText("Could not read photo permissions", hidden)).toBeOnTheScreen();
    await fireEvent.press(settings());
    expect(openSettings).toHaveBeenCalledOnce();
    expect(await screen.findByText("Could not open settings", hidden)).toBeOnTheScreen();

    picker.getCameraPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
    await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
    expect(screen.queryByRole("button", { name: "Open settings", ...hidden })).toBeNull();
    expect(screen.getByText("Could not open settings", hidden)).toBeOnTheScreen();
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  } finally {
    openSettings.mockRestore();
  }
});

it("ignores an Android settings failure after the user has left the composer", async () => {
  picker.getCameraPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  const result = deferred<void>();
  const openSettings = vi.spyOn(Linking, "openSettings").mockReturnValue(result.promise);
  const hidden = { includeHiddenElements: true };
  try {
    await render(<Fixture mode="wall" />);
    await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
    await fireEvent.press(screen.getByTestId("event-wall-take-photo", hidden));
    await fireEvent.press(screen.getByRole("button", { name: "Open settings", ...hidden }));
    expect(openSettings).toHaveBeenCalledOnce();
    await fireEvent.press(screen.getByTestId("event-wall-cancel-post", hidden));
    await act(() => result.reject(new Error("Settings failed after dismissal")));
    expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
    expect(screen.queryByText("Could not open settings", hidden)).toBeNull();
    expect(screen.getByTestId("event-wall-new-post")).toBeEnabled();
  } finally {
    openSettings.mockRestore();
  }
});

it.each(["camera", "settings"] as const)(
  "ignores a pending %s permission result after losing access to publish",
  async (source) => {
    const permission = deferred<{ granted: boolean; canAskAgain: boolean }>();
    picker.getCameraPermissionsAsync.mockReturnValueOnce(
      source === "camera"
        ? permission.promise
        : Promise.resolve({ granted: false, canAskAgain: false }),
    );
    const hidden = { includeHiddenElements: true };
    const view = await render(<Fixture mode="wall" />);
    await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
    await fireEvent.press(screen.getByTestId("event-wall-take-photo", hidden));
    expect(picker.getCameraPermissionsAsync).toHaveBeenCalledOnce();
    if (source === "settings") {
      expect(screen.getByRole("button", { name: "Open settings", ...hidden })).toBeEnabled();
      picker.getCameraPermissionsAsync.mockReturnValueOnce(permission.promise);
      await act(() => DeviceEventEmitter.emit("appStateDidChange", { app_state: "active" }));
      expect(picker.getCameraPermissionsAsync).toHaveBeenCalledTimes(2);
    }
    await view.rerender(<Fixture mode="wall" capabilities={{ ...access, canPost: false }} />);
    await act(() => {
      if (source === "camera") permission.resolve({ granted: true, canAskAgain: true });
      else permission.reject(new Error("Permission read completed after closing"));
    });
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
    expect(screen.queryByText("Could not read photo permissions", hidden)).toBeNull();
  },
);

it("ignores canceled picking, rejects unavailable and oversized assets, then removes a photo", async () => {
  picker.launchImageLibraryAsync
    .mockResolvedValueOnce({ canceled: true, assets: null })
    .mockRejectedValueOnce(new Error("System photo access unavailable"))
    .mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///unavailable.webp" }] })
    .mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///large.webp", base64: "A".repeat(2_700_000) }],
    })
    .mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///selected.webp", base64: "UklGRg==" }],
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
  await choosePhotos();
  expect(await screen.findByText("Choose a supported photo up to 2 MB", hidden)).toBeOnTheScreen();
  await choosePhotos();
  await choosePhotos();
  expect(screen.getAllByLabelText("Selected photo", hidden)).toHaveLength(1);
  expect(publish()).toBeEnabled();
  const remove = screen.getByRole("button", { name: "Remove photo", ...hidden });
  expect(remove).toHaveStyle({ top: 4, right: 4, width: 24, height: 24 });
  await fireEvent.press(remove);
  expect(screen.queryByLabelText("Selected photo", hidden)).toBeNull();
  expect(publish()).toBeDisabled();
  expect(requests.some(({ method }) => method === "POST")).toBe(false);
  await fireEvent.press(screen.getByRole("button", { name: "Cancel", ...hidden }));
  expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
  await fireEvent.press(screen.getByTestId("event-wall-new-post"));
  await fireEvent.press(screen.getByTestId("event-wall-composer-overlay", hidden));
  expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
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

it("retries an image decode error and discards a late result when access is disabled", async () => {
  state.photoDecode = "error";
  const view = await render(<Fixture mode="photo" />);
  const retry = await screen.findByRole("button", { name: "Retry loading photo" });
  state.photoDecode = "pending";
  await fireEvent.press(retry);
  await waitFor(() => expect(state.finishPhotoDecode).toBeDefined());
  await view.rerender(<Fixture mode="photo" enabled={false} />);
  expect(state.abortedPhotoDecodes).toBe(1);
  await act(() => state.finishPhotoDecode?.());
  await act(() => state.finishPhotoDecode?.(true));
  expect(screen.queryByLabelText("Event photo")).toBeNull();
  expect(requests.filter(({ url }) => url.endsWith(photoId))).toHaveLength(2);
  state.photoDecode = "invalid";
  await view.rerender(<Fixture mode="photo" />);
  const retryInvalid = await screen.findByRole("button", { name: "Retry loading photo" });
  state.photoDecode = "success";
  await fireEvent.press(retryInvalid);
  expect(await screen.findByLabelText("Event photo")).toBeOnTheScreen();
  await view.rerender(<Fixture mode="photo" enabled={false} />);
  expect(screen.queryByLabelText("Event photo")).toBeNull();
});

it("allows one crop per gallery selection and stops adding photos at the post limit", async () => {
  const asset = (index: number) => ({ uri: `file:///gallery-${index}.webp`, base64: "UklGRg==" });
  for (let index = 0; index < 8; index++) {
    picker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [asset(index), asset(8)],
    });
  }
  await render(<Fixture mode="wall" />);
  const hidden = { includeHiddenElements: true };
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  const choose = () => screen.getByTestId("event-wall-choose-photos", hidden);
  for (let index = 0; index < 8; index++) {
    await fireEvent.press(choose());
    expect(screen.getAllByLabelText("Selected photo", hidden)).toHaveLength(index + 1);
  }
  expect(picker.launchImageLibraryAsync).toHaveBeenLastCalledWith(
    expect.objectContaining({ allowsEditing: true, allowsMultipleSelection: false }),
  );
  expect(screen.getAllByLabelText("Selected photo", hidden)).toHaveLength(8);
  expect(choose()).toBeDisabled();
});

it.each([
  "picker",
  "picker-error",
  "upload-one",
  "upload-two",
  "upload-denied",
  "publish",
] as const)("stops composing when permission changes during %s", async (operation) => {
  const assets = [{ uri: "file:///first.webp", base64: "UklGRg==" }];
  const picked = { canceled: false, assets };
  const selection = deferred<typeof picked>();
  const upload = deferred<void>();
  picker.launchImageLibraryAsync.mockReturnValueOnce(selection.promise);
  if (operation === "upload-two")
    picker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///second.webp", base64: secondPhoto }],
    });
  if (operation === "publish") state.pendingPublish = upload.promise;
  else state.pendingUpload = upload.promise;
  const view = await render(<Fixture mode="wall" />);
  const hidden = { includeHiddenElements: true };
  await fireEvent.press(await screen.findByTestId("event-wall-new-post"));
  await fireEvent.press(screen.getByTestId("event-wall-choose-photos", hidden));
  const stillPicking = operation === "picker" || operation === "picker-error";
  if (!stillPicking) {
    await act(() => selection.resolve(picked));
    if (operation === "upload-two")
      await fireEvent.press(screen.getByTestId("event-wall-choose-photos", hidden));
    const publish = await screen.findByTestId("event-wall-publish", hidden);
    expect(publish).toBeEnabled();
    await fireEvent.press(publish);
    await waitFor(() =>
      expect(requests.filter(({ method }) => method === "POST")).toHaveLength(
        operation === "publish" ? 2 : 1,
      ),
    );
    expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
    expect(await screen.findAllByLabelText("Selected photo", hidden)).toHaveLength(
      operation === "upload-two" ? 2 : 1,
    );
  }
  await view.rerender(<Fixture mode="wall" capabilities={{ ...access, canPost: false }} />);
  expect(screen.queryByTestId("event-wall-new-post")).toBeNull();
  expect(screen.queryByTestId("event-wall-caption", hidden)).toBeNull();
  expect(screen.queryByLabelText("Selected photo", hidden)).toBeNull();
  await act(() => {
    if (operation === "picker-error") selection.reject(new Error("Picker no longer available"));
    else selection.resolve(picked);
    if (operation === "upload-denied") upload.reject(new Error("Upload was interrupted"));
    else upload.resolve();
  });
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(requests.filter(({ method }) => method === "POST").map(({ url }) => url)).toEqual(
    stillPicking
      ? []
      : operation === "publish"
        ? [`${path}/photos`, `${path}/posts`]
        : [`${path}/photos`],
  );
});

it.each(["resolve", "reject"] as const)(
  "does not decode or display a private response body that completes after disabling access (%s)",
  async (finish) => {
    const body = deferred<Blob>();
    state.pendingPhotoBody = body.promise;
    const view = await render(<Fixture mode="photo" />);
    await waitFor(() => expect(state.readingPhotoBody).toBe(true));
    await view.rerender(<Fixture mode="photo" enabled={false} />);
    await act(() => {
      if (finish === "resolve")
        body.resolve(new Blob(["Fixture pixels"], { type: "image/webp", lastModified: 0 }));
      else body.reject(new Error("Fetch body was aborted"));
    });
    expect(screen.queryByLabelText("Event photo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry loading photo" })).toBeNull();
  },
);
