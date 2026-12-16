import type {
  EventChatMessage,
  EventWallComment,
  EventWallPost,
  EventWallReaction,
} from "@board-game-organizer/schemas";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { eventId, plannedEvent } from "../src/test-fixtures/eventRecords";
import { completeMobileNumberIfNeeded } from "./mobile-number";

const E2E_EMAIL = process.env.E2E_EMAIL ?? "";
const at = "2030-06-01T10:00:00.000Z";
const friend = { id: "friend", username: "host", role: "moderator" } as const;
const firstMessage = {
  id: "43abc47913514d4db85107c4",
  author: friend,
  text: "See you at the event!",
  createdAt: at,
};
const postId = "9ed31dde65b646a195d88fe8";
const commentId = "e8c1176f155f446a984c446b";
const photoId = "c260eeb23b4b41fd9dc0bff3";

test("opens planning chat and enables reactions and comments after event confirmation", async ({
  page,
}) => {
  if (!E2E_EMAIL) throw new Error("E2E_EMAIL required for event social E2E");
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: E2E_EMAIL });
  await page.goto("/");
  await completeMobileNumberIfNeeded(page);
  await page.waitForFunction(() => Boolean(Reflect.get(window, "Clerk")?.user?.id));
  const ownerId = await page.evaluate(() => Reflect.get(window, "Clerk")?.user?.id as string);
  const eventPath = `/api/events/${eventId}`;
  let status: "PLANNING" | "CONFIRMED" = "PLANNING";
  let unreadChat = true;
  let viewerReaction: EventWallReaction | null = null;
  const comments: EventWallComment[] = [];
  let canPost = false;
  let note: EventWallPost | undefined;
  const reactionResponse = Promise.withResolvers<void>();
  const publishResponse = Promise.withResolvers<void>();
  const deleteResponse = Promise.withResolvers<void>();
  const messages: EventChatMessage[] = [firstMessage];
  const access = () => ({
    canChat: true,
    canReadWall: status === "CONFIRMED",
    canPost,
    photoUploadsAvailable: !canPost,
  });

  await page.route(`**${eventPath}**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(eventPath.length);
    if (!path) {
      return route.fulfill({
        json: {
          ...plannedEvent,
          status,
          adminUserId: "friend",
          role: "member",
          canEdit: false,
          canManage: false,
          socialAccess: access(),
        },
      });
    }
    if (path === "/tables") return route.fulfill({ json: { items: [], nextCursor: null } });
    if (path === "/social")
      return route.fulfill({
        json: {
          ...access(),
          unreadChat,
        },
      });
    if (path === "/social/chat/read") {
      unreadChat = false;
      return route.fulfill({ json: { unreadChat } });
    }
    if (path === "/social/chat") {
      if (request.method() === "GET")
        return route.fulfill({
          json: { items: url.searchParams.has("after") ? [] : messages, nextCursor: null },
        });
      const { text, clientId } = request.postDataJSON() as { text: string; clientId: string };
      const entry: EventChatMessage = {
        id: "43abc47913514d4db85107c5",
        author: { id: ownerId, username: "guest", role: "participant" },
        text,
        createdAt: "2030-06-01T10:01:00.000Z",
        clientId,
      };
      messages.push(entry);
      return route.fulfill({ status: 201, json: entry });
    }
    const post = (): EventWallPost => ({
      id: postId,
      author: friend,
      caption: "Event photo",
      createdAt: at,
      photos: [{ id: photoId, width: 400, height: 300 }],
      commentCount: comments.length,
      reactions: { like: viewerReaction === "like" ? 1 : 0, love: 0, celebrate: 0, trophy: 0 },
      viewerReaction,
    });
    if (path === "/social/posts") {
      if (request.method() === "POST") {
        const input = request.postDataJSON() as { caption: string; photoIds: string[] };
        expect(input.photoIds).toEqual([]);
        await publishResponse.promise;
        note = {
          ...post(),
          id: "9ed31dde65b646a195d88fe9",
          author: { id: ownerId, username: "guest", role: "admin" },
          caption: input.caption,
          photos: [],
          commentCount: 0,
          reactions: { like: 0, love: 0, celebrate: 0, trophy: 0 },
          viewerReaction: null,
        };
        return route.fulfill({ status: 201, json: note });
      }
      return route.fulfill({ json: { items: note ? [note, post()] : [post()], nextCursor: null } });
    }
    if (path === `/social/posts/${note?.id}` && request.method() === "DELETE") {
      await deleteResponse.promise;
      return route.fulfill({ status: 503, json: { error: "ACTION_FAILED" } });
    }
    if (path === `/social/posts/${postId}/reaction`) {
      await reactionResponse.promise;
      viewerReaction = (request.postDataJSON() as { emoji: EventWallReaction | null }).emoji;
      return route.fulfill({ json: post() });
    }
    if (path === `/social/posts/${postId}/comments`) {
      if (request.method() === "POST") {
        const { text } = request.postDataJSON() as { text: string };
        const reply: EventWallComment = {
          id: comments.length === 0 ? commentId : "e8c1176f155f446a984c4470",
          author: friend,
          text,
          createdAt: at,
        };
        comments.push(reply);
        return route.fulfill({ status: 201, json: reply });
      }
      return route.fulfill({ json: { items: comments, nextCursor: null } });
    }
    if (path === `/social/photos/${photoId}`) {
      expect(request.headers().authorization).toMatch(/^Bearer /);
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2zZkAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    }
    return route.fallback();
  });

  await page.goto(`/events/${eventId}`);
  await page.getByRole("tab", { name: "Tables" }).click();
  await page.getByRole("button", { name: "Event chat, unread messages" }).click();
  const chat = page.getByRole("dialog", { name: "Event chat" });
  await expect(chat.getByText("See you at the event!")).toBeVisible();
  await expect(chat.getByText("@host", { exact: true })).toBeVisible();
  await expect(chat.getByText("Moderator", { exact: true })).toHaveCount(0);
  const composer = chat.getByRole("textbox", { name: "Write a message" });
  const originalViewport = page.viewportSize();
  if (!originalViewport) throw new Error("Event chat requires a browser viewport");
  await page.setViewportSize({ width: 390, height: 720 });
  await composer.focus();
  await page.setViewportSize({ width: 390, height: 410 });
  await expect(composer).toBeFocused();
  await expect(composer).toBeInViewport({ ratio: 1 });
  await expect(chat).toHaveCSS("height", "410px");
  await expect(chat).toHaveJSProperty("scrollTop", 0);
  await composer.fill("I can come at 7.");
  await page.setViewportSize(originalViewport);
  await chat.getByRole("button", { name: "Send message" }).click();
  const received = chat.getByRole("listitem").filter({ hasText: "See you at the event!" });
  const sent = chat.getByRole("listitem").filter({ hasText: "I can come at 7." });
  await expect(sent).toBeVisible();
  await expect(received.locator(".avatar")).toHaveCSS("width", "24px");
  await expect(sent.locator(".avatar")).toHaveCount(0);
  const incomingX = await received
    .locator("p")
    .evaluate((body) => body.getBoundingClientRect().left);
  await expect
    .poll(() => sent.locator("p").evaluate((body) => body.getBoundingClientRect().left))
    .toBeGreaterThan(incomingX);
  await chat.getByRole("button", { name: "Back to event" }).click();
  await expect(page.getByRole("tab", { name: "Tables" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Wall" })).toHaveCount(0);

  status = "CONFIRMED";
  await page.reload();
  await page.getByRole("tab", { name: "Wall" }).click();
  await expect(page.getByRole("button", { name: "New post" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open photo 1" }).click();
  const viewer = page.getByRole("dialog", { name: "Event photo" });
  await expect(viewer.getByRole("img", { name: "Event photo" })).toBeVisible();
  await viewer.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Like" }).click();
  await expect(page.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Like" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Open photo 1" })).toBeDisabled();
  reactionResponse.resolve();
  await expect(page.getByRole("button", { name: "Like" })).toBeEnabled();
  await page.getByRole("button", { name: "Comments (0)" }).click();
  await page.getByRole("textbox", { name: "Write a comment" }).fill("Great photo!");
  await page.getByRole("button", { name: "Send comment" }).click();
  await expect(page.getByText("Great photo!")).toBeVisible();
  await page.getByRole("textbox", { name: "Write a comment" }).fill("Thanks for sharing!");
  await expect(page.getByText("Wait a moment before commenting again.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send comment" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send comment" })).toBeEnabled();
  await page.getByRole("button", { name: "Send comment" }).click();
  await expect(page.getByText("Thanks for sharing!")).toBeVisible();

  canPost = true;
  await page.reload();
  await page.getByRole("tab", { name: "Wall" }).click();
  await page.getByRole("button", { name: "New post" }).click();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  const caption = page.getByRole("textbox", { name: "Caption" });
  const initialHeight = await caption.evaluate((el) => el.clientHeight);
  await caption.fill("One more line\n".repeat(12));
  await expect.poll(() => caption.evaluate((el) => el.clientHeight)).toBeGreaterThan(initialHeight);
  await caption.fill("Bring some snacks");
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes("/social/posts") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const published = page.getByRole("listitem").filter({ hasText: "Bring some snacks" });
  await expect(published).toBeVisible();
  await expect(published.locator("[aria-busy=true]")).toHaveCSS("opacity", "0.55");
  await expect(published.getByRole("button", { name: "Delete post" })).toHaveCount(0);
  publishResponse.resolve();
  expect((await saved).status()).toBe(201);
  await published.getByRole("button", { name: "Delete post" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(published).toHaveCount(0);
  deleteResponse.resolve();
  await expect(page.getByRole("alert").filter({ hasText: "Could not delete post" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(published).toBeVisible();
});
