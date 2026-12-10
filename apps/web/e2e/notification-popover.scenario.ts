import type {
  NotificationChangesPage,
  NotificationListResponse,
} from "@board-game-organizer/schemas";
import { withProtectionBypass } from "@board-game-organizer/shared";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, type Page, test } from "@playwright/test";
import { completeMobileNumberIfNeeded } from "./mobile-number";

function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} required for owned notification acceptance`);
  return value;
}
if (required("NOTIFICATION_POPOVER_ACK") !== "owned-disposable-notifications")
  throw new Error(
    "Owned disposable fixture required: this journey marks resource information as read.",
  );
const input = JSON.parse(required("NOTIFICATION_POPOVER_INPUT")) as {
  kind: "group" | "event" | "table";
  id: string;
  eventId?: string;
  locale: "en" | "it";
  mode: "empty" | "read" | "pending" | "overflow" | "query-error" | "read-error" | "table-notice";
  expectedText: string;
  historicalIds: string[];
  protectedIds: string[];
};
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
if (
  !["group", "event", "table"].includes(input.kind) ||
  !uuid.test(input.id) ||
  (input.kind === "table" && !uuid.test(input.eventId ?? "")) ||
  !["en", "it"].includes(input.locale) ||
  !["empty", "read", "pending", "overflow", "query-error", "read-error", "table-notice"].includes(
    input.mode,
  ) ||
  (input.mode === "table-notice" && input.kind !== "table") ||
  !input.expectedText ||
  !Array.isArray(input.historicalIds) ||
  !Array.isArray(input.protectedIds) ||
  [...input.historicalIds, ...input.protectedIds].some((id) => !/^[a-f\d]{24}$/i.test(id))
)
  throw new Error(
    "Valid isolated resource, locale, case and owned notification identifiers required",
  );
const api = new URL(required("NOTIFICATION_POPOVER_API_URL"));
for (const url of [api, new URL(required("PLAYWRIGHT_BASE_URL"))])
  if (!["localhost", "127.0.0.1"].includes(url.hostname) && !url.hostname.endsWith(".vercel.app"))
    throw new Error("Local/Preview acceptance only, never Production");
const it = input.locale === "it";
test.use({ locale: input.locale });
const labels = {
  open: it ? "Aggiornamenti" : "New changes",
  read: it ? "Segna tutte le modifiche come lette" : "Mark all changes as read",
  retry: it ? "Riprova" : "Try again",
  empty: it ? "Nessuna nuova modifica" : "No new changes",
  accept: it ? "Accetta invito" : "Accept invitation",
  details: it ? "Dettagli" : "Details",
  participants: it ? "Partecipanti" : "Participants",
  results: it ? "Risultati" : "Results",
  needsAttention: it ? "Da verificare" : "Needs attention",
  unread: it ? "Novità non lette" : "Unread updates",
};
async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(
    async (url) => {
      const token = await (
        window as unknown as { Clerk?: { session?: { getToken(): Promise<string | null> } } }
      ).Clerk?.session?.getToken();
      if (!token) throw new Error("Authenticated owned fixture required");
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(`Owned fixture read failed: ${response.status}`);
      return response.json();
    },
    withProtectionBypass(
      `${api.href.replace(/\/$/, "")}/api/${path}`,
      process.env.VERCEL_PROTECTION_BYPASS,
    ),
  );
}
const changesPath = `notifications/changes?${new URLSearchParams({ kind: input.kind, id: input.id, tab: "all", limit: "50", locale: input.locale, tableLinks: "4" })}`;

test("resource popover preserves history, pending decisions and unrelated attention", async ({
  page,
}) => {
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: required("E2E_EMAIL") });
  await page.goto("/");
  await completeMobileNumberIfNeeded(page);
  const before = await read<NotificationChangesPage>(page, changesPath);
  expect(before.nextCursor, "Prepared acceptance resource must fit in50 source rows").toBeNull();
  const inboxBefore = await read<NotificationListResponse>(
    page,
    `notifications?limit=50&locale=${input.locale}&kinds=4`,
  );
  for (const id of input.historicalIds)
    expect(inboxBefore.notifications.some((row) => row.id === id)).toBe(true);
  for (const id of input.protectedIds) {
    const row = inboxBefore.notifications.find((row) => row.id === id);
    expect(row, "Protected fixtures must be within the owned recent inbox page").toBeTruthy();
    expect(row?.readAt).toBeNull();
  }
  for (const change of before.changes) {
    const inbox = inboxBefore.notifications.find((row) => row.id === change.notificationId);
    expect(inbox, "Prepared source rows must be within the recent owned inbox page").toBeTruthy();
    expect(change.title).toBe(inbox?.title);
    expect(change.description).toBe(inbox?.description);
    expect(change.image).toEqual(inbox?.image);
  }
  if (input.mode === "empty") expect(before.changes).toHaveLength(0);
  else expect(before.changes.length).toBeGreaterThan(0);
  if (input.mode === "pending")
    expect(before.changes.every((row) => row.requiresResponse)).toBe(true);
  if (input.mode === "overflow") await page.setViewportSize({ width: 390, height: 400 });
  const endpoint = "**/api/notifications/changes**";
  if (input.mode === "query-error")
    await page.route(endpoint, (route) =>
      route.request().method() === "GET" ? route.abort("failed") : route.continue(),
    );
  const path =
    input.kind === "group"
      ? `/groups/${input.id}`
      : input.kind === "event"
        ? `/events/${input.id}`
        : `/events/${input.eventId}/tables/${input.id}`;
  const tableNotice =
    input.mode === "table-notice"
      ? inboxBefore.notifications.find((row) => row.title === input.expectedText && !row.readAt)
      : undefined;
  const pendingTableInvitation = tableNotice?.kind === "table_invitation";
  const participantsNotice =
    pendingTableInvitation ||
    (tableNotice &&
      [
        "table_invitation_accepted",
        "table_invitation_declined",
        "event_booking_confirmed",
        "event_booking_removed",
        "table_booking_removed",
        "table_invitation_revoked",
        "table_seat_assigned",
        "table_seat_waitlisted",
      ].includes(tableNotice.kind));
  const tableTab =
    tableNotice?.kind === "event_results_available"
      ? labels.results
      : participantsNotice
        ? labels.participants
        : labels.details;
  if (input.mode === "table-notice") {
    expect(tableNotice, "Prepared unread Table notification required").toBeTruthy();
    await page.goto("/notifications");
    const row = page.getByRole("article").filter({ hasText: tableNotice?.description ?? "" });
    await row.getByRole("link").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    await expect(
      page.getByRole("tab", { name: new RegExp(`^${tableTab}`), selected: true }),
    ).toBeVisible();
    const anchor = new URL(page.url()).searchParams.get("attention");
    if (
      anchor &&
      (tableNotice?.kind === "table_game_added" ||
        tableNotice?.kind === "event_booking_confirmed" ||
        tableNotice?.kind === "table_seat_assigned" ||
        tableNotice?.kind === "table_seat_waitlisted")
    )
      await expect(
        page.locator(`[id=${JSON.stringify(`attention-${anchor}`)}]`).getByRole("img", {
          name: labels.unread,
        }),
      ).toHaveCount(1);
    if (pendingTableInvitation)
      await expect(page.getByRole("button", { name: labels.accept, exact: true })).toBeVisible();
  } else {
    await page.goto(path);
  }
  const trigger = page.getByRole("button", { name: labels.open, exact: true });
  await expect(trigger).toHaveCount(1);
  await trigger.click();
  const popover = page.getByRole("dialog", { name: labels.open, exact: true });
  await expect(popover).toBeVisible();
  if (input.mode === "query-error") {
    await expect(popover.getByRole("alert")).toBeVisible();
    await page.unroute(endpoint);
    await popover.getByRole("button", { name: labels.retry, exact: true }).click();
  }
  await expect(popover.getByText(input.expectedText, { exact: true })).toHaveCount(1);
  if (before.changes[0]) {
    await expect(popover.getByText(before.changes[0].title, { exact: true }).first()).toBeVisible();
    await expect(
      popover.getByText(before.changes[0].description, { exact: true }).first(),
    ).toBeVisible();
    if (before.changes[0].image?.type === "artwork") {
      const illustrated = popover
        .getByRole("option")
        .filter({ hasText: before.changes[0].description })
        .first();
      await expect(illustrated.locator("img")).toBeVisible();
      await expect
        .poll(() =>
          illustrated.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
  }

  const bounds = await popover.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds?.y).toBeGreaterThanOrEqual(0);
  expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(
    await page.evaluate(() => innerHeight),
  );
  if (input.mode === "overflow")
    await expect
      .poll(() =>
        popover
          .getByTestId("notification-changes-list")
          .evaluate((node) => node.scrollHeight > node.clientHeight),
      )
      .toBe(true);
  const action = popover.getByRole("button", { name: labels.read, exact: true });
  if (input.mode === "empty" || input.mode === "pending") {
    await expect(action).toBeDisabled();
    return;
  }
  const opened = await read<NotificationChangesPage>(page, changesPath);
  expect(opened.changes.map((row) => row.readReference)).toEqual(
    before.changes.map((row) => row.readReference),
  );
  if (input.mode === "read-error") {
    await page.route(endpoint, (route) =>
      route.request().method() === "PATCH" ? route.abort("failed") : route.continue(),
    );
    await action.click();
    await expect(popover.getByRole("alert")).toBeVisible();
    await page.unroute(endpoint);
    await popover.getByRole("button", { name: labels.retry, exact: true }).click();
  } else await action.click();
  await expect
    .poll(
      async () =>
        (await read<NotificationChangesPage>(page, changesPath)).changes.filter(
          (row) => !row.requiresResponse,
        ).length,
    )
    .toBe(0);
  const inboxAfter = await read<NotificationListResponse>(
    page,
    `notifications?limit=50&locale=${input.locale}&kinds=4`,
  );
  for (const id of input.historicalIds)
    expect(inboxAfter.notifications.some((row) => row.id === id)).toBe(true);
  for (const id of input.protectedIds)
    expect(inboxAfter.notifications.find((row) => row.id === id)?.readAt).toBeNull();
  await expect(popover.getByRole("button", { name: labels.read, exact: true })).toBeDisabled();
  if (tableNotice) {
    expect(inboxAfter.notifications.find((row) => row.id === tableNotice.id)?.readAt).toBeTruthy();
    await page.keyboard.press("Escape");
    await expect(
      page
        .getByRole("tab", { name: new RegExp(`^${tableTab}`), selected: true })
        .getByRole("img", { name: labels.needsAttention }),
    ).toHaveCount(0);
    if (pendingTableInvitation)
      await expect(page.getByRole("button", { name: labels.accept, exact: true })).toBeVisible();
  }
});
