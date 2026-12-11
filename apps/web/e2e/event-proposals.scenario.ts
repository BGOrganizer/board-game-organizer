import type {
  EventProposalsResponse,
  PlannedEventResponse,
  PlannedTableResponse,
  ReviewEventProposalResponse,
} from "@board-game-organizer/schemas";
import { eventProposalPayloadSchema, MAX_EVENT_OPTIONS } from "@board-game-organizer/schemas";
import {
  eventDateWall,
  eventLocalToIso,
  eventProposalAuthorRows,
  withProtectionBypass,
} from "@board-game-organizer/shared";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, type Page, test } from "@playwright/test";
import { enterDateTime } from "./date-time";
import { completeMobileNumberIfNeeded } from "./mobile-number";
import { expectDocumentWindowListFits } from "./virtualized-layout";

function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} required for real owned proposal acceptance`);
  return value;
}
if (required("EVENT_PROPOSAL_FIXTURE_ACK") !== "owned-disposable-event-proposals")
  throw new Error(
    "Owned disposable Development fixture required; real writes may remain after failure. No provisioning/reset runs.",
  );
const locale = required("EVENT_PROPOSAL_LOCALE"),
  api = new URL(required("EVENT_PROPOSAL_API_URL"));
// submit-date requires a seated actor, enabled proposals and an empty own date queue.
// Its opt-in input includes mode, eventId, groupId, tableId and dateTime (YYYY-MM-DDTHH:mm).
const input = JSON.parse(required("EVENT_PROPOSAL_INPUT")) as {
  eventId: string;
  groupId: string;
  tableId: string;
} & (
  | { mode: "submit-date"; dateTime: string }
  | {
      mode: "submit-game" | "accept" | "reject";
      gameId: number;
      gameName: string;
      gameQuery?: string;
      proposerName?: string;
      proposerNames?: string[];
      proposalId?: string;
      proposalOffset: number;
    }
);
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
if (
  input.mode !== "submit-date" &&
  input.proposerNames !== undefined &&
  (!Array.isArray(input.proposerNames) ||
    input.proposerNames.length < 2 ||
    input.proposerNames.some((n) => typeof n !== "string" || !n.trim() || n.length > 120))
)
  throw new Error("Exact grouped proposer usernames required");
if (
  !["en", "it"].includes(locale) ||
  ![input.eventId, input.groupId, input.tableId].every((id) => uuid.test(id)) ||
  !["submit-date", "submit-game", "accept", "reject"].includes(input.mode) ||
  (input.mode === "submit-date"
    ? typeof input.dateTime !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.dateTime) ||
      !eventProposalPayloadSchema.safeParse({
        kind: "date",
        day: input.dateTime.slice(0, 10),
        startTime: input.dateTime.slice(11, 16),
      }).success
    : !Number.isSafeInteger(input.gameId) ||
      input.gameId < 1 ||
      !input.gameName ||
      input.gameName.length > 120 ||
      !Number.isInteger(input.proposalOffset) ||
      input.proposalOffset < 0 ||
      input.proposalOffset > 24 ||
      (input.mode === "submit-game"
        ? !input.gameQuery || input.gameQuery.trim().length < 4
        : !input.proposalId || !uuid.test(input.proposalId) || !input.proposerName))
)
  throw new Error(
    "Valid private fixture and an explicit date or source-paged game proposal action required",
  );
for (const url of [api, new URL(required("PLAYWRIGHT_BASE_URL"))])
  if (!["localhost", "127.0.0.1"].includes(url.hostname) && !url.hostname.endsWith(".vercel.app"))
    throw new Error("Local/Preview only, never Production");
if (
  process.env.CLERK_SECRET_KEY?.startsWith("sk_live_") ||
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_live_")
)
  throw new Error("Development Clerk only");
const it = locale === "it",
  labels = {
    own: it ? "Giochi Proposti" : "Proposed games",
    review: it ? "Giochi Proposti" : "Proposed games",
    add: it ? "Scegli un gioco" : "Choose a game",
    back: it ? "Indietro" : "Back",
    choose: it ? "Scegli un gioco" : "Choose a game",
    search: it ? "Cerca giochi da tavolo" : "Search board games",
    select: it ? "Seleziona" : "Select",
    cancel: it ? "Annulla" : "Cancel",
    send: it ? "Invia proposta" : "Send proposal",
    next: it ? "Avanti" : "Next",
    page: it ? "Pagina" : "Page",
    pending: it ? "In attesa" : "Pending",
    action: input.mode === "accept" ? (it ? "Accetta" : "Accept") : it ? "Rifiuta" : "Reject",
    reviewAction: it ? "Valuta proposta" : "Review proposal",
    unread: it ? "Novità non lette" : "Unread updates",
    updates: it ? "Aggiornamenti" : "New changes",
    newGameNotice: it ? "Nuovo gioco proposto" : "New game proposed",
    result:
      input.mode === "accept" ? (it ? "Accettato" : "Accepted") : it ? "Rifiutata" : "Rejected",
  };
async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(
    async (url) => {
      const token = await (
        window as unknown as { Clerk?: { session?: { getToken(): Promise<string | null> } } }
      ).Clerk?.session?.getToken();
      if (!token) throw new Error("Authenticated owned fixture required");
      const result = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!result.ok) throw new Error(`Fixture read failed: ${result.status}`);
      return result.json();
    },
    withProtectionBypass(
      `${api.href.replace(/\/$/, "")}/api/${path}`,
      process.env.VERCEL_PROTECTION_BYPASS,
    ),
  );
}
test("detail proposal sections follow each category opt-in", async ({ page }) => {
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: required("E2E_EMAIL") });
  await page.goto("/");
  await completeMobileNumberIfNeeded(page);
  const event = await read<PlannedEventResponse>(page, `events/${input.eventId}`);
  const table = await read<PlannedTableResponse>(
    page,
    `events/${input.eventId}/tables/${input.tableId}`,
  );
  expect(event.groupType).toBe("PRIVATE");
  expect(event.readOnly).not.toBe(true);
  await page.goto(`/events/${input.eventId}`);
  await expect(page.getByText(event.name, { exact: true }).first()).toBeVisible();
  for (const [enabled, name] of [
    [event.allowParticipantDates, it ? "Date/Orari Proposti" : "Proposed dates/times"],
    [event.allowParticipantLocations, it ? "Luoghi Proposti" : "Proposed locations"],
  ] as const) {
    const section = page.getByRole("region", { name, exact: true });
    if (enabled === true) await expect(section).toBeVisible();
    else await expect(section).toBeHidden();
  }
  await page.goto(`/events/${input.eventId}/tables/${input.tableId}`);
  await expect(
    page.getByText(`${it ? "Tavolo" : "Table"} #${table.order + 1}`, { exact: true }).first(),
  ).toBeVisible();
  const games = page.getByRole("region", { name: labels.own, exact: true });
  if (table.allowParticipantGames === true) await expect(games).toBeVisible();
  else await expect(games).toBeHidden();
  const previousUrl = page.url();
  const proposalWrites: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/proposals(?:\?|$)/.test(request.url()))
      proposalWrites.push(request.url());
  });
  await page.goto(`/events/${input.eventId}/proposals/new?kind=date`);
  const back = page.getByRole("button", { name: labels.back, exact: true });
  await expect(back).toBeVisible();
  await expect(back).toHaveText("");
  await expect(back.locator("svg")).toHaveAttribute("aria-hidden", "true");
  await back.click();
  await expect(page).toHaveURL(previousUrl);
  expect(proposalWrites).toEqual([]);
});

test("real private proposal or current-manager decision; cancel writes nothing", async ({
  page,
}) => {
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: required("E2E_EMAIL") });
  await page.goto("/");
  await completeMobileNumberIfNeeded(page);
  const event = await read<PlannedEventResponse>(page, `events/${input.eventId}`),
    table = await read<PlannedTableResponse>(
      page,
      `events/${input.eventId}/tables/${input.tableId}`,
    );
  if (input.mode === "submit-date") {
    const { dateTime } = input;
    if (
      event.groupId !== input.groupId ||
      event.groupType !== "PRIVATE" ||
      event.status !== "PLANNING" ||
      event.readOnly ||
      event.canManage ||
      event.role === "admin" ||
      !event.canProposeDates ||
      event.dates.length >= MAX_EVENT_OPTIONS ||
      event.dates.some((date) => eventDateWall(event, date) === dateTime) ||
      table.eventId !== input.eventId ||
      table.myRegistration?.status !== "ACCEPTED" ||
      table.myPosition !== "SEATED" ||
      Date.parse(eventLocalToIso(dateTime, event.timeZone)) <= Date.now()
    )
      throw new Error(
        "Owned private planning date fixture with a seated actor, enabled date proposals and a new valid future wall time required",
      );
    const base = `events/${input.eventId}/proposals?kind=date&mode=mine&limit=5`;
    const before = await read<EventProposalsResponse>(page, base);
    if (before.items.length || before.nextCursor)
      throw new Error("Empty own date queue required for disposable submit-date fixture");
    const writes: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.host === api.host &&
        url.pathname.startsWith(`/api/events/${input.eventId}/proposals`) &&
        request.method() !== "GET" &&
        request.method() !== "OPTIONS"
      )
        writes.push(`${request.method()} ${url.pathname}`);
    });
    await page.goto(`/events/${input.eventId}`);
    const region = page.getByRole("region", {
      name: it ? "Date/Orari Proposti" : "Proposed dates/times",
      exact: true,
    });
    const field = region.getByRole("group", {
      name: it ? "Data e orario" : "Date and time",
      exact: true,
    });
    await enterDateTime(field, dateTime);
    await field
      .getByRole("button", {
        name: it ? "Scegli data e ora" : "Choose date and time",
        exact: true,
      })
      .click();
    const picker = page.getByRole("dialog", {
      name: it ? "Scegli data e ora" : "Choose date and time",
      exact: true,
    });
    await enterDateTime(
      picker.getByRole("group", { name: it ? "Ora" : "Time", exact: true }),
      dateTime.slice(11, 16),
    );
    expect(writes).toEqual([]);
    const posted = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/events/${input.eventId}/proposals` &&
        response.request().method() === "POST",
    );
    await picker.getByRole("button", { name: it ? "Fine" : "Done", exact: true }).click();
    const response = await posted;
    expect(response.status()).toBe(201);
    const created = (await response.json()) as EventProposalsResponse["items"][number];
    expect(created.payload).toEqual({
      kind: "date",
      day: dateTime.slice(0, 10),
      startTime: dateTime.slice(11, 16),
    });
    expect(created.status).toBe("PENDING");
    await expect(picker).toHaveCount(0);
    await expect(region.getByTestId(`event-proposal-${created.id}`)).toBeVisible();
    await expect(
      region.getByRole("button", { name: it ? "Aggiungi data" : "Add date", exact: true }),
    ).toBeDisabled();
    expect((await read<EventProposalsResponse>(page, base)).items).toEqual([
      expect.objectContaining({ id: created.id, payload: created.payload, status: "PENDING" }),
    ]);
    expect((await read<PlannedEventResponse>(page, `events/${input.eventId}`)).dates).toEqual(
      event.dates,
    );
    expect(writes).toEqual([`POST /api/events/${input.eventId}/proposals`]);
    return;
  }
  const gameInput = input;
  if (
    event.groupId !== input.groupId ||
    event.groupType !== "PRIVATE" ||
    event.status !== "PLANNING" ||
    table.allowParticipantGames !== true ||
    table.eventId !== input.eventId ||
    table.games.some((g) => g.gameId === gameInput.gameId)
  )
    throw new Error(
      "Private planning Event with enabled game proposals and an unselected candidate required",
    );
  const base = `events/${input.eventId}/proposals?kind=game&tableId=${input.tableId}`;
  const writes: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (
      u.host === api.host &&
      u.pathname.startsWith(`/api/events/${input.eventId}/proposals`) &&
      r.method() !== "GET" &&
      r.method() !== "OPTIONS"
    )
      writes.push(r.method() + " " + u.pathname);
  });
  await page.goto(`/events/${input.eventId}/tables/${input.tableId}`);
  if (input.mode === "submit-game") {
    if (
      event.canManage ||
      table.myRegistration?.status !== "ACCEPTED" ||
      table.myPosition !== "SEATED" ||
      !table.canProposeGames
    )
      throw new Error(
        "Ordinary genuinely seated actor and enabled own-Table game proposals required",
      );
    const before = await read<EventProposalsResponse>(page, base + "&mode=mine&limit=5");
    if (before.items.length || before.nextCursor)
      throw new Error("Empty own queue required for disposable submit fixture");
    const region = page.getByRole("region", { name: labels.own, exact: true });
    const openPicker = async () => {
      await region.getByRole("button", { name: labels.add, exact: true }).click();
      const search = page.getByPlaceholder(labels.search, { exact: true });
      await search.fill(gameInput.gameQuery!);
      await expect(
        page.getByRole("button", { name: `${labels.select}: ${gameInput.gameName}`, exact: true }),
      ).toBeVisible();
      await expect(search).toBeFocused();
      await expectDocumentWindowListFits(page.locator('[data-testid="document-window-list"]'));
      await expect(page.getByRole("button", { name: labels.send, exact: true })).toHaveCount(0);
    };
    await openPicker();
    const search = page.getByPlaceholder(labels.search, { exact: true });
    const sort = page.getByRole("button", { name: it ? "Ordina per Nome" : "Sort by Name" });
    const back = page.getByRole("button", { name: labels.back, exact: true });
    await expect(sort).toBeVisible();
    await back.click();
    await expect(search).toBeEmpty();
    await expect(sort).toBeVisible();
    await back.click();
    await expect(search).toHaveCount(0);
    expect(writes).toEqual([]);
    expect((await read<EventProposalsResponse>(page, base + "&mode=mine&limit=5")).items).toEqual(
      [],
    );
    await openPicker();
    expect(writes).toEqual([]);
    const posted = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === `/api/events/${input.eventId}/proposals` &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: `${labels.select}: ${gameInput.gameName}`, exact: true })
      .click();
    const response = await posted;
    expect(response.status()).toBe(201);
    const created = (await response.json()) as EventProposalsResponse["items"][number];
    expect(created.payload).toEqual({
      kind: "game",
      tableId: input.tableId,
      gameId: gameInput.gameId,
    });
    expect(created.status).toBe("PENDING");
    await page.goto(`/events/${input.eventId}/tables/${input.tableId}`);
    const savedRow = page.getByTestId(`event-proposal-${created.id}`);
    await expect(savedRow).toContainText(gameInput.gameName);
    await expect(savedRow.getByText(labels.pending, { exact: true })).toHaveCount(0);
    expect(
      (await read<PlannedTableResponse>(page, `events/${input.eventId}/tables/${input.tableId}`))
        .games,
    ).toEqual(table.games);
    expect(writes).toHaveLength(1);
    await region.getByRole("button", { name: labels.add, exact: true }).click();
    const searched = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/bgg/picker" &&
        new URL(r.url()).searchParams.get("query") === gameInput.gameQuery!.trim(),
    );
    await page.getByPlaceholder(labels.search, { exact: true }).fill(gameInput.gameQuery!);
    const searchResponse = await searched;
    expect(searchResponse.status()).toBe(200);
    expect(
      (await searchResponse.json()).items.some((g: { id: number }) => g.id === gameInput.gameId),
    ).toBe(false);
    await expect(
      page.getByRole("button", { name: `${labels.select}: ${gameInput.gameName}`, exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: labels.back, exact: true }).click();
  } else {
    if (!event.canManage)
      throw new Error("Current manager required, historical authorship is insufficient");
    const candidates = await read<EventProposalsResponse>(page, base + "&mode=review&limit=25"),
      target = candidates.items[gameInput.proposalOffset];
    if (
      target?.id !== gameInput.proposalId ||
      target.status !== "PENDING" ||
      target.authorName !== gameInput.proposerName ||
      target.label !== gameInput.gameName
    )
      throw new Error("Declared pending target at exact source offset required");
    const authors = eventProposalAuthorRows(target).map((author) => author.label);
    if (gameInput.proposerNames) expect(authors).toEqual(gameInput.proposerNames);
    const pending = target.gameSuggestions?.filter((p) => p.status === "PENDING") ?? [target];
    const region = page.getByRole("region", { name: labels.review, exact: true });
    for (let n = 0; n < Math.floor(gameInput.proposalOffset / 5); n++) {
      await region.getByRole("button", { name: labels.next, exact: true }).click();
      await expect(region.getByText(`${labels.page} ${n + 2}`, { exact: true })).toBeVisible();
    }
    const action = region.getByRole("button", {
      name: `${labels.reviewAction}: ${gameInput.gameName}`,
      exact: true,
    });
    await expect(action).toBeVisible();
    const pendingRow = region.getByTestId(`event-proposal-${target.id}`);
    const marker = pendingRow.getByRole("img", { name: labels.unread, exact: true });
    await expect(marker).toBeVisible();
    await page.getByRole("button", { name: labels.updates, exact: true }).click();
    const bell = page.getByRole("dialog", { name: labels.updates, exact: true });
    await expect(bell.getByText(labels.newGameNotice, { exact: true })).toBeVisible();
    await expect(marker).toHaveCount(1);
    await bell.getByTestId("notification-changes-read").click();
    await expect(bell.getByText(labels.newGameNotice, { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(marker).toHaveCount(0);
    await expect(action).toBeEnabled();
    await expect(action).toHaveClass(/button--primary/);
    await expect(action).toHaveClass(/button--sm/);
    await expect(action).toHaveClass(/rounded-full/);
    const shape = await action.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        radius: Number.parseFloat(getComputedStyle(button).borderRadius),
      };
    });
    expect(shape.width).toBeCloseTo(shape.height, 0);
    expect(shape.radius).toBeGreaterThanOrEqual(shape.height / 2);
    await action.click();
    for (const [index, author] of authors.entries()) {
      if (index > 0 && index % 8 === 0)
        await page
          .getByRole("dialog")
          .getByRole("button", { name: it ? "Carica altro" : "Load more", exact: true })
          .click();
      await expect(page.getByRole("dialog").getByText(author, { exact: true })).toBeVisible();
    }
    await page
      .getByRole("dialog")
      .getByRole("button", { name: labels.cancel, exact: true })
      .click();
    expect(writes).toEqual([]);
    await action.click();
    const posted = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname ===
          `/api/events/${input.eventId}/proposals/${gameInput.proposalId}` &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: labels.action, exact: true })
      .click();
    expect((await posted).status()).toBe(200);
    const proposalRow = page.getByTestId(`event-proposal-${gameInput.proposalId}`);
    if (input.mode === "accept") await expect(proposalRow).toHaveCount(0);
    else await expect(proposalRow.getByRole("status")).toHaveText(labels.result);
    const receipt = await read<ReviewEventProposalResponse>(
      page,
      `events/${input.eventId}/proposals/${gameInput.proposalId}`,
    );
    expect(receipt.proposal.status).toBe(input.mode === "accept" ? "ACCEPTED" : "REJECTED");
    expect(receipt.proposals?.map((p) => p.id).sort()).toEqual(pending.map((p) => p.id).sort());
    expect(receipt.proposals?.every((p) => p.status === receipt.proposal.status)).toBe(true);
    const after = await read<PlannedTableResponse>(
      page,
      `events/${input.eventId}/tables/${input.tableId}`,
    );
    expect(after.games.some((g) => g.gameId === gameInput.gameId)).toBe(input.mode === "accept");
    expect(after.myRegistration?.gameVotes).toEqual(table.myRegistration?.gameVotes);
    expect(writes).toHaveLength(1);
  }
});
