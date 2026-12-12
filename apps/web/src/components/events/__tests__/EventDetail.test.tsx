import {
  type NotificationAttentionTarget,
  notificationItemId,
  type PlannedEventResponse,
  type PlannedTableResponse,
} from "@board-game-organizer/schemas";
import { eventRecordKeys, eventSocialAccessQueryKey } from "@board-game-organizer/shared";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EventPage from "@/app/(tabs)/events/[eventId]/page";
import { installBrowserIntersections } from "@/test-fixtures/browserIntersections";
import { eventId, groupRecord, plannedEvent, plannedTable } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { messages as italian } from "../../../../../../messages/it.js";
import { EventDetail } from "../EventDetail";

const mocks = vi.hoisted(() => ({
  feedback: { onOptimisticUpdate: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() },
}));
vi.mock("@/lib/useCommunityApi", () => ({
  useCommunityApi: () => ({
    apiUrl: "https://api.test",
    userId: "owner",
    getToken: async () => "fresh",
    feedback: mocks.feedback,
  }),
}));
let event: PlannedEventResponse,
  tables: PlannedTableResponse[],
  fail = false,
  failWrite = false,
  fetcher: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
function multipleSchedule() {
  const alternative = "99999999-9999-4999-8999-999999999999";
  event = {
    ...event,
    groupType: "PRIVATE",
    dates:
      event.dates.length > 1
        ? event.dates
        : [...event.dates, { id: alternative, day: "2030-06-05" }],
    locations:
      event.locations.length > 1
        ? event.locations
        : [
            ...event.locations,
            { ...event.locations[0], id: alternative, name: "Alternative venue" },
          ],
  };
}
function mount(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
  locale: "en" | "it" = "en",
  content = <EventDetail eventId={eventId} />,
) {
  renderWithI18n(
    <QueryClientProvider client={client}>
      {locale === "it" ? (
        <I18nProvider i18n={setupI18n({ locale, messages: { it: italian } })}>
          <EventDetail eventId={eventId} />
        </I18nProvider>
      ) : (
        content
      )}
    </QueryClientProvider>,
  );
  return client;
}
it("introduces the event sections and places its group after the schedule", async () => {
  event = {
    ...event,
    groupId: groupRecord.id,
    groupName: groupRecord.name,
    planningMode: "MANUAL",
    playerPreference: "BEST",
    allowBestReduction: true,
  };
  mount();
  const dates = await screen.findByRole("heading", { name: "Dates and times" });
  const locations = screen.getByRole("heading", { name: "Locations" });
  const group = screen.getByRole("heading", { name: "Group" });
  expect(dates.compareDocumentPosition(locations) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(locations.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  for (const [tab, label, help] of [
    [
      "Details",
      "Event details help",
      "To join the event, open Tables, choose a table and sign up.",
    ],
    [
      "Participants",
      "Event participants help",
      "Players with a seat or a waiting-list place at one or more event tables appear here.",
    ],
    ["Tables", "Event tables help", "To take part in the event, register for at least one table."],
  ]) {
    fireEvent.click(screen.getByRole("tab", { name: tab }));
    expect(screen.getByRole("heading", { name: tab })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: label }));
    const popover = await screen.findByRole("dialog");
    expect(within(popover).getByText(help)).toBeVisible();
    if (tab === "Details") {
      expect(within(popover).getByText("Manual")).toBeVisible();
      expect(within(popover).getByText("BGG Best")).toBeVisible();
      expect(popover.textContent).not.toContain("may seat fewer players");
    } else {
      expect(within(popover).queryByText("Settings")).toBeNull();
    }
    fireEvent.keyDown(popover, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
});

it("filters authorized event tables by title and keeps ordering available in header search", async () => {
  tables = [
    { ...plannedTable, id: "first", order: 0, seatedCount: 3 },
    { ...plannedTable, id: "second", order: 1, seatedCount: 1 },
  ];
  mount();
  fireEvent.click(await screen.findByRole("tab", { name: "Tables" }));
  const filter = screen.getByRole("searchbox", { name: "Filter" });
  const sort = screen.getByRole("button", { name: "Sort by Name" });
  expect(screen.getByRole("button", { name: "Event tables help" })).toBeVisible();
  fireEvent.focus(filter);
  expect(screen.queryByRole("button", { name: "Event tables help" })).toBeNull();
  fireEvent.click(sort);
  expect(await screen.findByRole("menuitemradio", { name: "Name" })).toBeVisible();
  expect(screen.queryByRole("menuitemradio", { name: "Date" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Number of players" }));
  expect(await screen.findByRole("button", { name: "Sort by Number of players" })).toBeVisible();
  const sorted = await screen.findAllByRole("link", { name: /^Open table:/ });
  expect(sorted.map((link) => link.getAttribute("aria-label"))).toEqual([
    "Open table: Table #2",
    "Open table: Table #1",
  ]);
  fireEvent.change(filter, { target: { value: "2" } });
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Open table: Table #1" })).toBeNull(),
  );
  fireEvent.click(screen.getByRole("button", { name: /^Back$/ }));
  expect(filter).toHaveValue("");
  expect(screen.getByRole("button", { name: "Sort by Number of players" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "Open table: Table #1" })).toBeVisible();
});

it("explains final eligibility in the Italian sections of a shared event", async () => {
  event = { ...event, status: "TERMINATED", readOnly: true, sharedResultsOnly: true };
  mount(undefined, "it");
  fireEvent.click(await screen.findByRole("button", { name: "Aiuto sui dettagli dell’evento" }));
  const popover = await screen.findByRole("dialog");
  expect(
    within(popover).getByText(
      "Partecipa solo chi ha un posto confermato a un tavolo che ha raggiunto il minimo di giocatori e soddisfatto le condizioni dell’evento.",
    ),
  ).toBeVisible();
  expect(within(popover).queryByText("Impostazioni")).toBeNull();
});

it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])("shows help only for multiple dates=%s and locations=%s", async (dates, locations) => {
  multipleSchedule();
  if (!dates) event = { ...event, dates: event.dates.slice(0, 1) };
  if (!locations) event = { ...event, locations: event.locations.slice(0, 1) };
  mount();
  await screen.findByRole("heading", { name: "Dates and times" });
  expect(screen.getByRole("heading", { name: "Details" })).toBeVisible();
  for (const [label, multiple] of [
    ["Dates and times", dates],
    ["Locations", locations],
  ] as const) {
    const help = screen.queryByRole("button", { name: `${label}: Voting legend` });
    if (!multiple) expect(help).toBeNull();
    else {
      expect(help).not.toBeNull();
      fireEvent.click(help as HTMLElement);
      const popover = await screen.findByRole("dialog");
      expect(
        within(popover).getByText(
          'Choose at least one "Yes" or "If needed" option in this category.',
        ),
      ).not.toBeNull();
      expect(
        within(popover).getByText(
          "You can vote only if you are an accepted participant in at least one table in the event.",
        ),
      ).not.toBeNull();
      fireEvent.keyDown(popover, { key: "Escape", code: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  }
});
it.each([
  { dates: true, locations: false, category: "Dates and times" },
  { dates: false, locations: true, category: "Locations" },
  { dates: true, locations: true, category: "Dates, times and locations" },
  { dates: false, locations: false, category: null },
])(
  "describes only applicable Event Details voting and proposals ($dates, $locations)",
  async ({ dates, locations, category }) => {
    multipleSchedule();
    event = {
      ...event,
      dates: dates ? event.dates : event.dates.slice(0, 1),
      locations: locations ? event.locations : event.locations.slice(0, 1),
      allowParticipantDates: dates,
      allowParticipantLocations: locations,
    };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Event details help" }));
    const help = within(await screen.findByRole("dialog"));
    if (category) expect(help.getByText(category)).toBeVisible();
    expect(
      Boolean(
        help.queryByText(
          "You can vote only if you are an accepted participant in at least one table in the event.",
        ),
      ),
    ).toBe(Boolean(category));
    expect(Boolean(help.queryByText(/can propose other dates and times/))).toBe(dates);
    expect(Boolean(help.queryByText(/can propose other locations/))).toBe(locations);
  },
);

it("hides voting help after confirmation when only the final date and location remain", async () => {
  multipleSchedule();
  event = {
    ...event,
    status: "CONFIRMED",
    confirmed: {
      dateId: event.dates[0].id,
      locationId: event.locations[0].id,
      at: event.createdAt,
    },
  };
  mount();
  await screen.findByRole("heading", { name: "Dates and times" });
  expect(screen.queryByRole("button", { name: /Voting legend/ })).toBeNull();
  expect(
    within(screen.getByRole("region", { name: "Dates and times" })).getAllByRole("listitem"),
  ).toHaveLength(1);
  expect(
    within(screen.getByRole("region", { name: "Locations" })).getAllByRole("listitem"),
  ).toHaveLength(1);
});
it("renders the category and concise voting rules in Italian without field guides", async () => {
  multipleSchedule();
  mount(new QueryClient({ defaultOptions: { queries: { retry: false } } }), "it");
  fireEvent.click(await screen.findByRole("button", { name: "Date e Orari: Legenda voti" }));
  const popover = screen.getByRole("dialog");
  expect(
    within(popover).getByText(
      "Puoi votare solo se partecipi ad almeno un tavolo dell'evento con iscrizione accettata.",
    ),
  ).not.toBeNull();
  expect(
    within(popover).getByText(
      'Scegli almeno un\'opzione "Sì" o "Se necessario" in questa categoria.',
    ),
  ).not.toBeNull();
  expect(screen.queryByText("Guida al campo")).toBeNull();
});
beforeEach(() => {
  installBrowserIntersections();
  // Browser measurement only: preserve real RAC row/layout ownership within a
  // finite notification list viewport, including its dynamic overlay limit.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches('[role="listbox"]') ? 320 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches('[role="listbox"]')
      ? Math.min(320, Number.parseFloat(this.style.maxHeight) || 320)
      : 0;
  });
  vi.clearAllMocks();
  event = { ...plannedEvent };
  tables = [{ ...plannedTable }];
  fail = false;
  failWrite = false;
  fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (fail) return new Response("{}", { status: 503 });
    if (url.includes("/proposals?"))
      return Response.json({
        eventId: event.id,
        groupId: event.groupId,
        eventVersion: event.version,
        mode: new URL(url).searchParams.get("mode") === "review" ? "review" : "mine",
        items: [],
        nextCursor: null,
      });
    if (url.includes("/participants?"))
      return Response.json({
        items: [],
        nextCursor: null,
        eventVersion: event.version,
        groupId: event.groupId,
        status: event.status,
      });
    if (url.includes("/groups/"))
      return Response.json({
        ...groupRecord,
        id: new URL(url).pathname.split("/").at(-1),
        name: event.groupName ?? groupRecord.name,
      });
    if (init?.method === "PATCH") {
      if (failWrite) return new Response('{"error":"EVENT_CHANGED"}', { status: 409 });
      const input = JSON.parse(String(init.body));
      if (url.endsWith("/state")) {
        event = {
          ...event,
          status: input.action === "confirm" ? "CONFIRMED" : "PLANNING",
          version: event.version + 1,
          canConfirm: false,
          canEdit: false,
          canReplan: true,
        };
      } else if (url.endsWith("/votes")) {
        const field = input.kind === "location" ? "locationVotes" : "dateVotes";
        event = {
          ...event,
          myVotes: {
            dateVotes: { ...event.myVotes?.dateVotes },
            locationVotes: { ...event.myVotes?.locationVotes },
            [field]: { ...event.myVotes?.[field], [input.optionId]: input.vote },
          },
        };
      }
      return new Response(JSON.stringify(event));
    }
    return new Response(
      JSON.stringify(url.includes("/tables?") ? { items: tables, nextCursor: null } : event),
    );
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each([false, true])(
  "shows chat and the Wall from the newest own list while detail and unread access are pending (cached detail: %s)",
  async (warmDetail) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const owner = { apiUrl: "https://api.test", userId: "owner", getToken: async () => "fresh" };
    const detailKey = eventRecordKeys.detail(owner, eventId);
    const accessKey = eventSocialAccessQueryKey(owner, eventId);
    const denied = {
      canChat: false,
      canReadWall: false,
      canPost: false,
      photoUploadsAvailable: false,
    };
    const approved = { ...denied, canChat: true, canReadWall: true };
    const previous = { ...plannedEvent, socialAccess: denied };
    event = {
      ...previous,
      status: "CONFIRMED",
      version: previous.version + 1,
      socialAccess: approved,
      confirmed: {
        dateId: previous.dates[0].id,
        locationId: previous.locations[0].id,
        at: "2030-06-02T12:00:00Z",
      },
    };
    const timestamp = Date.now();
    const list = (record: PlannedEventResponse) => ({
      pages: [{ items: [record], nextCursor: null }],
      pageParams: [""],
    });
    client.setQueryData(eventRecordKeys.list(owner, { query: "Friday" }), list(previous), {
      updatedAt: timestamp - 1,
    });
    client.setQueryData(eventRecordKeys.list(owner), list(event), { updatedAt: timestamp - 2 });
    client.setQueryData(
      eventRecordKeys.list({ ...owner, userId: "someone-else" }),
      list({ ...previous, version: event.version + 1 }),
      { updatedAt: timestamp },
    );
    if (warmDetail) client.setQueryData(detailKey, previous, { updatedAt: timestamp - 3 });
    client.setQueryData(accessKey, { ...denied, unreadChat: false }, { updatedAt: timestamp - 3 });

    const detail = Promise.withResolvers<Response>();
    const unread = Promise.withResolvers<Response>();
    const fallback = fetcher.getMockImplementation();
    if (!fallback) throw new Error("Missing event fetch fixture");
    fetcher.mockImplementation((url, init) => {
      const { pathname } = new URL(url);
      if (pathname === `/api/events/${eventId}`) return detail.promise;
      if (pathname === `/api/events/${eventId}/social`) return unread.promise;
      return fallback(url, init);
    });
    mount(client);
    expect(screen.getByRole("button", { name: "Event chat" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "Wall" })).toBeVisible();
    expect(client.getQueryState(detailKey)?.fetchStatus).toBe("fetching");
    expect(client.getQueryData(detailKey)).toEqual(warmDetail ? previous : undefined);
    expect(client.getQueryState(accessKey)?.fetchStatus).toBe("fetching");

    await act(() => detail.resolve(Response.json(event)));
    await act(() => unread.resolve(Response.json({ ...approved, unreadChat: true })));
    expect(
      await screen.findByRole("button", { name: "Event chat, unread messages" }),
    ).toBeVisible();
    client.clear();
  },
);

it("requests Event notification copy in Italian", async () => {
  const client = mount(undefined, "it");
  await screen.findByRole("heading", { name: event.name });
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url]) =>
          url.includes("/notifications/changes") &&
          new URL(url).searchParams.get("locale") === "it",
      ),
    ).toBe(true),
  );
  client.clear();
});
it("renders a public observer without administration, voting or implicit enrollment even when an old administrator identity remains", async () => {
  event = {
    ...event,
    readOnly: true,
    role: "viewer",
    groupType: "PUBLIC",
    visibility: "PUBLIC",
    canEdit: false,
    canRegister: true,
    canInvite: false,
    canVote: false,
    canConfirm: false,
    canReplan: false,
    canFinalize: false,
  };
  tables = tables.map((table) => ({
    ...table,
    readOnly: true,
    canRegister: true,
    canInvite: false,
    canRespond: false,
    canLeave: false,
  }));
  const client = mount();
  await screen.findByText("Public event. Group membership is not required to participate.");
  expect(screen.queryByRole("button", { name: "Confirm event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete event" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  expect(
    fetcher.mock.calls
      .filter(([url]) => url.includes("/events/"))
      .every(([, init]) => !init?.method || init.method === "GET"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "Participants" }));
  expect(
    screen.getByText("Public event. Group membership is not required to participate."),
  ).toBeTruthy();
  expect(fetcher.mock.calls.some(([url]) => url.includes("/participants"))).toBe(false);
  client.clear();
});
it("limits a preserved personal snapshot to its read-only details without Group or participant destinations", async () => {
  event = {
    ...event,
    status: "CONFIRMED",
    personalAccessOnly: true,
    readOnly: true,
    role: "participant",
    groupId: null,
    groupName: null,
    groupType: null,
    canManage: false,
    canEdit: false,
    canRegister: false,
    canInvite: false,
    canVote: false,
    canConfirm: false,
    canReplan: false,
    canFinalize: false,
  };
  tables = [];
  const client = mount();
  expect(
    await screen.findByText("Personal access to your table. Group details are hidden."),
  ).toBeTruthy();
  expect(screen.queryByRole("tab", { name: "Participants" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete event" })).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url.includes("/groups/"))).toBe(false);
  expect(fetcher.mock.calls.some(([url]) => url.includes("/participants"))).toBe(false);
  expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  client.clear();
});
it("hides Group/Participants/admin destinations for shared final results and resets a no-longer-authorized selected tab", async () => {
  const client = mount();
  await screen.findByRole("tab", { name: "Participants" });
  fireEvent.click(screen.getByRole("tab", { name: "Participants" }));
  await act(async () => {
    event = {
      ...event,
      status: "TERMINATED",
      sharedResultsOnly: true,
      readOnly: true,
      role: "viewer",
      groupId: null,
      groupName: null,
      groupType: null,
      canManage: false,
      canEdit: false,
      canRegister: false,
      canInvite: false,
      canConfirm: false,
      canFinalize: false,
    };
    client.setQueryData(
      eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      event,
    );
  });
  expect(
    await screen.findByText("Shared finalized results. Group details are hidden."),
  ).toBeTruthy();
  expect(screen.queryByRole("tab", { name: "Participants" })).toBeNull();
  expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Finalize event" })).toBeNull();
  client.clear();
});
it("opens the participant tab without inventing owner attendance and keeps editing only on Details", async () => {
  const client = mount();
  await screen.findByRole("link", { name: "Edit event" });
  fireEvent.click(screen.getByRole("tab", { name: "Participants" }));
  await screen.findByText("No participants yet");
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url.includes("/participants?"))).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "Details" }));
  expect(screen.getByRole("link", { name: "Edit event" })).toBeTruthy();
  client.clear();
});
it("opens Tables from an Event notice and marks only its added Table card", async () => {
  tables = [
    plannedTable,
    { ...plannedTable, id: "99999999-9999-4999-8999-999999999999", order: 1 },
  ];
  const itemId = notificationItemId(eventId, "table", plannedTable.id);
  const original = fetcher.getMockImplementation();
  if (!original) throw new Error("Missing adapter");
  fetcher.mockImplementation(async (input, init) => {
    const url = new URL(input);
    const asOf = "2030-01-01T00:00:00.000Z";
    if (url.pathname === "/api/notifications/changes")
      return Response.json({
        asOf,
        changes: [],
        nextCursor: null,
        tabCounts: { details: 0, members: 0, participants: 0, tables: 1 },
      });
    if (url.pathname === "/api/notifications/attention") {
      const targets: NotificationAttentionTarget[] = JSON.parse(
        url.searchParams.get("targets") ?? "[]",
      );
      const sections = { connections: 0, requests: 0, search: 0 };
      return Response.json({
        asOf,
        unreadCount: 1,
        summary: { tables: 0, events: 1, groups: 0, contacts: 0, sections },
        targets: targets.map((target) => {
          const count = Number(target.kind === "item" && target.id === itemId);
          return { target, count, direct: count, events: 0, sections };
        }),
      });
    }
    return original(input, init);
  });
  const client = mount(
    undefined,
    "en",
    await EventPage({
      params: Promise.resolve({ eventId }),
      searchParams: Promise.resolve({ tab: "tables", attention: itemId }),
    }),
  );
  const selected = await screen.findByRole("tab", { name: /Tables/, selected: true });
  expect(await within(selected).findByRole("img", { name: "Needs attention" })).toBeVisible();
  const added = await screen.findByRole("link", { name: "Open table: Table #1" });
  await waitFor(() => expect(added).toHaveAttribute("aria-description", "Unread updates"));
  expect(added.closest('[id^="attention-"]')?.id).toBe(`attention-${itemId}`);
  const existing = screen.getByRole("link", { name: "Open table: Table #2" });
  expect(existing).not.toHaveAttribute("aria-description");
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  client.clear();
});
it("does not retain forbidden cached Table cards or submit their IDs for attention counts", async () => {
  const original = fetcher.getMockImplementation();
  if (!original) throw new Error("Missing adapter");
  let denied = false;
  fetcher.mockImplementation(async (url: string, init?: RequestInit) =>
    denied && url.includes("/tables?")
      ? Promise.resolve(Response.json({ error: "Forbidden" }, { status: 403 }))
      : original(url, init),
  );
  const client = mount();
  fireEvent.click(await screen.findByRole("tab", { name: "Tables" }));
  await screen.findByRole("link", { name: "Open table: Table #1" });
  denied = true;
  await act(async () => {
    await client.refetchQueries({
      queryKey: eventRecordKeys.tables({ apiUrl: "https://api.test", userId: "owner" }, eventId),
    });
  });
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Open table: Table #1" })).toBeNull(),
  );
  expect(screen.getByText("Could not load tables")).toBeTruthy();
  client.clear();
});
it.each([true, false])(
  "closes manual confirmation and announces intent before HTTP without inventing frozen state: committed=%s",
  async (committed) => {
    event = {
      ...event,
      canConfirm: true,
      participantCount: 2,
      agreement: {
        agreed: true,
        dateId: event.dates[0].id,
        locationId: event.locations[0].id,
        tables: [{ tableId: plannedTable.id, gameId: 1, participantIds: ["first", "second"] }],
        reasons: [],
      },
    };
    let finish: ((response: Response) => void) | undefined;
    const original = fetcher.getMockImplementation();
    if (!original) throw new Error("Missing read adapter");
    fetcher.mockImplementation(async (url: string, init?: RequestInit) =>
      url.endsWith("/state") && init?.method === "PATCH"
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : original(url, init),
    );
    const client = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm event" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(finish).toBeDefined());
    expect(mocks.feedback.onOptimisticUpdate).toHaveBeenCalledWith("confirm_event");
    const key = eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId);
    expect(client.getQueryData(key)).toMatchObject({ status: "PLANNING", canConfirm: false });
    expect(screen.queryByRole("link", { name: "Register results" })).toBeNull();
    const respond = finish;
    if (!respond) throw new Error("Missing held confirmation");
    if (committed) {
      event = {
        ...event,
        status: "CONFIRMED",
        version: event.version + 1,
        canConfirm: false,
        canReplan: true,
      };
      await act(async () => respond(Response.json(event)));
      await waitFor(() =>
        expect(client.getQueryData(key)).toMatchObject({ status: "CONFIRMED", version: 2 }),
      );
    } else {
      await act(async () => respond(Response.json({ error: "EVENT_CHANGED" }, { status: 409 })));
      await waitFor(() =>
        expect(client.getQueryData(key)).toMatchObject({ status: "PLANNING", canConfirm: true }),
      );
      expect(mocks.feedback.onError).toHaveBeenCalledWith(expect.any(Error), "confirm_event");
    }
    expect(
      fetcher.mock.calls.filter(
        ([url, init]) => url.endsWith("/state") && init?.method === "PATCH",
      ),
    ).toHaveLength(1);
    expect(mocks.feedback.onSuccess).not.toHaveBeenCalled();
  },
);
it("keeps singleton dates and venues read-only without totals, even for accepted historical ballots", async () => {
  event = {
    ...event,
    groupType: "PRIVATE",
    canVote: true,
    myVotes: {
      dateVotes: { [event.dates[0].id]: "NO" },
      locationVotes: { [event.locations[0].id]: "UNKNOWN" },
    },
    voteCounts: {
      dates: { [event.dates[0].id]: { YES: 1, NO: 1, IF_NEEDED: 0, UNKNOWN: 0 } },
      locations: { [event.locations[0].id]: { YES: 0, NO: 0, IF_NEEDED: 0, UNKNOWN: 2 } },
    },
  };
  mount();
  await screen.findByText("Club venue");
  expect(screen.queryByRole("button", { name: /2030-06-03 20:00:|Club venue:/ })).toBeNull();
  expect(screen.queryAllByLabelText(/^Votes:/)).toHaveLength(0);
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
});
it.each(["date", "location"] as const)(
  "opens a ballot that accepts No after the only %s changed",
  async (kind) => {
    const option = kind === "date" ? event.dates[0] : event.locations[0];
    const label = kind === "date" ? "2030-06-03 20:00" : "Club venue";
    event = { ...event, canVote: true, [`${kind}VoteRequired`]: true };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: `${label}: Choose your vote` }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Choose your vote" })).getByRole("button", {
        name: "No",
      }),
    );
    await screen.findByRole("button", { name: `${label}: No` });
    expect(
      fetcher.mock.calls
        .filter(([url, init]) => String(url).endsWith("/votes") && init?.method === "PATCH")
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([{ kind, optionId: option.id, vote: "NO" }]);
  },
);
it("allows No only when another current location stays usable, independent of the date votes", async () => {
  const second = "77777777-7777-4777-8777-777777777777",
    first = event.locations[0].id;
  event = {
    ...event,
    groupType: "PRIVATE",
    canVote: true,
    locations: [...event.locations, { ...event.locations[0], id: second, name: "Second venue" }],
    myVotes: {
      dateVotes: { [event.dates[0].id]: "YES" },
      locationVotes: { [first]: "YES", [second]: "IF_NEEDED" },
    },
  };
  multipleSchedule();
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Club venue: Yes" }));
  expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await screen.findByRole("button", { name: "Club venue: No" });
  fireEvent.click(screen.getByRole("button", { name: "Second venue: If needed" }));
  expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "2030-06-03 20:00: Yes" }));
  expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(true);
});
it("keeps one usable date/location independently and still allows switching Yes to If needed", async () => {
  const second = "77777777-7777-4777-8777-777777777777",
    first = event.dates[0].id,
    venue = event.locations[0].id;
  event = {
    ...event,
    groupType: "PRIVATE",
    canVote: true,
    dates: [...event.dates, { id: second, day: "2030-06-04" }],
    myVotes: {
      dateVotes: { [first]: "YES", [second]: "IF_NEEDED" },
      locationVotes: { [venue]: "IF_NEEDED" },
    },
  };
  multipleSchedule();
  const client = mount();
  fireEvent.click(await screen.findByRole("button", { name: "2030-06-03 20:00: Yes" }));
  expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Club venue: If needed" }));
  expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await screen.findByRole("button", { name: "Club venue: Yes" });
  expect(
    fetcher.mock.calls.some(
      ([, init]) => init?.method === "PATCH" && JSON.parse(String(init.body)).kind === "location",
    ),
  ).toBe(true);
  event = {
    ...event,
    myVotes: { ...event.myVotes!, dateVotes: { [first]: "YES", [second]: "NO" } },
  };
  act(() =>
    client.setQueryData(
      eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      event,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "2030-06-03 20:00: Yes" }));
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(true),
  );
  fireEvent.click(screen.getByRole("button", { name: "If needed" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([, init]) =>
          init?.method === "PATCH" && JSON.parse(String(init.body)).vote === "IF_NEEDED",
      ),
    ).toBe(true),
  );
});
it("puts confirmed-owner finalization in the header and icon-only replan in a bottom-right secondary FAB", async () => {
  event = {
    ...event,
    status: "CONFIRMED",
    canEdit: false,
    canReplan: true,
    canFinalize: true,
    resultsReady: true,
  };
  mount();
  const finalize = await screen.findByRole("button", { name: "Finalize event" });
  expect(
    finalize.closest("[data-page-toolbar]")?.contains(screen.getByRole("link", { name: "Back" })),
  ).toBe(true);
  expect(finalize.textContent).toBe("");
  expect(finalize.closest("[data-page-toolbar]")?.parentElement).toHaveClass("space-y-4");
  expect(finalize.querySelector("svg.lucide-flag")).not.toBeNull();
  const reopen = screen.getByRole("button", { name: "Reopen planning" });
  expect(reopen.className).toContain("fixed");
  expect(reopen.className).toContain("right-4");
  expect(reopen.className).toContain("button--secondary");
  expect(reopen.textContent).toBe("");
  fireEvent.click(reopen);
  expect(
    within(screen.getByRole("dialog"))
      .getByRole("button", { name: "Confirm" })
      .querySelector("svg.lucide-rotate-ccw"),
  ).not.toBeNull();
});
it("blocks header finalization while only cached summary data is available, then enables confirmed server readiness", async () => {
  event = { ...event, status: "CONFIRMED", canEdit: false, canFinalize: true, resultsReady: true };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(eventRecordKeys.list({ apiUrl: "https://api.test", userId: "owner" }), {
    pages: [{ items: [event], nextCursor: null }],
    pageParams: [""],
  });
  let resolve!: (value: Response) => void;
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string, init?: RequestInit) =>
    url.endsWith(`/events/${eventId}`)
      ? new Promise<Response>((done) => {
          resolve = done;
        })
      : original(url, init),
  );
  mount(client);
  const button = await screen.findByRole("button", { name: "Finalize event" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    resolve(new Response(JSON.stringify(event)));
  });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
  expect(screen.getByRole("dialog").textContent).toContain("immutable together");
});
it("never exposes confirmed owner header/FAB actions to another viewer through inconsistent capabilities", async () => {
  event = {
    ...event,
    status: "CONFIRMED",
    adminUserId: "other",
    canEdit: false,
    canReplan: true,
    canFinalize: true,
  };
  mount();
  await screen.findByRole("heading", { name: event.name });
  expect(screen.queryByRole("link", { name: "Register results" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reopen planning" })).toBeNull();
});
it("separates same-day clock choices, restores every proposal on replan and never offers fixed public schedule votes", async () => {
  const later = "77777777-7777-4777-8777-777777777777";
  event = {
    ...event,
    canVote: true,
    groupType: "PRIVATE",
    locations: [
      ...event.locations,
      {
        ...event.locations[0],
        id: later,
        name: "New York venue",
        latitude: 40.71,
        longitude: -74.01,
        timeZone: "America/New_York",
      },
    ],
    dates: [
      { ...event.dates[0], startTime: "18:15" },
      { id: later, day: "2030-06-03", startTime: "21:30" },
    ],
    confirmed: {
      dateId: event.dates[0].id,
      locationId: event.locations[0].id,
      at: event.createdAt,
    },
  };
  const client = mount();
  expect(
    await screen.findByRole("button", { name: "2030-06-03 18:15: Choose your vote" }),
  ).not.toBeNull();
  expect(screen.queryByText("Times are local to the location chosen for the event.")).toBeNull();
  expect(screen.queryByText(/Europe\/Rome|America\/New_York/)).toBeNull();
  await selectVote("2030-06-03 21:30");
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/votes") && JSON.parse(String(init?.body)).optionId === later,
      ),
    ).toBe(true),
  );
  await waitFor(() => expect(client.isMutating()).toBe(0));
  event = { ...event, groupType: "PUBLIC" };
  await act(async () =>
    client.setQueryData(
      eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      event,
    ),
  );
  await waitFor(() => expect(screen.queryAllByRole("button", { name: /: Yes$/ })).toHaveLength(0));
});
it("presents public start, end and booking cutoff with the same labelled date/time item structure", async () => {
  event = {
    ...event,
    groupType: "PUBLIC",
    endsAt: "2030-06-03T21:00:00Z",
    bookingClosesAt: "2030-06-03T16:00:00Z",
  };
  mount();
  for (const name of [
    "Start Date and Time",
    "End Date and Time",
    "Registration Deadline Date and Time",
  ]) {
    const section = await screen.findByRole("region", { name });
    expect(within(section).getByText(name)).not.toBeNull();
    expect(section.querySelector("li time")).not.toBeNull();
    expect(within(section).queryByRole("button", { name: /legend|Field help/ })).toBeNull();
  }
});
async function selectVote(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: `${label}: Choose your vote` }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Choose your vote" })).getByRole("button", {
      name: "Yes",
    }),
  );
}
it.each(["dates", "locations", "both"] as const)(
  "shows avatars and vote breakdowns only for the multiple categories (%s)",
  async (category) => {
    multipleSchedule();
    const voter = {
      userId: "registered",
      name: "Alice Becker",
      username: "alice",
      avatarUrl: null,
    };
    const firstDate = event.dates[0].id;
    const firstLocation = event.locations[0].id;
    event = {
      ...event,
      canManage: true,
      canVote: false,
      dates: category === "locations" ? event.dates.slice(0, 1) : event.dates,
      locations: category === "dates" ? event.locations.slice(0, 1) : event.locations,
      voteVoters: {
        dates: { [firstDate]: { YES: [voter], IF_NEEDED: [], NO: [] } },
        locations: { [firstLocation]: { YES: [], IF_NEEDED: [voter], NO: [] } },
      },
    };
    const client = mount();
    await screen.findByText("Club venue");
    const date = "2030-06-03 20:00";
    for (const [option, visible] of [
      [date, category !== "locations"],
      ["Club venue", category !== "dates"],
    ] as const) {
      const summary = screen.queryByRole("button", {
        name: option === "Club venue" ? /^Vote summary: Club venue,/ : `Vote summary: ${option}`,
      });
      expect(Boolean(summary)).toBe(visible);
      expect(screen.queryByRole("list", { name: `Votes: ${option}` })).toBeNull();
      const choice = option === "Club venue" ? "If needed" : "Yes";
      const show = screen.queryByRole("button", { name: `${option}: Show votes` });
      expect(Boolean(show)).toBe(visible);
      if (summary) {
        expect(summary).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(summary);
        expect(summary).toHaveAttribute("aria-expanded", "true");
        const voters = screen.getByRole("list", { name: `Votes: ${option}` });
        fireEvent.click(
          within(voters).getByRole("button", { name: `${option}: Show votes — ${choice}` }),
        );
        const sheet = await screen.findByRole("dialog", { name: "Votes" });
        expect(within(sheet).getByRole("tab", { name: choice, selected: true })).toBeVisible();
        expect(within(sheet).getByText("@alice")).toBeVisible();
        expect(within(sheet).queryByText("Alice Becker")).toBeNull();
        fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
        fireEvent.click(summary);
        expect(summary).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("list", { name: `Votes: ${option}` })).toBeNull();
      }
    }
    event = { ...event, canManage: false, role: "invited", myRegistrations: [] };
    act(() =>
      client.setQueryData(
        eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
        event,
      ),
    );
    await waitFor(() => expect(screen.queryByRole("list", { name: /^Votes:/ })).toBeNull());
    expect(screen.queryByRole("button", { name: /^Vote summary:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Show votes/ })).toBeNull();
  },
);
it("keeps terminated events read-only when no planning agreement is returned", async () => {
  event = {
    ...event,
    status: "TERMINATED",
    agreement: undefined,
    canVote: false,
    canEdit: false,
    canConfirm: false,
    canReplan: false,
    canFinalize: false,
  };
  tables = [];
  mount();
  expect(await screen.findByRole("button", { name: "Terminated" })).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reopen planning" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Yes/ })).toBeNull();
});
it("hides an inaccessible event rather than retaining private content after authorization failure", async () => {
  fetcher.mockImplementation(async () => new Response('{"error":"FORBIDDEN"}', { status: 403 }));
  mount();
  expect(await screen.findByText("Could not load event")).not.toBeNull();
  expect(screen.queryByRole("heading", { name: plannedEvent.name })).toBeNull();
});
it("hydrates missing agreement/table fields from a canonical list summary without enabling confirmation early", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    summary = {
      ...plannedEvent,
      groupId: "55555555-5555-4555-8555-555555555555",
      groupName: null,
      canConfirm: true,
      agreement: undefined,
    };
  client.setQueryData(eventRecordKeys.list({ apiUrl: "https://api.test", userId: "owner" }), {
    pages: [{ items: [summary], nextCursor: null }],
    pageParams: [""],
  });
  let release!: () => void;
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes("/tables?"))
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return original(url, init);
  });
  renderWithI18n(
    <QueryClientProvider client={client}>
      <EventDetail eventId={eventId} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: plannedEvent.name })).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirm event" }));
  expect(
    within(await screen.findByRole("dialog")).queryByRole("button", { name: "Confirm" }),
  ).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(release).toBeTypeOf("function"));
  await act(async () => release());
  fireEvent.click(await screen.findByRole("tab", { name: "Tables" }));
  expect(await screen.findByRole("link", { name: "Open table: Table #1" })).not.toBeNull();
  expect(screen.queryByRole("heading", { name: "Table list" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Table legend" })).toBeNull();
});
it("retries uncached event and table failures instead of turning them into empty success", async () => {
  fail = true;
  mount();
  expect(await screen.findByText("Could not load event")).not.toBeNull();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: plannedEvent.name })).not.toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  const retry = within(screen.getByRole("region", { name: "Table list" })).queryByRole("button", {
    name: "Try again",
  });
  if (retry) fireEvent.click(retry);
  expect(await screen.findByRole("link", { name: "Open table: Table #1" })).not.toBeNull();
});
it("honors a results-only capability without showing an unavailable planning action", async () => {
  event = { ...event, status: "CONFIRMED", canReplan: false, canFinalize: true };
  mount();
  const help = await screen.findByRole("button", { name: "Why finalization is unavailable" });
  expect(help.className).toContain("button--primary");
  expect(help.className).toContain("opacity-60");
  expect(screen.queryByRole("button", { name: "Finalize event" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reopen planning" })).toBeNull();
});
it("confirms manually, permits replan after cutoff, and keeps failed transitions actionable", async () => {
  event = {
    ...event,
    status: "CONFIRMED",
    canVote: false,
    canEdit: false,
    canConfirm: false,
    canReplan: true,
    canFinalize: true,
    groupId: "55555555-5555-4555-8555-555555555555",
    groupName: "Our group",
    groupType: "PUBLIC",
    bookingClosesAt: "2000-01-01T00:00:00Z",
    endsAt: "2030-06-04T01:00:00Z",
    confirmed: {
      dateId: plannedEvent.dates[0].id,
      locationId: plannedEvent.locations[0].id,
      at: "2030-06-01T12:00:00Z",
    },
  };
  mount();
  expect(await screen.findByRole("link", { name: "Open group: Our group" })).not.toBeNull();
  expect(screen.getByRole("button", { name: "Why finalization is unavailable" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Finalize event" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Register results" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reopen planning" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  failWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Reopen planning" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() =>
    expect(mocks.feedback.onError).toHaveBeenCalledWith(expect.any(Error), "replan_event"),
  );
  failWrite = false;
  const reopen = (await screen.findByRole("button", {
    name: "Reopen planning",
  })) as HTMLButtonElement;
  await waitFor(() => expect(reopen.disabled).toBe(false));
  fireEvent.click(reopen);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(
    fetcher.mock.calls.some(
      ([url, init]) => url.endsWith("/state") && JSON.parse(String(init?.body)).action === "replan",
    ),
  ).toBe(true);
});
it("renders pending/unavailable agreements, location votes, paging and manual confirmation", async () => {
  multipleSchedule();
  event = {
    ...event,
    canVote: true,
    canConfirm: true,
    myVotes: undefined,
    agreement: {
      agreed: true,
      dateId: plannedEvent.dates[0].id,
      locationId: plannedEvent.locations[0].id,
      tables: [],
      reasons: [
        { tableId: plannedTable.id, code: "PENDING_RESERVATIONS" },
        { tableId: "77777777-7777-4777-8777-777777777777", code: "GAME_DISAGREEMENT" },
        { tableId: "88888888-8888-4888-8888-888888888888", code: "NO_AGREEMENT" },
      ],
    },
  };
  const original = fetcher.getMockImplementation()!;
  let continuePaging: () => void = () => {
    throw new Error("Expected a pending table page");
  };
  const paging = new Promise<void>((resolve) => {
    continuePaging = resolve;
  });
  fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes("/tables?") && new URL(url).searchParams.has("cursor")) await paging;
    if (url.includes("/tables?"))
      return new Response(
        JSON.stringify(
          new URL(url).searchParams.has("cursor")
            ? {
                items: [
                  {
                    ...plannedTable,
                    id: "77777777-7777-4777-8777-777777777777",
                    name: "Second table",
                    order: 1,
                  },
                ],
                nextCursor: null,
              }
            : { items: tables, nextCursor: "0" },
        ),
      );
    return original(url, init);
  });
  mount();
  const confirmation = (await screen.findByRole("button", {
    name: "Confirm event",
  })) as HTMLButtonElement;
  expect(confirmation.disabled).toBe(false);
  expect(screen.queryByText(/Pending invitations still reserve places/)).toBeNull();
  expect(screen.queryByText(/No compatible accepted players/)).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  const loadMore = await screen.findByRole("button", { name: "Load more" });
  fireEvent.click(loadMore);
  await waitFor(() => expect(loadMore).toBeDisabled());
  expect(screen.getByRole("link", { name: "Open table: Table #1" })).toBeVisible();
  expect(screen.queryByText("No tables found")).toBeNull();
  await act(() => continuePaging());
  expect(await screen.findByRole("link", { name: "Open table: Table #2" })).not.toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Details" }));
  await selectVote(plannedEvent.locations[0].name);
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, init]) =>
          url.endsWith("/votes") && JSON.parse(String(init?.body)).kind === "location",
      ),
    ).toBe(true),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm event" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("opens unified event/table routes, category-scoped voting legends and guarded Event deletion without legacy drafts", async () => {
  mount();
  expect(await screen.findByRole("heading", { name: event.name })).not.toBeNull();
  expect(screen.queryByRole("button", { name: /Voting legend/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Edit event" }).getAttribute("href")).toBe(
    `/events/${eventId}/edit`,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  expect(await screen.findByRole("link", { name: "Open table: Table #1" })).not.toBeNull();
  expect(screen.queryByRole("link", { name: "Edit event" })).toBeNull();
  expect(screen.getByRole("button", { name: "Delete event" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm event" }));
  expect(
    within(await screen.findByRole("dialog")).queryByRole("button", { name: "Confirm" }),
  ).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(
    screen
      .getByRole("button", { name: "Confirm event" })
      .closest("[data-page-toolbar]")
      ?.contains(screen.getByRole("link", { name: "Back" })),
  ).toBe(true);
});
it("only accepted players may vote, and voting never creates a table registration", async () => {
  multipleSchedule();
  event = { ...event, canVote: true };
  mount();
  await selectVote("2030-06-03 20:00");
  await waitFor(() =>
    expect(mocks.feedback.onOptimisticUpdate).toHaveBeenCalledWith("set_event_vote"),
  );
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, init]) => url.endsWith("/votes") && JSON.parse(String(init?.body)).kind === "date",
      ),
    ).toBe(true),
  );
  expect(fetcher.mock.calls.some(([url]) => url.includes("/registrations"))).toBe(false);
});
it("explains seated game disagreement without replacing players by waiters", async () => {
  event = {
    ...event,
    agreement: {
      agreed: false,
      tables: [],
      reasons: [{ tableId: plannedTable.id, code: "GAME_DISAGREEMENT" }],
    },
  };
  mount();
  const confirmation = (await screen.findByRole("button", {
    name: "Confirm event",
  })) as HTMLButtonElement;
  expect(confirmation.hasAttribute("disabled")).toBe(false);
  expect(screen.queryByText(/Seated players agree on date and location/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Why confirmation is unavailable" })).toBeNull();
  fireEvent.click(confirmation);
  expect(await screen.findByText(/Seated players agree on date and location/)).not.toBeNull();
});
it("keeps a missing agreement disabled even if an inconsistent capability says confirmation is allowed, with all reasons only inside its popover", async () => {
  event = {
    ...event,
    canConfirm: true,
    agreement: {
      agreed: false,
      tables: [],
      reasons: [
        { tableId: plannedTable.id, code: "PENDING_RESERVATIONS" },
        { tableId: "77777777-7777-4777-8777-777777777777", code: "GAME_DISAGREEMENT" },
        { tableId: "88888888-8888-4888-8888-888888888888", code: "NO_AGREEMENT" },
      ],
    },
  };
  mount();
  fireEvent.click(await screen.findByRole("tab", { name: "Tables" }));
  await screen.findByRole("link", { name: "Open table: Table #1" });
  const confirmation = screen.getByRole("button", { name: "Confirm event" }) as HTMLButtonElement;
  expect(confirmation.hasAttribute("disabled")).toBe(false);
  expect(confirmation.className).toContain("button--sm");
  expect(confirmation.className).toContain("min-h-11");
  expect(confirmation.className).toContain("min-w-11");
  expect(screen.queryByRole("region", { name: "Agreement" })).toBeNull();
  expect(screen.queryByText(/Pending invitations still reserve places/)).toBeNull();
  fireEvent.click(confirmation);
  expect(fetcher.mock.calls.some(([url]) => url.endsWith("/state"))).toBe(false);
  expect(await screen.findByText(/Table #1: Pending invitations/)).not.toBeNull();
  expect(screen.getByText(/Seated players agree on date and location/)).not.toBeNull();
  expect(screen.getByText(/No compatible accepted players/)).not.toBeNull();
});
it("requires explicit manual confirmation and freezes only server-authorized agreement", async () => {
  event = { ...event, canConfirm: true, agreement: { agreed: true, tables: [], reasons: [] } };
  const client = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm event" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Other tables and invitations are retained but excluded.");
  expect(fetcher.mock.calls.some(([url]) => url.endsWith("/state"))).toBe(false);
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(
      client.getQueryData(
        eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      ),
    ).toMatchObject({ status: "CONFIRMED" }),
  );
  expect(mocks.feedback.onOptimisticUpdate).toHaveBeenCalledWith("confirm_event");
  expect(mocks.feedback.onSuccess).not.toHaveBeenCalledWith("confirm_event");
});
it("leaves failed confirmation actionable and selectively restores optimistic capabilities", async () => {
  event = { ...event, canConfirm: true, agreement: { agreed: true, tables: [], reasons: [] } };
  failWrite = true;
  const client = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Confirm event" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() =>
    expect(mocks.feedback.onError).toHaveBeenCalledWith(expect.any(Error), "confirm_event"),
  );
  await waitFor(() =>
    expect(
      client.getQueryData(
        eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      ),
    ).toMatchObject({ status: "PLANNING", canConfirm: true }),
  );
  expect(mocks.feedback.onError).toHaveBeenCalled();
});
it("preserves an observable error/retry path instead of treating failures as empty success", async () => {
  fail = true;
  mount();
  expect(await screen.findByText("Could not load event")).not.toBeNull();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: event.name })).not.toBeNull();
});
it("shows a disabled owner confirmation in the app header, explains agreement and labels event metadata", async () => {
  tables = [];
  mount();
  const heading = await screen.findByRole("heading", { name: event.name });
  expect(heading.className).toContain("text-lg font-semibold");
  const card = heading.closest(".card");
  expect(card?.querySelector("img")).not.toBeNull();
  expect(heading.previousElementSibling?.classList.contains("lucide-calendar-days")).toBe(true);
  const legend = screen.getByRole("heading", { name: "Dates and times" }),
    badge = screen.getByRole("button", { name: "Planning" });
  expect(legend.closest(".card")).toBeNull();
  expect(card?.contains(badge)).toBe(true);
  expect(
    legend.compareDocumentPosition(card as Node) & Node.DOCUMENT_POSITION_PRECEDING,
  ).toBeTruthy();
  expect(screen.queryByText("No group")).toBeNull();
  expect(screen.queryByText(/Europe\/Rome/)).toBeNull();
  const button = screen.getByRole("button", { name: "Confirm event" }) as HTMLButtonElement;
  expect(button.hasAttribute("disabled")).toBe(false);
  expect(button.textContent).toBe("");
  fireEvent.click(button);
  expect(
    within(await screen.findByRole("dialog")).queryByRole("button", { name: "Confirm" }),
  ).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("region", { name: "Details" })).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Date and time: Field help" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Event name: Field help" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Group: Field help" })).toBeNull();
  const date = new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    timeZone: "Europe/Rome",
  }).format(new Date("2030-06-03T18:00:00Z"));
  expect(screen.getByText(date).closest("li")).not.toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Tables" }));
  expect(await screen.findByText("No tables found")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirm event" }));
  expect(
    await screen.findByText(
      "No complete agreement yet. Check participation and votes for the date, location and game.",
    ),
  ).not.toBeNull();
});
it("removes stale header actions after authorization loss and does not give another organizer's confirmation to a viewer", async () => {
  event = { ...event, canConfirm: true };
  const client = mount();
  await screen.findByRole("button", { name: "Confirm event" });
  act(() =>
    client.setQueryData(
      eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
      { ...event, adminUserId: "other", canConfirm: false, canEdit: false },
    ),
  );
  await waitFor(() => expect(screen.queryByRole("button", { name: "Confirm event" })).toBeNull());
  fetcher.mockImplementation(async () => new Response('{"error":"FORBIDDEN"}', { status: 403 }));
  await act(async () => {
    await client.invalidateQueries({
      queryKey: eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
    });
  });
  expect(await screen.findByText("Could not load event")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Delete event" })).toBeNull();
  expect(screen.getByRole("link", { name: "Back" })).toBeVisible();
});
it.each(["confirm", "replan"] as const)(
  "rejects %s when authorization/agreement changes while its confirmation is open",
  async (action) => {
    event = {
      ...event,
      status: action === "confirm" ? "PLANNING" : "CONFIRMED",
      canConfirm: action === "confirm",
      canReplan: action === "replan",
      agreement: { agreed: true, tables: [], reasons: [] },
    };
    const client = mount();
    const opener = (await screen.findByRole("button", {
      name: action === "confirm" ? "Confirm event" : "Reopen planning",
    })) as HTMLButtonElement;
    fireEvent.click(opener);
    expect(
      within(screen.getByRole("dialog"))
        .getByRole("button", { name: "Confirm" })
        .querySelector(
          action === "confirm" ? "svg.lucide-calendar-check" : "svg.lucide-rotate-ccw",
        ),
    ).not.toBeNull();
    act(() =>
      client.setQueryData(
        eventRecordKeys.detail({ apiUrl: "https://api.test", userId: "owner" }, eventId),
        { ...event, version: 2, canConfirm: false, canReplan: false },
      ),
    );
    await waitFor(() => expect(!opener.isConnected).toBe(true));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
    expect(
      await screen.findByText("Could not change event state. Refresh and try again."),
    ).not.toBeNull();
    expect(
      fetcher.mock.calls.filter(
        ([url, init]) => url.endsWith("/state") && init?.method === "PATCH",
      ),
    ).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);
it("closed public cutoff permits Planning editing/manual confirmation while public date voting stays fixed", async () => {
  event = {
    ...event,
    groupType: "PUBLIC",
    bookingClosesAt: "2000-01-01T00:00:00Z",
    canVote: true,
    canConfirm: true,
    agreement: { agreed: true, tables: [], reasons: [] },
  };
  mount();
  const confirmation = (await screen.findByRole("button", {
    name: "Confirm event",
  })) as HTMLButtonElement;
  expect(confirmation.disabled).toBe(false);
  expect(screen.getByRole("link", { name: "Edit event" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "2030-06-03 20:00: Yes" })).toBeNull();
});
