// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { clearSessionQueryCache } from "@board-game-organizer/shared";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { App } from "@modelcontextprotocol/ext-apps";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stubWidgetToastBrowser } from "./__tests__/widgetToastBrowser";
import { McpEventChat } from "./McpEventChat";
import { McpEventWall } from "./McpEventWall";
import { applySocialReceipt, eventSocialKey } from "./useMcpEventSocial";
import { WidgetToastProvider } from "./WidgetToasts";

const i18n = setupI18n({ locale: "en", messages: { en: {} } });
const eventId = "event";
const user = { id: "owner", username: "owner", role: "admin" };
const access = {
  canChat: true,
  canReadWall: true,
  canPost: true,
  unreadChat: false,
  photoUploadsAvailable: true,
};
const post = {
  id: "post",
  author: user,
  caption: "Good evening",
  createdAt: "2030-01-01T10:00:00Z",
  photos: [{ id: "photo", width: 96, height: 96 }],
  comments: 0,
  commentCount: 0,
  reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
  viewerReaction: null,
};
const comment = { id: "comment", author: user, text: "Nice", createdAt: post.createdAt };
const clients: QueryClient[] = [];
beforeEach(stubWidgetToastBrowser);
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type ToolCall = {
  name: string;
  arguments?: { query?: { before?: string; cursor?: string }; body?: { clientId?: string } };
};
function fixture(
  kind: "chat" | "wall",
  data: Record<string, unknown> | ((call: ToolCall) => unknown),
  errors: string[] = [],
  photoBytes: unknown = "YWJjZA==",
) {
  const mock = vi.fn(async (call: ToolCall) =>
    errors.includes(call.name)
      ? { isError: true, structuredContent: { status: 403 } }
      : {
          structuredContent: {
            operation: call.name,
            data: await (typeof data === "function" ? data(call) : data[call.name]),
          },
          _meta: { widgetView: { base64: photoBytes } },
        },
  );
  const app = { callServerTool: mock } as unknown as App;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const props = { app, eventId, viewerUserId: "owner" };
  const view = render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <WidgetToastProvider>
          {kind === "chat" ? <McpEventChat {...props} /> : <McpEventWall {...props} />}
        </WidgetToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return Object.assign(mock, { app, client, unmount: view.unmount });
}

it("projects an attenuated chat message until its authorized receipt is cached", async () => {
  const write = Promise.withResolvers<void>();
  const mock = fixture("chat", async ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return access;
    if (name === "list_event_chat_messages")
      return {
        items: [{ id: "message", author: user, text: "Welcome", createdAt: post.createdAt }],
        nextCursor: null,
      };
    await write.promise;
    return {
      id: "reply",
      author: user,
      text: "Hello",
      createdAt: post.createdAt,
      clientId: args?.body?.clientId,
    };
  });
  expect(await screen.findByText("Welcome")).toBeVisible();
  expect(screen.getByText("@owner")).toBeVisible();
  expect(screen.queryByText("Admin")).toBeNull();
  const input = screen.getByRole("textbox", { name: "Write a message" });
  const button = screen.getByRole("button", { name: "Send" });
  fireEvent.change(input, { target: { value: "Hello" } });
  const form = button.closest("form") as HTMLFormElement;
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect((await screen.findByText("Hello", { selector: "li p" })).closest("li")).toHaveClass(
    "opacity-55",
  );
  expect(button).toBeDisabled();
  expect(await screen.findAllByText("Change applied")).toHaveLength(1);
  expect(mock.mock.calls.filter(([call]) => call.name === "send_event_chat_message")).toHaveLength(
    1,
  );
  expect(mock).toHaveBeenCalledWith(
    {
      name: "send_event_chat_message",
      arguments: { params: { eventId }, body: { text: "Hello", clientId: expect.any(String) } },
    },
    { signal: undefined },
  );
  write.resolve();
  await waitFor(() =>
    expect(screen.getByText("Hello", { selector: "li p" }).closest("li")).not.toHaveClass(
      "opacity-55",
    ),
  );
  expect(input).toHaveValue("");
  expect(screen.getAllByText("Change applied")).toHaveLength(1);
  expect(mock.mock.calls.filter(([call]) => call.name === "list_event_chat_messages")).toHaveLength(
    1,
  );
});

it("reuses the chat request ID after a lost response and keeps the failed draft", async () => {
  let attempts = 0;
  const mock = fixture("chat", ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return access;
    if (name === "list_event_chat_messages") return { items: [], nextCursor: null };
    attempts++;
    if (attempts === 1) throw Error("Host disconnected");
    return {
      id: "reply",
      author: user,
      text: "Hello",
      createdAt: post.createdAt,
      clientId: args?.body?.clientId,
    };
  });
  const input = await screen.findByRole("textbox", { name: "Write a message" });
  const button = screen.getByRole("button", { name: "Send" });
  const form = button.closest("form") as HTMLFormElement;
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.submit(form);
  expect(await screen.findByText("Could not send. Try again.")).toBeVisible();
  expect(await screen.findByText(/Could not verify whether this action was saved/)).toBeVisible();
  expect(screen.queryByText("Previous state restored.")).toBeNull();
  expect(input).toHaveValue("Hello");
  expect(screen.queryByText("Hello", { selector: "li p" })).toBeNull();

  fireEvent.submit(form);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(screen.getByText("Hello")).toBeVisible();
  const calls = mock.mock.calls
    .map(([call]) => call)
    .filter(({ name }) => name === "send_event_chat_message");
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(calls[1]);
});

it("rejects a chat receipt that belongs to a different message", async () => {
  fixture("chat", ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return access;
    if (name === "list_event_chat_messages") return { items: [], nextCursor: null };
    return {
      id: "reply",
      author: user,
      text: "Other contents",
      createdAt: post.createdAt,
      clientId: args?.body?.clientId,
    };
  });
  const input = await screen.findByRole("textbox", { name: "Write a message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  expect(await screen.findByText("Could not send. Try again.")).toBeVisible();
  expect(input).toHaveValue("Hello");
  expect(screen.queryByText("Other contents")).toBeNull();
});

it("keeps a single message when a refresh sees the receipt before the write responds", async () => {
  const write = Promise.withResolvers<void>();
  let refreshed = false;
  let receipt: unknown;
  fixture("chat", async ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return access;
    if (name === "list_event_chat_messages")
      return { items: refreshed ? [receipt] : [], nextCursor: null };
    receipt = {
      id: "reply",
      author: user,
      text: "Hello",
      createdAt: post.createdAt,
      clientId: args?.body?.clientId,
    };
    await write.promise;
    return receipt;
  });
  const input = await screen.findByRole("textbox", { name: "Write a message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  expect((await screen.findByText("Hello", { selector: "li p" })).closest("li")).toHaveClass(
    "opacity-55",
  );
  refreshed = true;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => {
    expect(screen.getByText("Hello", { selector: "li p" }).closest("li")).not.toHaveClass(
      "opacity-55",
    );
  });
  write.resolve();
  await waitFor(() => expect(input).toHaveValue(""));
  expect(screen.getAllByText("Hello", { selector: "li p" })).toHaveLength(1);
});

it("applies a social receipt after canceling a stale fetch without reviving purged cache entries", async () => {
  const client = new QueryClient();
  clients.push(client);
  const queryKey = ["mcp-event-social", "owner", "event", "test"];
  const old = { pages: [{ items: ["old"], nextCursor: null }], pageParams: [""] };
  const saved = { pages: [{ items: ["confirmed"], nextCursor: null }], pageParams: [""] };
  client.setQueryData(queryKey, old);
  const delayed = Promise.withResolvers<typeof old>();
  const fetch = client.fetchQuery({ queryKey, queryFn: () => delayed.promise });
  const completed = fetch.catch(() => undefined);
  await applySocialReceipt(client, queryKey, () => saved);
  delayed.resolve(old);
  await completed;
  expect(client.getQueryData(queryKey)).toEqual(saved);
  expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);

  const racing = applySocialReceipt(client, queryKey, () => saved);
  client.removeQueries({ queryKey });
  await racing;
  await applySocialReceipt(client, queryKey, () => saved);
  expect(client.getQueryData(queryKey)).toBeUndefined();
});

it("adds a confirmed message without changing a loaded older page or the next draft", async () => {
  const write = Promise.withResolvers<void>();
  const older = { id: "older", author: user, text: "Earlier", createdAt: "2029-01-01T10:00:00Z" };
  fixture("chat", async ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return access;
    if (name === "list_event_chat_messages")
      return args?.query?.before
        ? { items: [older], nextCursor: null }
        : { items: [], nextCursor: "earlier" };
    await write.promise;
    return {
      id: "reply",
      author: user,
      text: "Hello",
      createdAt: post.createdAt,
      clientId: args?.body?.clientId,
    };
  });
  fireEvent.click(await screen.findByRole("button", { name: "Earlier messages" }));
  expect(await screen.findByText("Earlier")).toBeVisible();
  const input = screen.getByRole("textbox", { name: "Write a message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  expect((await screen.findByText("Hello", { selector: "li p" })).closest("li")).toHaveClass(
    "opacity-55",
  );
  fireEvent.change(input, { target: { value: "The next draft" } });
  write.resolve();
  await waitFor(() => {
    expect(screen.getByText("Hello", { selector: "li p" }).closest("li")).not.toHaveClass(
      "opacity-55",
    );
  });
  expect(screen.getByText("Earlier")).toBeVisible();
  expect(input).toHaveValue("The next draft");
});

it("fails closed when the caller can see the event but is not eligible for chat", async () => {
  const mock = fixture("chat", { get_event_social_access: { ...access, canChat: false } });
  expect(await screen.findByText("Event chat is unavailable.")).toBeVisible();
  expect(mock.mock.calls.map(([call]) => call.name)).toEqual(["get_event_social_access"]);
});

it("renders an app-only wall photo and sends reactions and comments", async () => {
  const mock = fixture("wall", {
    get_event_social_access: { ...access, canPost: false },
    list_event_wall_posts: { items: [post], nextCursor: null },
    list_event_wall_comments: { items: [], nextCursor: null },
    set_event_wall_reaction: post,
    add_event_wall_comment: comment,
  });
  expect(await screen.findByRole("img", { name: "From the event wall" })).toHaveAttribute(
    "src",
    "data:image/webp;base64,YWJjZA==",
  );
  expect(screen.queryByRole("button", { name: "Publish post" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Love" }));
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "set_event_wall_reaction",
        arguments: { params: { eventId, postId: "post" }, body: { emoji: "love" } },
      },
      { signal: undefined },
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Comments 0" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Write a comment" }), {
    target: { value: "Nice" },
  });
  fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form") as HTMLFormElement);
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "add_event_wall_comment",
        arguments: { params: { eventId, postId: "post" }, body: { text: "Nice" } },
      },
      { signal: undefined },
    ),
  );
});

it("uploads selected bytes through an app-only tool and publishes with the verified receipt", async () => {
  const upload = Promise.withResolvers<{ id: string; width: number; height: number }>();
  const mock = fixture("wall", {
    get_event_social_access: access,
    list_event_wall_posts: { items: [], nextCursor: null },
    upload_event_wall_photo: upload.promise,
    publish_event_wall_post: post,
  });
  expect(await screen.findByText("No posts yet")).toBeVisible();
  const file = new File(["photo"], "sample.webp", { type: "image/webp" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new Uint8Array([1, 2, 3]).buffer,
  });
  fireEvent.change(screen.getByLabelText("Photos"), { target: { files: [file] } });
  fireEvent.change(screen.getByRole("textbox", { name: "Caption" }), {
    target: { value: "Our table" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Publish post" }).closest("form") as HTMLFormElement,
  );
  const preview = await screen.findByText("Our table", { selector: "p" });
  expect(preview.closest('[aria-busy="true"]')).toHaveClass("opacity-55");
  expect(screen.queryByText("Publishing…")).toBeNull();
  expect(await screen.findByRole("img", { name: "From the event wall" })).toHaveAttribute(
    "src",
    "data:image/webp;base64,cGhvdG8=",
  );
  expect(screen.queryByText("No posts yet")).toBeNull();
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("read_event_wall_photo");
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("publish_event_wall_post");
  upload.resolve({ id: "asset", width: 30, height: 30 });
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "publish_event_wall_post",
        arguments: { params: { eventId }, body: { caption: "Our table", photoIds: ["asset"] } },
      },
      { signal: undefined },
    ),
  );
  expect(await screen.findByText(post.caption)).toBeVisible();
  expect(screen.queryByText("Our table", { selector: "p" })).toBeNull();
});

it("shows a dimmed photo-only post until publishing returns the confirmed post", async () => {
  const upload = Promise.withResolvers<{ id: string; width: number; height: number }>();
  const mock = fixture("wall", {
    get_event_social_access: access,
    list_event_wall_posts: { items: [], nextCursor: null },
    upload_event_wall_photo: upload.promise,
    publish_event_wall_post: { ...post, caption: "" },
  });
  expect(await screen.findByText("No posts yet")).toBeVisible();
  const file = new File(["photo"], "sample.webp", { type: "image/webp" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new Uint8Array([1, 2, 3]).buffer,
  });
  fireEvent.change(screen.getByLabelText("Photos"), { target: { files: [file] } });
  const button = screen.getByRole("button", { name: "Publish post" });
  fireEvent.submit(button.closest("form") as HTMLFormElement);
  expect(
    (await screen.findByRole("img", { name: "From the event wall" })).closest('[aria-busy="true"]'),
  ).toHaveClass("opacity-55");
  expect(button).toBeDisabled();
  upload.resolve({ id: "asset", width: 30, height: 30 });
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "publish_event_wall_post",
        arguments: { params: { eventId }, body: { caption: "", photoIds: ["asset"] } },
      },
      { signal: undefined },
    ),
  );
});

it.each([
  { type: "image/webp", startsPreview: true },
  { type: "application/octet-stream", startsPreview: false },
])(
  "only reads supported local photos and releases an unfinished preview on unmount: $type",
  async ({ type, startsPreview }) => {
    const upload = Promise.withResolvers<{ id: string; width: number; height: number }>();
    const read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (
      this: FileReader,
    ) {
      Object.defineProperty(this, "readyState", { value: FileReader.LOADING });
    });
    const abort = vi.spyOn(FileReader.prototype, "abort").mockImplementation(() => {});
    const mock = fixture("wall", {
      get_event_social_access: access,
      list_event_wall_posts: { items: [], nextCursor: null },
      upload_event_wall_photo: upload.promise,
      publish_event_wall_post: post,
    });
    await screen.findByText("No posts yet");
    const file = new File(["photo"], "fixture", { type });
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    fireEvent.change(screen.getByLabelText("Photos"), { target: { files: [file] } });
    const button = screen.getByRole("button", { name: "Publish post" });
    fireEvent.submit(button.closest("form") as HTMLFormElement);
    await waitFor(() => expect(button).toBeDisabled());
    expect(read).toHaveBeenCalledTimes(startsPreview ? 1 : 0);
    expect(screen.queryByRole("img", { name: "From the event wall" })).toBeNull();
    const mutation = mock.client.getMutationCache().getAll().at(-1);
    mock.unmount();
    expect(abort).toHaveBeenCalledTimes(startsPreview ? 1 : 0);
    upload.resolve({ id: "asset", width: 30, height: 30 });
    await waitFor(() => expect(mutation?.state.status).toBe("success"));
  },
);

it("updates the selected reaction and counts immediately, then rolls back only the rejected change", async () => {
  const saved = {
    ...post,
    photos: [],
    viewerReaction: "like",
    reactions: { ...post.reactions, like: 2 },
  };
  let write = Promise.withResolvers<unknown>();
  const calls = fixture("wall", ({ name }) => {
    if (name === "get_event_social_access") return { ...access, canPost: false };
    if (name === "list_event_wall_posts") return { items: [saved], nextCursor: null };
    if (name === "set_event_wall_reaction") return write.promise;
  });
  const like = await screen.findByRole("button", { name: "Like" });
  const love = screen.getByRole("button", { name: "Love" });
  act(() => {
    fireEvent.click(love);
    fireEvent.click(screen.getByRole("button", { name: "Trophy" }));
  });
  await waitFor(() => expect(love).toHaveAttribute("aria-pressed", "true"));
  expect(calls.mock.calls.filter(([call]) => call.name === "set_event_wall_reaction")).toHaveLength(
    1,
  );
  expect(like).toHaveTextContent("1");
  expect(love).toHaveTextContent("1");
  write.reject(new Error("Rejected by host"));
  expect(await screen.findByText("Could not save your reaction.")).toBeVisible();
  expect(like).toHaveAttribute("aria-pressed", "true");
  expect(like).toHaveTextContent("2");
  expect(love).not.toHaveTextContent("1");

  write = Promise.withResolvers();
  fireEvent.click(love);
  await waitFor(() => expect(love).toHaveAttribute("aria-pressed", "true"));
  write.resolve({
    ...post,
    viewerReaction: "love",
    reactions: { ...post.reactions, like: 1, love: 3 },
  });
  await waitFor(() => expect(love).toHaveTextContent("3"));
  expect(like).toHaveTextContent("1");
});

it("projects a pending comment and count and keeps the failed draft for retry", async () => {
  let confirmed = false;
  let write = Promise.withResolvers<unknown>();
  fixture("wall", ({ name }) => {
    if (name === "get_event_social_access") return { ...access, canPost: false };
    if (name === "list_event_wall_posts")
      return {
        items: [{ ...post, photos: [], commentCount: confirmed ? 1 : 0 }],
        nextCursor: null,
      };
    if (name === "list_event_wall_comments") return { items: [], nextCursor: null };
    if (name === "add_event_wall_comment") return write.promise;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Comments 0" }));
  const input = screen.getByRole("textbox", { name: "Write a comment" });
  const form = screen.getByRole("button", { name: "Send" }).closest("form") as HTMLFormElement;
  fireEvent.change(input, { target: { value: comment.text } });
  fireEvent.submit(form);
  const displayed = await screen.findByText(comment.text, { selector: "p" });
  expect(displayed.parentElement).toHaveClass("opacity-55");
  expect(screen.getByRole("button", { name: "Comments 1" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  write.reject(new Error("Rejected by host"));
  expect(await screen.findByText("Could not send. Try again.")).toBeVisible();
  expect(screen.queryByText(comment.text, { selector: "p" })).toBeNull();
  expect(screen.getByRole("button", { name: "Comments 0" })).toBeVisible();
  expect(input).toHaveValue(comment.text);

  write = Promise.withResolvers();
  fireEvent.submit(form);
  expect((await screen.findByText(comment.text, { selector: "p" })).parentElement).toHaveClass(
    "opacity-55",
  );
  confirmed = true;
  write.resolve(comment);
  await waitFor(() =>
    expect(screen.getByText(comment.text, { selector: "p" }).parentElement).not.toHaveClass(
      "opacity-55",
    ),
  );
  expect(screen.getByRole("button", { name: "Comments 1" })).toBeVisible();
  expect(input).toHaveValue("");
  expect(screen.queryByText("Wait a moment before commenting again.")).toBeNull();
  fireEvent.change(input, { target: { value: "A second comment" } });
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(), {
    timeout: 3500,
  });
});

it("appends a saved comment after an already paged thread", async () => {
  fixture("wall", ({ name, arguments: args }) => {
    if (name === "get_event_social_access") return { ...access, canPost: false };
    if (name === "list_event_wall_posts")
      return { items: [{ ...post, photos: [], commentCount: 2 }], nextCursor: null };
    if (name === "list_event_wall_comments")
      return args?.query?.cursor
        ? {
            items: [{ ...comment, id: "second", text: "Another earlier comment" }],
            nextCursor: null,
          }
        : {
            items: [{ ...comment, id: "first", text: "An earlier comment" }],
            nextCursor: "second",
          };
    if (name === "add_event_wall_comment") return comment;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Comments 2" }));
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Another earlier comment")).toBeVisible();
  const input = screen.getByRole("textbox", { name: "Write a comment" });
  fireEvent.change(input, { target: { value: comment.text } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(screen.getByText("An earlier comment")).toBeVisible();
  expect(screen.getByText("Another earlier comment")).toBeVisible();
  expect(screen.getAllByText(comment.text, { selector: "p" })).toHaveLength(1);
});

it("keeps one confirmed comment when its list refresh completes before the write receipt", async () => {
  const write = Promise.withResolvers<typeof comment>();
  let refreshed = false;
  const mock = fixture("wall", ({ name }) => {
    if (name === "get_event_social_access") return { ...access, canPost: false };
    if (name === "list_event_wall_posts")
      return {
        items: [{ ...post, photos: [], commentCount: refreshed ? 1 : 0 }],
        nextCursor: null,
      };
    if (name === "list_event_wall_comments")
      return { items: refreshed ? [comment] : [], nextCursor: null };
    if (name === "add_event_wall_comment") return write.promise;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Comments 0" }));
  const input = screen.getByRole("textbox", { name: "Write a comment" });
  fireEvent.change(input, { target: { value: comment.text } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  expect((await screen.findByText(comment.text, { selector: "p" })).parentElement).toHaveClass(
    "opacity-55",
  );
  refreshed = true;
  await act(() =>
    mock.client.invalidateQueries({
      queryKey: [
        ...eventSocialKey({ app: mock.app, eventId, viewerUserId: "owner" }),
        "list_event_wall_comments",
        post.id,
      ],
      exact: true,
    }),
  );
  await waitFor(() => expect(screen.getAllByText(comment.text, { selector: "p" })).toHaveLength(2));
  write.resolve(comment);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(screen.getAllByText(comment.text, { selector: "p" })).toHaveLength(1);
});

it("publishes a caption without uploading a photo when storage is unavailable", async () => {
  const mock = fixture("wall", {
    get_event_social_access: { ...access, photoUploadsAvailable: false },
    list_event_wall_posts: { items: [], nextCursor: null },
    publish_event_wall_post: { ...post, photos: [] },
  });
  const caption = await screen.findByRole("textbox", { name: "Caption" });
  const publish = screen.getByRole("button", { name: "Publish post" });
  expect(screen.queryByLabelText("Photos")).toBeNull();
  expect(publish).toBeDisabled();
  fireEvent.change(caption, { target: { value: "   " } });
  fireEvent.submit(publish.closest("form") as HTMLFormElement);
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("publish_event_wall_post");
  fireEvent.change(caption, { target: { value: " Our first game " } });
  expect(publish).toBeEnabled();
  fireEvent.submit(publish.closest("form") as HTMLFormElement);
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "publish_event_wall_post",
        arguments: { params: { eventId }, body: { caption: "Our first game", photoIds: [] } },
      },
      { signal: undefined },
    ),
  );
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("upload_event_wall_photo");
});

it("marks only displayed chat messages read when the user requests it", async () => {
  const mark = Promise.withResolvers<{ throughId: string; unreadChat: boolean }>();
  const mock = fixture("chat", {
    get_event_social_access: { ...access, unreadChat: true },
    list_event_chat_messages: {
      items: [
        { id: "earlier", author: user, text: "Earlier", createdAt: post.createdAt },
        { id: "latest", author: user, text: "Latest", createdAt: post.createdAt },
      ],
      nextCursor: null,
    },
    mark_event_chat_read: mark.promise,
  });
  const button = await screen.findByRole("button", { name: "Mark as read" });
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("mark_event_chat_read");
  fireEvent.click(button);
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "mark_event_chat_read",
        arguments: { params: { eventId }, body: { throughId: "latest" } },
      },
      { signal: undefined },
    ),
  );
  expect(button).toBeDisabled();
  expect(button).toHaveClass("opacity-55");
  await act(async () => mark.resolve({ throughId: "latest", unreadChat: false }));
});

it("refreshes the unread indicator when a chat read receipt omits the badge state", async () => {
  let unreadChat = true;
  const mock = fixture("chat", ({ name }) => {
    if (name === "get_event_social_access") return { ...access, unreadChat };
    if (name === "list_event_chat_messages")
      return {
        items: [{ id: "latest", author: user, text: "Latest", createdAt: post.createdAt }],
        nextCursor: null,
      };
    unreadChat = false;
    return { throughId: "latest" };
  });
  fireEvent.click(await screen.findByRole("button", { name: "Mark as read" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull());
  expect(mock.mock.calls.filter(([call]) => call.name === "get_event_social_access")).toHaveLength(
    2,
  );
});

it.each(["cleared", "reset", "cleared during cancellation"] as const)(
  "does not repopulate the chat badge when the access query is %s during acknowledgment",
  async (change) => {
    const acknowledgement = Promise.withResolvers<{ throughId: string; unreadChat: boolean }>();
    const accessRefresh = Promise.withResolvers<typeof access>();
    let refreshing = false;
    const mock = fixture("chat", ({ name }) => {
      if (name === "get_event_social_access")
        return refreshing ? accessRefresh.promise : { ...access, unreadChat: true };
      if (name === "list_event_chat_messages")
        return {
          items: [{ id: "latest", author: user, text: "Latest", createdAt: post.createdAt }],
          nextCursor: null,
        };
      return acknowledgement.promise;
    });
    fireEvent.click(await screen.findByRole("button", { name: "Mark as read" }));
    await waitFor(() =>
      expect(mock.mock.calls.map(([call]) => call.name)).toContain("mark_event_chat_read"),
    );
    const { client } = mock;
    const queryKey = [
      ...eventSocialKey({ app: mock.app, eventId, viewerUserId: "owner" }),
      "access",
    ];
    const filters = { queryKey, exact: true };
    const mutation = client.getMutationCache().getAll().at(-1);
    expect(mutation?.state.status).toBe("pending");
    mock.unmount();

    let stop = () => {};
    let reading: Promise<void> | undefined;
    if (change === "cleared") clearSessionQueryCache(client);
    if (change === "reset") await client.resetQueries(filters);
    if (change === "cleared during cancellation") {
      const entry = client.getQueryCache().find(filters);
      refreshing = true;
      reading = client.refetchQueries(filters);
      await waitFor(() =>
        expect(
          mock.mock.calls.filter(([call]) => call.name === "get_event_social_access"),
        ).toHaveLength(2),
      );
      stop = client.getQueryCache().subscribe((event) => {
        if (event.query === entry && event.type === "updated" && event.action.type === "setState") {
          client.removeQueries(filters);
        }
      });
    }
    acknowledgement.resolve({ throughId: "latest", unreadChat: false });
    await waitFor(() => expect(mutation?.state.status).toBe("success"));
    stop();
    accessRefresh.resolve(access);
    await reading;
    expect(client.getQueryData(queryKey)).toBeUndefined();
    if (change !== "reset") expect(client.getQueryState(queryKey)).toBeUndefined();
  },
);

it.each([false, true])(
  "requires confirmation before removing a wall post and allows retry with thread open=%s",
  async (threadOpen) => {
    const prototype = HTMLDialogElement.prototype;
    const originalShow = prototype.showModal;
    const originalClose = prototype.close;
    prototype.showModal = function () {
      this.setAttribute("open", "");
    };
    prototype.close = function () {
      this.removeAttribute("open");
    };
    const errors = ["delete_event_wall_post"];
    const deletion = Promise.withResolvers<{ deleted: true }>();
    const mock = fixture(
      "wall",
      {
        get_event_social_access: { ...access, photoUploadsAvailable: false },
        list_event_wall_posts: { items: [{ ...post, photos: [] }], nextCursor: null },
        list_event_wall_comments: { items: [], nextCursor: null },
        delete_event_wall_post: deletion.promise,
      },
      errors,
    );
    try {
      if (threadOpen) {
        fireEvent.click(await screen.findByRole("button", { name: "Comments 0" }));
        expect(await screen.findByRole("textbox", { name: "Write a comment" })).toBeVisible();
      }
      fireEvent.click(await screen.findByRole("button", { name: "Delete post" }));
      const firstConfirm = await screen.findByRole("dialog", { name: "Delete post" });
      expect(screen.getByText(post.caption)).toBeVisible();
      fireEvent.click(within(firstConfirm).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("delete_event_wall_post");
      fireEvent.click(await screen.findByRole("button", { name: "Delete post" }));
      const confirm = await screen.findByRole("dialog", { name: "Delete post" });
      fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
      expect(await within(confirm).findByText("Could not delete post. Try again.")).toBeVisible();
      expect(screen.getByText(post.caption)).toBeVisible();
      errors.length = 0;
      fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(screen.getByText(post.caption)).not.toBeVisible());
      await waitFor(() =>
        expect(mock).toHaveBeenCalledWith(
          { name: "delete_event_wall_post", arguments: { params: { eventId, postId: "post" } } },
          { signal: undefined },
        ),
      );
      deletion.resolve({ deleted: true });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.queryByText(post.caption)).toBeNull();
    } finally {
      cleanup();
      prototype.showModal = originalShow;
      prototype.close = originalClose;
    }
  },
);

it("loads older chat by cursor, refreshes the conversation and keeps a failed draft", async () => {
  const errors = ["send_event_chat_message", "mark_event_chat_read", "list_event_chat_messages"];
  const mock = fixture(
    "chat",
    ({ name, arguments: args }) => {
      if (name === "get_event_social_access") return { ...access, unreadChat: true };
      if (name !== "list_event_chat_messages") return {};
      return args?.query?.before
        ? {
            items: [
              { id: "earlier", author: user, text: "Older message", createdAt: "2029-01-01" },
            ],
            nextCursor: null,
          }
        : {
            items: [
              { id: "latest", author: user, text: "Latest message", createdAt: post.createdAt },
            ],
            nextCursor: "earlier-page",
          };
    },
    errors,
  );
  expect(await screen.findByText("Could not load messages.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull();
  errors.pop();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText("Latest message")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Earlier messages" }));
  expect(await screen.findByText("Older message")).toBeVisible();
  expect(mock.mock.calls.map(([call]) => call.arguments?.query?.before)).toContain("earlier-page");
  fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));
  expect(await screen.findByText("Could not mark changes as read. Try again.")).toBeVisible();
  const button = screen.getByRole("button", { name: "Send" });
  const form = button.closest("form") as HTMLFormElement;
  expect(button).toBeDisabled();
  fireEvent.submit(form);
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("send_event_chat_message");
  const input = screen.getByRole("textbox", { name: "Write a message" });
  fireEvent.change(input, { target: { value: "Keep this draft" } });
  fireEvent.submit(form);
  expect(await screen.findByText("Could not send. Try again.")).toBeVisible();
  expect(screen.getByText("Could not send message")).toBeVisible();
  expect(screen.getByText("Previous state restored.")).toBeVisible();
  expect(input).toHaveValue("Keep this draft");
});

it("pages wall posts and comments and shows an unavailable photo", async () => {
  const mock = fixture(
    "wall",
    ({ name, arguments: args }) => {
      if (name === "get_event_social_access") return { ...access, canPost: false };
      if (name === "list_event_wall_posts")
        return args?.query?.cursor
          ? {
              items: [{ ...post, id: "second", caption: "Older post", photos: [] }],
              nextCursor: null,
            }
          : { items: [{ ...post, viewerReaction: "love" }], nextCursor: "post-page" };
      if (name === "list_event_wall_comments")
        return {
          items: [
            {
              id: args?.query?.cursor ?? "first-comment",
              author: user,
              text: args?.query?.cursor ? "Earlier comment" : "First comment",
              createdAt: post.createdAt,
            },
          ],
          nextCursor: args?.query?.cursor ? null : "comment-page",
        };
    },
    ["set_event_wall_reaction"],
    "invalid image",
  );
  expect(await screen.findByText("Photo unavailable")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Love" }));
  expect(await screen.findByText("Could not save your reaction.")).toBeVisible();
  expect(mock.mock.calls.map(([call]) => call)).toContainEqual({
    name: "set_event_wall_reaction",
    arguments: { params: { eventId, postId: "post" }, body: { emoji: null } },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Older post")).toBeVisible();
  fireEvent.click(screen.getAllByRole("button", { name: "Comments 0" })[0]);
  expect(
    await screen.findByText("First comment").catch(() => screen.findByText(/First comment/)),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText(/Earlier comment/)).toBeVisible();
  fireEvent.click(screen.getAllByRole("button", { name: "Comments 0" })[0]);
  expect(screen.queryByText(/Earlier comment/)).toBeNull();
  expect(mock.mock.calls.map(([call]) => call.arguments?.query?.cursor)).toEqual(
    expect.arrayContaining(["post-page", "comment-page"]),
  );
});

it("surfaces access and data failures without displaying a false empty wall", async () => {
  fixture("wall", { get_event_social_access: { ...access, canReadWall: false } });
  expect(await screen.findByText("Event wall is unavailable.")).toBeVisible();
  cleanup();
  fixture("wall", { get_event_social_access: access }, ["list_event_wall_posts"]);
  expect(await screen.findByText("Could not load posts.")).toBeVisible();
  expect(screen.queryByText("No posts yet")).toBeNull();
});

it("validates the photo selection and reuses a completed upload after publication fails", async () => {
  const errors = ["publish_event_wall_post"];
  const mock = fixture(
    "wall",
    {
      get_event_social_access: access,
      list_event_wall_posts: { items: [], nextCursor: null },
      upload_event_wall_photo: { id: "asset", width: 30, height: 30 },
      publish_event_wall_post: post,
    },
    errors,
  );
  await screen.findByText("No posts yet");
  const input = screen.getByLabelText("Photos");
  const publish = screen.getByRole("button", { name: "Publish post" });
  const form = publish.closest("form") as HTMLFormElement;
  const file = new File(["photo"], "sample.webp", { type: "image/webp" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new TextEncoder().encode("photo").buffer,
  });
  fireEvent.change(input, { target: { files: Array(9).fill(file) } });
  expect(screen.getByText("Choose up to eight photos, at most 2 MB each.")).toBeVisible();
  expect(publish).toBeDisabled();
  fireEvent.submit(form);
  expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("upload_event_wall_photo");
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.submit(form);
  expect(await screen.findByText("Could not publish the post.")).toBeVisible();
  errors.length = 0;
  fireEvent.submit(form);
  await waitFor(() => expect(screen.queryByText("Could not publish the post.")).toBeNull());
  await waitFor(() => expect(publish).toBeDisabled());
  const names = mock.mock.calls.map(([call]) => call.name);
  expect(names.filter((name) => name === "upload_event_wall_photo")).toHaveLength(1);
  expect(names.filter((name) => name === "publish_event_wall_post")).toHaveLength(2);
});

it("shows a failed wall comment read without hiding the post or its comment toggle", async () => {
  const mock = fixture(
    "wall",
    {
      get_event_social_access: { ...access, canPost: false },
      list_event_wall_posts: { items: [{ ...post, photos: [] }], nextCursor: null },
    },
    ["list_event_wall_comments"],
  );
  expect(await screen.findByText(post.caption)).toBeVisible();
  const comments = screen.getByRole("button", { name: "Comments 0" });
  fireEvent.click(comments);
  expect(await screen.findByText("Could not load comments.")).toBeVisible();
  expect(screen.getByText(post.caption)).toBeVisible();
  expect(mock.mock.calls.map(([call]) => call.name)).toContain("list_event_wall_comments");
  fireEvent.click(comments);
  expect(screen.queryByText("Could not load comments.")).toBeNull();
});
