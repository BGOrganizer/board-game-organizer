import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { completeMobileNumberIfNeeded } from "./mobile-number";

/**
 * Social contacts E2E (Playwright, web preview).
 *
 * Requires TWO provisioned users: the actor (E2E_EMAIL, signed in here) and
 * the social target (E2E_EMAIL_2, found via search / followed / blocked).
 * The target is mirrored into the shared users collection by the Clerk
 * user.created webhook before the suite runs; the search step polls with a
 * long timeout to tolerate webhook delivery latency.
 */
const E2E_EMAIL = process.env.E2E_EMAIL ?? "";
const E2E_EMAIL_2 = process.env.E2E_EMAIL_2 ?? "";
const E2E_PHONE_2 = process.env.E2E_PHONE_2 ?? "";

async function signIn(page: import("@playwright/test").Page, emailAddress: string) {
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress });
  await page.goto("/");
  await completeMobileNumberIfNeeded(page);
}

async function openDirectory(page: import("@playwright/test").Page, query = E2E_EMAIL_2) {
  await page.getByRole("tab", { name: "Search" }).click();
  const panel = page.getByRole("tabpanel", { name: "Search" });
  await expect(panel.getByText("Section guide", { exact: true })).toBeVisible();
  const searchInput = panel.getByRole("searchbox", {
    name: /search users by name, email, or username/i,
  });
  await expect(searchInput).toBeVisible();
  await searchInput.fill(query);
  await expect(panel.getByText("Section guide", { exact: true })).toBeHidden();
  await expect(panel.getByRole("button", { name: "Back" })).toBeVisible();
  return panel;
}

async function findTarget(page: import("@playwright/test").Page, query = E2E_EMAIL_2) {
  const panel = await openDirectory(page, query);
  await expect(panel.getByRole("listitem").getByText("E2E Target")).toBeVisible({
    timeout: 90_000,
  });
}

function waitForRelationshipResponse(
  page: import("@playwright/test").Page,
  method: "POST" | "DELETE",
  type: "follow" | "friend_request" | "friend" | "block",
) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === method &&
      url.pathname.endsWith("/api/relationships") &&
      url.searchParams.get("type") === type
    );
  });
}

async function sendFriendRequest(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("button", { name: "Actions" }).first().click();
  await page.getByRole("menuitem", { name: "Send friend request" }).click();
  const dialog = page.getByRole("dialog", { name: "Send friend request?" });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const response = waitForRelationshipResponse(page, "POST", "friend_request");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Change applied", { exact: true })).toBeVisible();
  expect((await response).ok()).toBe(true);
  await expect(page.getByText("Friend request sent", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("contacts: friend lifecycle, follow/unfollow, block/unblock", async ({ page, browser }) => {
  test.setTimeout(420_000);
  test.skip(!E2E_EMAIL || !E2E_EMAIL_2 || !E2E_PHONE_2, "E2E users not set (CI provisions them)");

  await signIn(page, E2E_EMAIL);
  const suggestionsRequestPromise = page.waitForRequest((request) =>
    request.url().includes("/api/users/suggestions"),
  );
  await page.goto("/contacts");

  // Wait until the Clerk client has an active session in THIS page context.
  // The Contacts tab captures its token on mount and the search calls
  // getToken() — if the client is still booting, getToken() resolves null,
  // resolveToken throws, and the UI silently shows "No users found"
  // (no API call is ever made, which the UI masks as an empty result).
  await page.waitForFunction(() => Boolean(Reflect.get(window, "Clerk")?.session), null, {
    timeout: 60_000,
  });

  // Simulate a mobile address-book sync with phone only, then verify the
  // persisted suggestion is visible from the web client.
  const suggestionsRequest = await suggestionsRequestPromise;
  const syncUrl = new URL(suggestionsRequest.url());
  syncUrl.pathname = "/api/contacts/sync";
  const token = await page.evaluate(() => {
    const clerk = Reflect.get(window, "Clerk");
    if (!clerk?.session) throw new Error("Clerk session unavailable");
    return clerk.session.getToken();
  });
  if (!token) throw new Error("Clerk token unavailable");
  await page.evaluate(
    async ({ phone, token, url }) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumbers: [phone] }),
      });
      if (!response.ok) throw new Error(`Contact sync failed: ${response.status}`);
    },
    { phone: E2E_PHONE_2, token, url: syncUrl.toString() },
  );
  await page.reload();
  await page.getByRole("tab", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Search", exact: true })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText("Section guide", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Contact search help" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide.getByText(/Sync your address book from the mobile app/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  const deviceContacts = page.getByRole("region", { name: "Device Contacts" });
  await expect(deviceContacts.getByText("E2E Target")).toBeVisible({ timeout: 90_000 });
  const handle = deviceContacts.getByText(/^@\S+$/);
  await expect(handle).toBeVisible();

  await findTarget(page, await handle.innerText());
  await sendFriendRequest(page);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(deviceContacts).toBeVisible();
  await expect(deviceContacts.getByText("E2E Target")).toHaveCount(0);
  await page.getByRole("tab", { name: "Requests" }).click();
  await page.getByRole("button", { name: "Requests: Icon legend" }).click();
  const requestLegend = page.getByRole("dialog");
  await expect(requestLegend.getByText("Requests awaiting your reply.")).toBeVisible();
  await expect(requestLegend.getByText("Requests awaiting their reply.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(requestLegend).toBeHidden();
  const sent = page.getByRole("listitem").filter({ hasText: "E2E Target" });
  await expect(sent.getByText(/^@\S+$/)).toBeVisible();
  await expect(sent.getByRole("img", { name: "Sent" })).toBeVisible({ timeout: 30_000 });

  // Pending contact requests disappear from discovery but remain actionable in Requests.
  await page.getByRole("tab", { name: "Connections" }).click();
  const requestSearch = await openDirectory(page);
  await expect(requestSearch.getByText("No users found")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("tab", { name: "Requests" }).click();
  await expect(sent.getByRole("img", { name: "Sent" })).toBeVisible();

  // Outgoing requests can be cancelled from the contextual menu and sent again.
  await sent.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: "Cancel friend request" }).click();
  const cancelResponse = waitForRelationshipResponse(page, "DELETE", "friend_request");
  await page.getByRole("button", { name: "Cancel request" }).click();
  expect((await cancelResponse).ok()).toBe(true);
  await expect(page.getByText("No friend requests")).toBeVisible({ timeout: 30_000 });
  await findTarget(page);
  await sendFriendRequest(page);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("tab", { name: "Requests" }).click();
  await expect(sent.getByRole("img", { name: "Sent" })).toBeVisible({ timeout: 30_000 });

  // The target sees both request sections and can reject the incoming request.
  const targetContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const targetPage = await targetContext.newPage();
  await signIn(targetPage, E2E_EMAIL_2);
  await targetPage.goto("/contacts");
  await targetPage.getByRole("button", { name: "Notifications" }).click();
  const incomingNotice = targetPage.getByRole("menuitem", { name: /New friend request/ }).first();
  await expect(incomingNotice).toBeVisible({ timeout: 30_000 });
  await incomingNotice.click();
  await expect(targetPage).toHaveURL(/\/contacts\?tab=requests$/);
  const requests = targetPage.getByRole("tab", { name: /Requests/ });
  const received = targetPage.getByRole("listitem").filter({ hasText: "E2E Test" });
  await expect(requests).toHaveAttribute("aria-selected", "true");
  await expect(requests.getByRole("img", { name: "Needs attention" })).toBeVisible();
  await expect(received.getByRole("img", { name: "Unread updates" })).toBeVisible();

  await targetPage.getByRole("button", { name: "Notifications" }).click();
  await targetPage.getByRole("menuitem", { name: "View all notifications" }).click();
  await expect(targetPage).toHaveURL(/\/notifications$/);
  await expect(targetPage.getByRole("heading", { name: "Notifications" })).toBeVisible();
  const markNotificationRead = targetPage.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      /\/api\/notifications\/[a-f\d]{24}/i.test(response.url()),
  );
  const notificationRow = targetPage.getByRole("article").filter({ hasText: "New friend request" });
  await notificationRow.first().getByRole("button", { name: "Mark as read" }).click();
  expect((await markNotificationRead).ok()).toBe(true);
  await notificationRow.first().getByRole("link").click();
  await expect(requests).toHaveAttribute("aria-selected", "true");
  await expect(received.getByRole("img", { name: "Received" })).toBeVisible({ timeout: 30_000 });
  await expect(received.getByRole("img", { name: "Unread updates" })).toHaveCount(0);
  await received.getByRole("button", { name: "Actions" }).click();
  await targetPage.getByRole("menuitem", { name: "Decline friend request" }).click();
  const declineResponse = targetPage.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" && response.url().includes("/api/friend-requests/"),
  );
  await targetPage.getByRole("button", { name: "Decline", exact: true }).click();
  expect((await declineResponse).ok()).toBe(true);
  await expect(targetPage.getByText("No friend requests")).toBeVisible({ timeout: 30_000 });

  // A rejected request can be sent again from the contextual action, then accepted.
  await page.reload();
  await findTarget(page);
  await sendFriendRequest(page);
  await targetPage.reload();
  await targetPage.getByRole("tab", { name: "Requests" }).click();
  const receivedAgain = targetPage.getByRole("listitem").filter({ hasText: "E2E Test" });
  await expect(receivedAgain.getByRole("img", { name: "Received" })).toBeVisible({
    timeout: 30_000,
  });
  await receivedAgain.getByRole("button", { name: "Actions" }).click();
  await targetPage.getByRole("menuitem", { name: "Accept friend request" }).click();
  const acceptResponse = targetPage.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" && response.url().includes("/api/friend-requests/"),
  );
  await targetPage.getByRole("button", { name: "Accept", exact: true }).click();
  expect((await acceptResponse).ok()).toBe(true);
  await targetPage.getByRole("tab", { name: "Connections" }).click();
  await expect(targetPage.getByText("E2E Test")).toBeVisible({ timeout: 30_000 });
  await expect(targetPage.getByRole("img", { name: "Friends" })).toBeVisible();
  await targetPage.getByRole("tab", { name: "Requests" }).click();
  await expect(targetPage.getByText("No friend requests")).toBeVisible();
  await targetPage.getByRole("tab", { name: "Connections" }).click();
  await expect(targetPage.getByText("E2E Test")).toBeVisible();
  await expect(targetPage.getByRole("img", { name: "Friends" })).toBeVisible();

  // A slow, uncached following page must recover if an action cancels it.
  let followingDelayed = false;
  let releaseFollowing = () => {};
  const followingGate = new Promise<void>((resolve) => {
    releaseFollowing = resolve;
  });
  await page.route(
    (url) => url.pathname === "/api/relationships" && url.searchParams.get("type") === "following",
    async (route) => {
      followingDelayed = true;
      await followingGate;
      await route.continue();
    },
    { times: 1 },
  );
  await page.reload();
  await expect.poll(() => followingDelayed).toBe(true);
  await page.getByRole("tab", { name: "Connections" }).click();
  await page.getByRole("button", { name: "Connections: Icon legend" }).click();
  const connectionLegend = page.getByRole("dialog");
  for (const description of [
    "Friendship accepted.",
    "People you follow.",
    "People who follow you.",
    "People you have blocked.",
    "Online",
    "Offline",
  ]) {
    await expect(connectionLegend.getByText(description, { exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(connectionLegend).toBeHidden();
  await expect(page.getByText("E2E Target")).toBeVisible({ timeout: 30_000 });
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "E2E Target" })
      .getByText(/^@\S+$/),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: "Friends" })).toBeVisible();

  // One action removes friendship plus the actor's follow and refreshes every list.
  await page.getByRole("button", { name: "Actions" }).first().click();
  await page.getByRole("menuitem", { name: "Remove friend" }).click();
  const unfriendResponse = waitForRelationshipResponse(page, "DELETE", "friend");
  await page.getByRole("button", { name: "Remove friend", exact: true }).click();
  expect((await unfriendResponse).ok()).toBe(true);
  await expect(page.getByRole("img", { name: "Friends" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Followers", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Actions" }).first().click();
  await expect(page.getByRole("menuitem", { name: "Follow", exact: true })).toBeVisible();

  // -- Follow → button flips to Unfollow.
  const followResponse = waitForRelationshipResponse(page, "POST", "follow");
  await page.getByRole("menuitem", { name: "Follow", exact: true }).click();
  expect((await followResponse).ok()).toBe(true);
  releaseFollowing();
  await expect(page.getByRole("img", { name: "Following" })).toBeVisible();
  const followingSearch = await openDirectory(page);
  await expect(followingSearch.getByText("No users found")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("tab", { name: "Connections" }).click();
  await page.getByRole("button", { name: "Actions" }).first().click();
  await expect(page.getByRole("menuitem", { name: "Unfollow", exact: true })).toBeVisible();

  // -- Unfollow → back to Follow.
  const unfollowResponse = waitForRelationshipResponse(page, "DELETE", "follow");
  await page.getByRole("menuitem", { name: "Unfollow", exact: true }).click();
  expect((await unfollowResponse).ok()).toBe(true);
  await page.getByRole("button", { name: "Actions" }).first().click();
  await expect(page.getByRole("menuitem", { name: "Follow", exact: true })).toBeVisible();

  // -- Follow again (so blocking also removes the follow).
  const refollowResponse = waitForRelationshipResponse(page, "POST", "follow");
  await page.getByRole("menuitem", { name: "Follow", exact: true }).click();
  expect((await refollowResponse).ok()).toBe(true);
  await page.getByRole("button", { name: "Actions" }).first().click();
  await expect(page.getByRole("menuitem", { name: "Unfollow", exact: true })).toBeVisible();

  // -- Block via the kebab menu + confirmation dialog.
  await page.getByRole("menuitem", { name: "Block", exact: true }).click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible();
  const blockResponse = waitForRelationshipResponse(page, "POST", "block");
  await dialog.getByRole("button", { name: "Block", exact: true }).click();
  expect((await blockResponse).ok()).toBe(true);

  // Blocked user appears in Connections, never Requests.
  await expect(page.getByRole("img", { name: "Blocked" })).toBeVisible();
  await page.getByRole("tab", { name: "Requests" }).click();
  await expect(page.getByText("E2E Target")).toHaveCount(0);
  await page.getByRole("tab", { name: "Connections" }).click();
  await expect(page.getByText("E2E Target")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("img", { name: "Blocked" })).toBeVisible();
  await page.getByRole("button", { name: "Actions" }).first().click();
  await page.getByRole("menuitem", { name: /unblock/i }).click();
  const unblockResponse = waitForRelationshipResponse(page, "DELETE", "block");
  await page.getByRole("button", { name: "Unblock", exact: true }).click();
  expect((await unblockResponse).ok()).toBe(true);
  await expect(page.getByRole("img", { name: "Blocked" })).toHaveCount(0);

  // Remove the remaining incoming follow from the actor who owns it.
  await targetPage.reload();
  const ownerRow = targetPage.getByRole("listitem").filter({ hasText: "E2E Test" });
  await ownerRow.getByRole("button", { name: "Actions" }).click();
  const removeFollower = waitForRelationshipResponse(targetPage, "DELETE", "follow");
  await targetPage.getByRole("menuitem", { name: "Unfollow", exact: true }).click();
  expect((await removeFollower).ok()).toBe(true);
  await targetContext.close();

  await page.reload();
  await findTarget(page);
});
