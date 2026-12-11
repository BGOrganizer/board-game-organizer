import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { eventId, plannedEvent } from "../src/test-fixtures/eventRecords";
import { completeMobileNumberIfNeeded } from "./mobile-number";

const E2E_EMAIL = process.env.E2E_EMAIL ?? "";
const at = "2030-06-01T10:00:00.000Z";
const friend = { id: "friend", username: "host", role: "moderator" };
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
  let viewerReaction: string | null = null;
  let comment = "";
  const messages = [firstMessage];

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
        },
      });
    }
    if (path === "/tables") return route.fulfill({ json: { items: [], nextCursor: null } });
    if (path === "/social")
      return route.fulfill({
        json: {
          canChat: true,
          canReadWall: status === "CONFIRMED",
          canPost: false,
          unreadChat,
          photoUploadsAvailable: true,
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
      const entry = {
        id: "43abc47913514d4db85107c5",
        author: { id: ownerId, username: "guest", role: "participant" },
        text,
        createdAt: "2030-06-01T10:01:00.000Z",
        clientId,
      };
      messages.push(entry);
      return route.fulfill({ status: 201, json: entry });
    }
    const post = () => ({
      id: postId,
      author: friend,
      caption: "Event photo",
      createdAt: at,
      photos: [{ id: photoId, width: 400, height: 300 }],
      commentCount: comment ? 1 : 0,
      reactions: { like: viewerReaction === "like" ? 1 : 0, love: 0, celebrate: 0, trophy: 0 },
      viewerReaction,
    });
    if (path === "/social/posts")
      return route.fulfill({ json: { items: [post()], nextCursor: null } });
    if (path === `/social/posts/${postId}/reaction`) {
      viewerReaction = (request.postDataJSON() as { emoji: string | null }).emoji;
      return route.fulfill({ json: post() });
    }
    if (path === `/social/posts/${postId}/comments`) {
      if (request.method() === "POST") {
        comment = (request.postDataJSON() as { text: string }).text;
        return route.fulfill({
          status: 201,
          json: { id: commentId, author: friend, text: comment, createdAt: at },
        });
      }
      return route.fulfill({
        json: {
          items: comment ? [{ id: commentId, author: friend, text: comment, createdAt: at }] : [],
          nextCursor: null,
        },
      });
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
  await chat.getByRole("textbox", { name: "Write a message" }).fill("I can come at 7.");
  await chat.getByRole("button", { name: "Send message" }).click();
  await expect(chat.getByText("I can come at 7.")).toBeVisible();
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
  await page.getByRole("button", { name: "Comments (0)" }).click();
  await page.getByRole("textbox", { name: "Write a comment" }).fill("Great photo!");
  await page.getByRole("button", { name: "Send comment" }).click();
  await expect(page.getByText("Great photo!")).toBeVisible();
});
