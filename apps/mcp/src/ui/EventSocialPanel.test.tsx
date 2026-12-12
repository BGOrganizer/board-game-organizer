// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { App } from "@modelcontextprotocol/ext-apps";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { McpEventChat } from "./McpEventChat";
import { McpEventWall } from "./McpEventWall";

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
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

type ToolCall = {
  name: string;
  arguments?: { query?: { before?: string; cursor?: string } };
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
            data: typeof data === "function" ? data(call) : data[call.name],
          },
          _meta: { widgetView: { base64: photoBytes } },
        },
  );
  const app = { callServerTool: mock } as unknown as App;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const props = { app, eventId, viewerUserId: "owner" };
  render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        {kind === "chat" ? <McpEventChat {...props} /> : <McpEventWall {...props} />}
      </QueryClientProvider>
    </I18nProvider>,
  );
  return mock;
}

it("reads authorized event chat and sends a message through its write operation", async () => {
  const mock = fixture("chat", {
    get_event_social_access: access,
    list_event_chat_messages: {
      items: [{ id: "message", author: user, text: "Welcome", createdAt: post.createdAt }],
      nextCursor: null,
    },
    send_event_chat_message: {},
  });
  expect(await screen.findByText("Welcome")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: "Write a message" }), {
    target: { value: "Hello" },
  });
  fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form") as HTMLFormElement);
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "send_event_chat_message",
        arguments: { params: { eventId }, body: { text: "Hello", clientId: expect.any(String) } },
      },
      { signal: undefined },
    ),
  );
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
    add_event_wall_comment: {},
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
  const mock = fixture("wall", {
    get_event_social_access: access,
    list_event_wall_posts: { items: [], nextCursor: null },
    upload_event_wall_photo: { id: "asset", width: 30, height: 30 },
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
  await waitFor(() =>
    expect(mock).toHaveBeenCalledWith(
      {
        name: "publish_event_wall_post",
        arguments: { params: { eventId }, body: { caption: "Our table", photoIds: ["asset"] } },
      },
      { signal: undefined },
    ),
  );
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
  const mock = fixture("chat", {
    get_event_social_access: { ...access, unreadChat: true },
    list_event_chat_messages: {
      items: [
        { id: "earlier", author: user, text: "Earlier", createdAt: post.createdAt },
        { id: "latest", author: user, text: "Latest", createdAt: post.createdAt },
      ],
      nextCursor: null,
    },
    mark_event_chat_read: { unreadChat: false },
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
});

it("requires confirmation before removing a wall post and allows an unsuccessful deletion to be retried", async () => {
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
  const mock = fixture(
    "wall",
    {
      get_event_social_access: { ...access, photoUploadsAvailable: false },
      list_event_wall_posts: { items: [{ ...post, photos: [] }], nextCursor: null },
      delete_event_wall_post: { deleted: true },
    },
    errors,
  );
  try {
    fireEvent.click(await screen.findByRole("button", { name: "Delete post" }));
    const firstConfirm = await screen.findByRole("dialog", { name: "Delete post" });
    fireEvent.click(within(firstConfirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mock.mock.calls.map(([call]) => call.name)).not.toContain("delete_event_wall_post");
    fireEvent.click(await screen.findByRole("button", { name: "Delete post" }));
    const confirm = await screen.findByRole("dialog", { name: "Delete post" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(await within(confirm).findByText("Could not delete post. Try again.")).toBeVisible();
    errors.length = 0;
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mock).toHaveBeenCalledWith(
        { name: "delete_event_wall_post", arguments: { params: { eventId, postId: "post" } } },
        { signal: undefined },
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  } finally {
    cleanup();
    prototype.showModal = originalShow;
    prototype.close = originalClose;
  }
});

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
