import type { PlannedTableResponse } from "@board-game-organizer/schemas";
import type { CommunityApiOptions } from "@board-game-organizer/shared";
import {
  eventRecordKeys,
  useEventRecordActions,
  useRecordTable,
  useTableGuestActions,
} from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  eventId,
  optionId,
  plannedEvent,
  plannedTable,
  seat,
  tableId,
} from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { EventTableSeats } from "../EventTableSeats";

const mocks = vi.hoisted(() => ({ options: {} as CommunityApiOptions }));
vi.mock("@/lib/useCommunityApi", () => ({ useCommunityApi: () => mocks.options }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const actor = "user_current_123",
  fullName = "Mario Rossi";
function Seats() {
  const query = useRecordTable(mocks.options, eventId, tableId);
  return query.data ? (
    <EventTableSeats table={query.data} onRemove={() => undefined} hasJoinedEvent={false} />
  ) : null;
}
const clients: QueryClient[] = [];
it("opens the manager reorder editor and hides ordinary roster actions until reset", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  mocks.options = { apiUrl: "https://api.test", userId: actor, getToken: async () => "fresh" };
  const table = { ...plannedTable, canManage: true, eventVersion: 1 };
  const guest = {
    ...seat("guest:88888888-8888-4888-8888-888888888888"),
    kind: "GUEST",
    guestName: "Guest Alice",
    seatIndex: 0,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.endsWith("/seats/order")
          ? {
              version: 1,
              allocationKey: "a".repeat(64),
              capacity: 4,
              seatedCount: 1,
              registrations: [guest],
            }
          : { items: url.includes("pending=true") ? [] : [guest], nextCursor: null },
      ),
    ),
  );
  renderWithI18n(
    <QueryClientProvider client={client}>
      <EventTableSeats table={table} onRemove={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("@Guest Alice")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Reorder seats" }));
  expect(await screen.findByRole("region", { name: "Reorder seats" })).toBeTruthy();
  expect(screen.getByText("@Guest Alice")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Remove player/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Discard unsaved order" }));
  expect(await screen.findByRole("button", { name: "Reorder seats" })).toBeTruthy();
});
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});
it.each(["known", "cold", "foreign"] as const)(
  "never flashes the self Clerk ID before or after a raw enrollment receipt while roster HTTP is held: %s profile",
  async (kind) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
    });
    clients.push(client);
    const options = { apiUrl: "https://api.test", userId: actor, getToken: async () => "fresh" };
    mocks.options = options;
    const table = {
      ...plannedTable,
      groupId: optionId,
      groupType: "PUBLIC" as const,
      adminUserId: "organizer",
      canInvite: false,
    };
    let event = {
      ...plannedEvent,
      groupId: optionId,
      groupType: "PUBLIC" as const,
      adminUserId: "organizer",
      role: "member" as const,
    };
    client.setQueryData(eventRecordKeys.table(options, eventId, tableId), table);
    client.setQueryData(eventRecordKeys.detail(options, eventId), event);
    if (kind !== "cold")
      client.setQueryData(["profile", options.apiUrl, actor], {
        id: kind === "known" ? actor : "foreign",
        name: kind === "known" ? fullName : "Other Person",
        avatarUrl: "https://images.test/profile",
      });
    let finish: ((response: Response) => void) | undefined,
      acknowledged = false;
    const rosterReads: Array<(response: Response) => void> = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST")
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      if (url.includes("/seats"))
        return acknowledged
          ? new Promise<Response>((resolve) => rosterReads.push(resolve))
          : Response.json({ items: [], nextCursor: null });
      return Response.json(url.includes(`/tables/${tableId}`) ? table : event);
    });
    vi.stubGlobal("fetch", fetch);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const actions = renderHook(() => useEventRecordActions(options, eventId), { wrapper });
    renderWithI18n(wrapper({ children: <Seats /> }));
    const paints: string[] = [],
      observer = new MutationObserver(() => paints.push(document.body.textContent ?? ""));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    try {
      act(() =>
        actions.result.current.register.mutate({
          tableId,
          version: 1,
          gameVotes: { "1": "YES" },
        }),
      );
      await waitFor(() => expect(finish).toBeDefined());
      expect(
        JSON.parse(String(fetch.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body)),
      ).toEqual({ version: 1, gameVotes: { "1": "YES" } });
      expect(screen.getByText(kind === "known" ? fullName : "You")).toBeTruthy();
      const enriched = { ...seat(actor), name: fullName, username: "mrossi" };
      const {
        name: _name,
        username: _username,
        email: _email,
        avatarUrl: _avatar,
        position: _position,
        ...raw
      } = enriched;
      await act(async () => {
        acknowledged = true;
        event = { ...event, version: 2, myRegistrations: [raw] };
        finish?.(Response.json({ ...raw, eventVersion: 2 }));
      });
      await waitFor(() => expect(rosterReads.length).toBeGreaterThan(0));
      expect(
        client.getQueryData<PlannedTableResponse>(eventRecordKeys.table(options, eventId, tableId))
          ?.myRegistration?.status,
      ).toBe("ACCEPTED");
      expect(screen.getByText(kind === "known" ? fullName : "You")).toBeTruthy();
      expect(screen.queryByText(actor)).toBeNull();
      expect(screen.queryByText("Other Person")).toBeNull();
      expect(paints.every((text) => !text.includes(actor) && !text.includes("Other Person"))).toBe(
        true,
      );
      expect(fetch.mock.calls.some(([url]) => url.includes("/profiles"))).toBe(false);
      if (kind !== "known") {
        act(() =>
          client.setQueryData(["profile", options.apiUrl, actor], {
            id: actor,
            name: fullName,
            avatarUrl: "https://images.test/profile",
          }),
        );
        await waitFor(() => expect(screen.getByText(fullName)).toBeTruthy());
      }
      await act(async () => {
        for (const resolve of rosterReads)
          resolve(Response.json({ items: [enriched], nextCursor: null }));
      });
      await waitFor(() => expect(actions.result.current.register.isSuccess).toBe(true));
      expect(screen.getByText("@mrossi")).toBeTruthy();
      expect(screen.queryByText(actor)).toBeNull();
    } finally {
      observer.disconnect();
    }
  },
);

it("shows a guest addition as a disabled place without inventing roster controls", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const options = { apiUrl: "https://api.test", userId: actor, getToken: async () => "fresh" };
  mocks.options = options;
  const table = { ...plannedTable, canManage: true };
  let reject!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise<Response>((resolve) => {
            reject = resolve;
          })
        : Response.json({ items: [], nextCursor: null }),
    ),
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const actions = renderHook(() => useTableGuestActions(options, eventId, tableId), { wrapper });
  renderWithI18n(wrapper({ children: <EventTableSeats table={table} onRemove={vi.fn()} /> }));
  act(() => actions.result.current.addGuest({ name: "Guest Lee" }, vi.fn()));
  await waitFor(() => expect(reject).toBeDefined());
  const row = (await screen.findByText("Guest Lee")).closest("li");
  expect(row).toHaveAttribute("aria-disabled", "true");
  expect(row).toHaveClass("opacity-55");
  expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
  await act(() => reject(Response.json({ error: "INVALID_GUEST" }, { status: 400 })));
  await waitFor(() => expect(screen.queryByText("Guest Lee")).toBeNull());
});

it.each([403, 503])(
  "opens guest votes through the actual seat list and handles a denied/temporary read [%s]",
  async (status) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    mocks.options = { apiUrl: "https://api.test", userId: actor, getToken: async () => "fresh" };
    const table = {
      ...plannedTable,
      canManage: true,
      eventVersion: 1,
      groupType: "PRIVATE" as const,
      gameVoteRequired: true,
    };
    const guest = {
      ...seat("guest:88888888-8888-4888-8888-888888888888"),
      kind: "GUEST",
      guestName: "Guest Alice",
      seatIndex: 0,
    };
    const votes = { guestName: "Guest Alice", dateVotes: {}, locationVotes: {}, gameVotes: {} };
    const responses: number[] = [];
    let fail = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        expect(init?.method ?? "GET").toBe("GET");
        if (url.pathname.endsWith(`/guests/${encodeURIComponent(guest.id)}`)) {
          responses.push(fail ? status : 200);
          return fail
            ? Response.json({ error: "Guest votes unavailable" }, { status })
            : Response.json(votes);
        }
        if (url.pathname.endsWith("/seats"))
          return Response.json({
            items: url.searchParams.get("pending") === "true" ? [] : [guest],
            nextCursor: null,
          });
        if (url.pathname === `/api/events/${table.eventId}`)
          return Response.json({
            ...plannedEvent,
            canManage: true,
            dates: [...plannedEvent.dates, { id: "next-date", day: "2030-06-05" }],
          });
        return Response.json({ items: [], nextCursor: null });
      }),
    );
    renderWithI18n(
      <QueryClientProvider client={client}>
        <EventTableSeats table={table} onRemove={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Edit guest votes: Guest Alice" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Edit guest votes" }));
    await sheet.findByText("Could not load guest votes");
    expect(sheet.getByRole("button", { name: "Vote" })).toBeDisabled();
    if (status === 503) {
      fail = false;
      fireEvent.click(sheet.getByRole("button", { name: "Try again" }));
      expect(await sheet.findByRole("tab", { name: "Dates" })).toBeVisible();
      expect(responses).toEqual([503, 200]);
    } else {
      expect(sheet.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(responses).toEqual([403]);
    }
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Edit guest votes" })).toBeNull(),
    );
    expect(screen.getByText("@Guest Alice")).toBeVisible();
  },
);
