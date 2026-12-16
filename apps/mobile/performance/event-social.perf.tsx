import { URL } from "node:url";
import type {
  EventChatMessage,
  EventSocialAccess,
  EventSocialUser,
  EventWallComment,
  EventWallPost,
} from "@board-game-organizer/schemas";
import { eventSocialAccessQueryKey } from "@board-game-organizer/shared";
import { measureRenders } from "@callstack/reassure-measure";
import {
  defaultScheduler,
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { NavigationContext } from "expo-router/react-navigation";
import type { ContextType, ReactNode } from "react";
import { AppState } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EventChatScreen from "@/app/event/chat";
import { EventWall } from "@/components/events/EventWall";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import { measureNativeList, measureNativeListCells } from "@/test/nativeListGeometry";
import { assertRenderMeasurement } from "./assertRenderMeasurement";

const boundary = vi.hoisted(() => ({ pickPhoto: vi.fn() }));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: boundary.pickPhoto }));
vi.mock("expo-router", () => ({
  useNavigation: () => ({ getState: () => ({ type: "stack" }) }),
  useLocalSearchParams: () => ({ eventId }),
}));
vi.mock("@/lib/useCommunityApi", () => ({ useCommunityApi: () => options }));

const eventId = "fe3e1a56-652f-4fa2-84d9-6534c7f7dc01";
const root = `/api/events/${eventId}/social`;
const options = {
  apiUrl: "https://event-social-performance.test",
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
const navigation = {
  isFocused: () => true,
  addListener: () => () => undefined,
} as unknown as NonNullable<ContextType<typeof NavigationContext>>;
const author: EventSocialUser = {
  id: "host",
  username: "host",
  avatarUrl: null,
  role: "moderator",
};
const me: EventSocialUser = { ...author, id: options.userId, username: "owner", role: "admin" };
const before = "2030-07-14T15:15:00.000Z";
const publishedAt = "2030-07-14T16:00:00.000Z";
const sentAt = "2030-07-14T16:01:00.000Z";
const first: EventChatMessage = {
  id: "000000000000000000000001",
  author,
  text: "Meet at the main entrance",
  createdAt: before,
};
const latest: EventChatMessage = {
  ...first,
  id: "000000000000000000000002",
  text: "Planning starts soon",
  createdAt: publishedAt,
};
const photo = { id: "000000000000000000000021", width: 800, height: 600 };
const newPhoto = { ...photo, id: "000000000000000000000022" };
const post: EventWallPost = {
  id: "000000000000000000000011",
  caption: "Thanks for playing",
  author,
  createdAt: publishedAt,
  photos: [photo],
  commentCount: 0,
  reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
  viewerReaction: null,
};
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ6cAAAAASUVORK5CYII=";
const hidden = { includeHiddenElements: true };
const accessKey = eventSocialAccessQueryKey(options, eventId);
const page = <T,>(items: T[]) => Response.json({ items, nextCursor: null });
type Write = { path: string; method: string; body: Record<string, unknown> };
let client: QueryClient;
let writes: Write[];
let reads: URL[];
let readThrough: string | null;
let messages: EventChatMessage[];
let posts: EventWallPost[];
let comments: EventWallComment[];
let previousAppState: typeof AppState.currentState;

function resetFixture() {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(accessKey, access);
  writes = [];
  reads = [];
  readThrough = null;
  messages = [first, latest];
  posts = [post];
  comments = [];
  boundary.pickPhoto.mockClear();
}

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <NativeTestProviders>
        <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>
      </NativeTestProviders>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  previousAppState = AppState.currentState;
  AppState.currentState = "active";
  notifyManager.setScheduler(queueMicrotask);
  boundary.pickPhoto.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///event-gallery.png", base64: png }],
  });
  // Node's native renderer cannot decode a Blob with the platform FileReader.
  vi.stubGlobal(
    "FileReader",
    class {
      static LOADING = 1;
      readyState = 0;
      onload?: () => void;
      result: string | null = null;
      readAsDataURL() {
        this.readyState = 2;
        this.result = `data:image/png;base64,${png}`;
        this.onload?.();
      }
      abort() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const request = new URL(input);
      if (request.origin !== options.apiUrl)
        throw new Error(`Unexpected fixture origin ${request.origin}`);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture-token");
      const path = request.pathname;
      const method = init?.method ?? "GET";
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (method === "GET") reads.push(request);
      else writes.push({ path, method, body });

      if (path === root && method === "GET")
        return Response.json({ ...access, unreadChat: readThrough !== messages.at(-1)?.id });
      if (path === `${root}/chat` && method === "GET")
        return page(request.searchParams.has("after") ? [] : messages);
      if (path === `${root}/chat` && method === "POST") {
        const row: EventChatMessage = {
          id: "000000000000000000000003",
          author: me,
          text: String(body.text),
          createdAt: sentAt,
        };
        messages = [...messages, row];
        return Response.json(row);
      }
      if (path === `${root}/chat/read` && method === "PATCH") {
        readThrough = String(body.throughId);
        return Response.json({ unreadChat: false });
      }
      if (path === `${root}/posts` && method === "GET") return page(posts);
      if (path === `${root}/posts` && method === "POST") {
        const row: EventWallPost = {
          ...post,
          id: "000000000000000000000012",
          author: me,
          caption: String(body.caption),
          photos: [newPhoto],
          createdAt: sentAt,
        };
        posts = [row, ...posts];
        return Response.json(row);
      }
      if (path === `${root}/posts/${post.id}/reaction` && method === "PUT") {
        const row = {
          ...posts[0],
          viewerReaction: "love" as const,
          reactions: { ...post.reactions, love: 1 },
        };
        posts = [row];
        return Response.json(row);
      }
      if (path === `${root}/posts/${post.id}/comments` && method === "GET") return page(comments);
      if (path === `${root}/posts/${post.id}/comments` && method === "POST") {
        const row: EventWallComment = {
          id: "000000000000000000000031",
          author: me,
          text: String(body.text),
          createdAt: sentAt,
        };
        comments = [row];
        posts = [{ ...posts[0], commentCount: 1 }];
        return Response.json(row);
      }
      if (path === `${root}/photos` && method === "POST") return Response.json(newPhoto);
      if ([photo.id, newPhoto.id].some((id) => path === `${root}/photos/${id}`) && method === "GET")
        return new Response(new Uint8Array(Buffer.from(png, "base64")), {
          headers: { "content-type": "image/png" },
        });
      throw new Error(`Unexpected event social fixture request ${method} ${path}`);
    }),
  );
});

afterEach(async () => {
  await cleanup();
  client?.clear();
  AppState.currentState = previousAppState;
  notifyManager.setScheduler(defaultScheduler);
  vi.unstubAllGlobals();
});

it("Event chat: open the native route, read the visible message and send a reply", async () => {
  const result = await measureRenders(<EventChatScreen />, {
    wrapper: Providers,
    beforeEach: resetFixture,
    afterEach: () => client.clear(),
    scenario: async () => {
      expect(await screen.findByText(latest.text)).toBeVisible();
      expect(screen.getAllByText("@host")).toHaveLength(2);
      expect(writes).toEqual([]);
      const list = screen.getByTestId("event-chat-messages");
      await measureNativeList(list, { contentHeight: 212, viewportHeight: 70 });
      await measureNativeListCells(list, { cellHeight: 90 });
      await fireEvent.scroll(list, {
        timeStamp: performance.now(),
        nativeEvent: {
          contentOffset: { x: 0, y: 0 },
          contentSize: { width: 390, height: 212 },
          layoutMeasurement: { width: 390, height: 70 },
          zoomScale: 1,
        },
      });
      await waitFor(() =>
        expect(client.getQueryData(accessKey)).toMatchObject({ unreadChat: false }),
      );
      const draft = screen.getByLabelText("Write a message");
      await fireEvent.changeText(draft, "  Ready to play  ");
      await fireEvent.press(screen.getByRole("button", { name: "Send message" }));
      expect(await screen.findByText("Ready to play")).toBeVisible();
      expect(draft).toHaveDisplayValue("");
      expect(writes.filter(({ method }) => method === "POST")).toEqual([
        {
          method: "POST",
          path: `${root}/chat`,
          body: { text: "Ready to play", clientId: expect.any(String) },
        },
      ]);
      expect(writes[0]).toEqual({
        method: "PATCH",
        path: `${root}/chat/read`,
        body: { throughId: latest.id },
      });
    },
  });
  assertRenderMeasurement(result);
});

it("Event wall: open private photos and comments, react and publish a post", async () => {
  const result = await measureRenders(
    <EventWall options={options} eventId={eventId} access={access} active header={null} />,
    {
      wrapper: Providers,
      beforeEach: resetFixture,
      afterEach: () => client.clear(),
      scenario: async () => {
        expect(await screen.findByText(post.caption)).toBeVisible();
        await fireEvent.press(await screen.findByRole("button", { name: "Open event photo" }));
        await waitFor(() =>
          expect(
            screen
              .queryAllByLabelText("Event photo", hidden)
              .some((element) => element.props.accessibilityLabel === "Event photo"),
          ).toBe(true),
        );
        expect(
          reads
            .filter(({ pathname }) => pathname === `${root}/photos/${photo.id}`)
            .map(({ searchParams }) => searchParams.get("size")),
        ).toEqual(["thumbnail", "full"]);
        await fireEvent.press(screen.getByRole("button", { name: "Close", ...hidden }));
        await fireEvent.press(screen.getByRole("button", { name: "Love (0)" }));
        expect(await screen.findByRole("button", { name: "Love (1)" })).toBeSelected();
        await fireEvent.press(screen.getByRole("button", { name: "Comments (0)" }));
        // The real Gorhom sheet renders here. Its native worklet controls physical visibility.
        expect(await screen.findByText("No comments yet", hidden)).toBeOnTheScreen();
        await fireEvent.changeText(screen.getByLabelText("Write a comment", hidden), "Great game");
        await fireEvent.press(screen.getByRole("button", { name: "Send comment", ...hidden }));
        expect(await screen.findByText("Great game", hidden)).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: "Close", ...hidden }));
        await fireEvent.press(screen.getByRole("button", { name: "New post" }));
        await fireEvent.changeText(
          screen.getByTestId("event-wall-caption", hidden),
          "A table full of stories",
        );
        await fireEvent.press(screen.getByRole("button", { name: "Photo library", ...hidden }));
        expect(await screen.findByLabelText("Selected photo", hidden)).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: "Publish post", ...hidden }));
        expect(await screen.findByText("A table full of stories")).toBeVisible();
        await waitFor(() => expect(screen.getByRole("button", { name: "New post" })).toBeEnabled());
        await fireEvent.press(screen.getAllByRole("button", { name: "Delete post" })[0]);
        const dialog = within(screen.getByTestId("confirmation-dialog", hidden));
        expect(dialog.getByText("Delete post?", hidden)).toBeOnTheScreen();
        await fireEvent.press(dialog.getByRole("button", { name: "Cancel", ...hidden }));
        expect(screen.getByText("A table full of stories")).toBeVisible();
        expect(writes).toEqual([
          { path: `${root}/posts/${post.id}/reaction`, method: "PUT", body: { emoji: "love" } },
          {
            path: `${root}/posts/${post.id}/comments`,
            method: "POST",
            body: { text: "Great game" },
          },
          { path: `${root}/photos`, method: "POST", body: { base64: png } },
          {
            path: `${root}/posts`,
            method: "POST",
            body: { caption: "A table full of stories", photoIds: [newPhoto.id] },
          },
        ]);
      },
    },
  );
  assertRenderMeasurement(result);
});
