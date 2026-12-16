import type { PlannedEventResponse, PlannedTableResponse } from "@board-game-organizer/schemas";
import {
  eventRecordKeys,
  eventRecordQuery,
  eventRecordsQuery,
  eventSocialAccessQueryKey,
  recordTableQuery,
  recordTablesQuery,
  useEventDetailSocialAccess,
  useEventRecord,
  useEventRecords,
  useRecordTable,
  useRecordTables,
  useTableSeats,
} from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { eventId, plannedEvent, plannedTable, seat, tableId } from "@/test-fixtures/eventRecords";
import { beginOptimisticOperation } from "../../../../../../packages/shared/src/common/optimisticOperation";
import { mapCommunityCache } from "../../../../../../packages/shared/src/community/queryCache";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    options = { apiUrl: "https://api.test", userId: "owner", getToken: vi.fn(async () => "fresh") };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, options, wrapper };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("projects a pending Table only for a blocking write to its Event and releases it on acknowledgement", async () => {
  const { client, options, wrapper } = setup();
  const queryKey = recordTablesQuery(options, eventId).queryKey;
  const cached = { pages: [{ items: [plannedTable], nextCursor: null }], pageParams: [""] };
  client.setQueryData(queryKey, cached);
  const { result } = renderHook(() => useRecordTables({ ...options, enabled: false }, eventId), {
    wrapper,
  });
  const canonical = result.current.items[0];
  let notice!: Awaited<ReturnType<typeof beginOptimisticOperation>>;
  let vote!: Awaited<ReturnType<typeof beginOptimisticOperation>>;
  await act(async () => {
    notice = await beginOptimisticOperation(
      client,
      ["notifications", options.apiUrl, options.userId, "changes-read"],
      { queryKey: ["notifications", options.apiUrl, options.userId] },
    );
    vote = await beginOptimisticOperation(
      client,
      [...eventRecordKeys.root(options), eventId, "vote", "game", tableId, 1],
      { queryKey },
    );
  });
  expect(result.current.items[0]).toBe(canonical);
  let write!: Awaited<ReturnType<typeof beginOptimisticOperation>>;
  await act(async () => {
    notice.commit();
    vote.commit();
    write = await beginOptimisticOperation(
      client,
      [...eventRecordKeys.root(options), eventId, "write"],
      { queryKey },
    );
  });
  expect(result.current.items[0]).toEqual({ ...canonical, pending: true });
  expect(client.getQueryData(queryKey)).toBe(cached);
  act(() => write.commit());
  expect(result.current.items[0]).toBe(canonical);
});

it("hides excluded Tables from personal cache immediately but keeps the full Event table list", () => {
  const { client, options, wrapper } = setup();
  const included = {
    ...plannedTable,
    id: "included",
    eventStatus: "TERMINATED" as const,
    confirmed: { gameId: 1, playerIds: ["owner", "two"], startsAt: "2030-06-03T18:00:00Z" },
  };
  const rows: PlannedTableResponse[] = [
    { ...plannedTable, myRegistration: seat("owner"), myPosition: "SEATED" },
    included,
    { ...plannedTable, id: "excluded-confirmed", eventStatus: "CONFIRMED" },
    { ...plannedTable, id: "excluded-terminated", eventStatus: "TERMINATED" },
  ];
  const cached = { pages: [{ items: rows, nextCursor: null }], pageParams: [""] };
  client.setQueryData(recordTablesQuery(options, null).queryKey, cached);
  client.setQueryData(recordTablesQuery(options, eventId).queryKey, cached);
  const q = renderHook(
    ({ id }: { id: string | null }) => useRecordTables({ ...options, enabled: false }, id),
    { wrapper, initialProps: { id: null as string | null } },
  );
  expect(q.result.current.items.map((row) => row.id)).toEqual(["included"]);
  q.rerender({ id: eventId });
  expect(q.result.current.items).toHaveLength(4);
});
it("drops restored Available rows that are closed, standalone, managed or already registered", () => {
  const { client, options, wrapper } = setup();
  const valid = {
    ...plannedEvent,
    id: "eligible",
    groupId: "club",
    canManage: false,
    myRegistrations: [],
  };
  const rows = [
    valid,
    { ...valid, id: "closed", canRegister: false },
    { ...valid, id: "standalone", groupId: null },
    { ...valid, id: "confirmed", status: "CONFIRMED" as const },
    { ...valid, id: "manager", canManage: true },
    { ...valid, id: "joined", myRegistrations: [seat("owner")] },
  ];
  client.setQueryData(eventRecordsQuery(options, { section: "available" }).queryKey, {
    pages: [{ items: rows, nextCursor: null }],
    pageParams: [""],
  });
  const result = renderHook(
    () => useEventRecords({ ...options, enabled: false }, { section: "available" }),
    { wrapper },
  );
  expect(result.result.current.items.map((row) => row.id)).toEqual(["eligible"]);
});

it("keys and sends the exact roles and ordering supported by each Event list", async () => {
  const { client, options } = setup();
  const fetch = vi.fn(async (_url: string) => Response.json({ items: [], nextCursor: null }));
  vi.stubGlobal("fetch", fetch);
  const order = { sort: "date", direction: "asc" } as const;
  const scheduled = eventRecordsQuery(options, { roles: ["pending", "moderator"], order });
  expect(scheduled.queryKey).toEqual(
    eventRecordsQuery(options, { roles: ["moderator", "pending"], order }).queryKey,
  );
  expect(scheduled.queryKey).not.toEqual(eventRecordsQuery(options, { order }).queryKey);
  expect(scheduled.queryKey).not.toEqual(
    eventRecordsQuery(options, {
      roles: ["pending", "moderator"],
      order: { ...order, direction: "desc" },
    }).queryKey,
  );
  const available = eventRecordsQuery(options, { section: "available", roles: ["pending"], order });
  expect(available.queryKey).toEqual(
    eventRecordsQuery(options, { section: "available", order }).queryKey,
  );
  const terminated = eventRecordsQuery(options, {
    section: "terminated",
    roles: ["pending", "participant"],
    order,
  });
  expect(terminated.queryKey).toEqual(
    eventRecordsQuery(options, { section: "terminated", roles: ["participant"], order }).queryKey,
  );
  expect(
    eventRecordsQuery(options, {
      section: "terminated",
      roles: ["participant", "moderator", "admin"],
      order,
    }).queryKey,
  ).toEqual(eventRecordsQuery(options, { section: "terminated", order }).queryKey);
  await client.fetchInfiniteQuery(scheduled);
  await client.fetchInfiniteQuery(available);
  await client.fetchInfiniteQuery(terminated);
  const requests = fetch.mock.calls.map(([url]) => new URL(url).searchParams);
  expect(requests.map((params) => params.get("roles"))).toEqual([
    "moderator,pending",
    null,
    "participant",
  ]);
  expect(requests.map((params) => params.get("section"))).toEqual([
    "mine",
    "available",
    "terminated",
  ]);
  expect(requests.map((params) => [params.get("sort"), params.get("direction")])).toEqual(
    Array(3).fill(["date", "asc"]),
  );
  client.clear();
});

it("reuses cached Event projections across parent renders and equivalent filter arrays", () => {
  vi.useFakeTimers();
  vi.setSystemTime("2030-01-01T12:00:00Z");
  const { client, options, wrapper } = setup();
  const filters = { groupId: "group", statuses: ["PLANNING"] as const };
  const row = { ...plannedEvent, groupId: "group" };
  client.setQueryData(eventRecordsQuery(options, filters).queryKey, {
    pages: [{ items: [row], nextCursor: null }],
    pageParams: [""],
  });
  const view = renderHook(
    () => useEventRecords({ ...options, enabled: false }, { ...filters, statuses: ["PLANNING"] }),
    { wrapper },
  );
  const items = view.result.current.items;
  act(() => vi.advanceTimersByTime(20));
  view.rerender();
  expect(view.result.current.items).toBe(items);
  expect(items.map((item) => item.id)).toEqual([row.id]);
  expect(options.getToken).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
});

it("marks only the event with an active write and restores interaction after a rollback", async () => {
  const { client, options, wrapper } = setup();
  const affected = { queryKey: eventRecordKeys.root(options) };
  const rows = [plannedEvent, { ...plannedEvent, id: "another-event" }];
  client.setQueryData(eventRecordsQuery(options).queryKey, {
    pages: [{ items: rows, nextCursor: null }],
    pageParams: [""],
  });
  const hook = renderHook(() => useEventRecords({ ...options, enabled: false }), { wrapper });
  let operation!: Awaited<ReturnType<typeof beginOptimisticOperation>>;
  await act(async () => {
    operation = await beginOptimisticOperation(
      client,
      [...affected.queryKey, eventId, "write"],
      affected,
    );
  });
  expect(hook.result.current.items).toEqual([{ ...plannedEvent, pending: true }, rows[1]]);
  act(() => operation.rollback());
  expect(hook.result.current.items).toEqual(rows);
  hook.unmount();
  client.clear();
});

it("does not give a cached personal list an authenticated owner", () => {
  const { client, options, wrapper } = setup();
  const anonymous = { ...options, userId: undefined, enabled: false };
  const known = { ...plannedEvent, canManage: false };
  const history = {
    ...plannedTable,
    eventStatus: "TERMINATED" as const,
    confirmed: { gameId: 1, playerIds: ["owner"], startsAt: "2030-06-03T18:00:00Z" },
  };
  const personal = { section: "mine" as const };
  const page = <T,>(row: T) => ({ pages: [{ items: [row], nextCursor: null }], pageParams: [""] });
  client.setQueryData(eventRecordsQuery(anonymous).queryKey, page(known));
  client.setQueryData(recordTablesQuery(anonymous, null).queryKey, page(history));
  client.setQueryData(recordTablesQuery(anonymous, null, personal).queryKey, page(history));
  const hook = renderHook(
    () => ({
      events: useEventRecords(anonymous),
      history: useRecordTables(anonymous, null),
      scheduled: useRecordTables(anonymous, null, personal),
    }),
    { wrapper },
  );
  expect(hook.result.current.events.items).toEqual([]);
  expect(hook.result.current.history.items).toEqual([]);
  expect(hook.result.current.scheduled.items).toEqual([]);
  expect(options.getToken).not.toHaveBeenCalled();
  hook.unmount();
  client.clear();
});

it("reuses History projections when the same status filter is recreated", () => {
  const { client, options, wrapper } = setup();
  const row = {
    ...plannedTable,
    eventStatus: "TERMINATED" as const,
    canManage: true,
    confirmed: { gameId: 1, playerIds: ["owner"], startsAt: "2030-06-03T18:00:00Z" },
  };
  client.setQueryData(recordTablesQuery(options, null, { statuses: ["TERMINATED"] }).queryKey, {
    pages: [{ items: [row], nextCursor: null }],
    pageParams: [""],
  });
  const view = renderHook(
    () => useRecordTables({ ...options, enabled: false }, null, { statuses: ["TERMINATED"] }),
    { wrapper },
  );
  const items = view.result.current.items;
  view.rerender();
  expect(view.result.current.items).toBe(items);
  expect(items.map((item) => item.id)).toEqual([row.id]);
  view.unmount();
  client.clear();
});

it("does not scan Table lists again when the owned detail already exists", () => {
  const { client, options, wrapper } = setup();
  client.setQueryData(eventRecordKeys.table(options, eventId, tableId), plannedTable);
  const scan = vi.spyOn(client, "getQueriesData");
  const view = renderHook(() => useRecordTable({ ...options, enabled: false }, eventId, tableId), {
    wrapper,
  });
  view.rerender();
  expect(view.result.current.data).toEqual(plannedTable);
  expect(scan).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
});

it("seeds cold Event and Table details without touching pages after the first match", () => {
  const { client, options, wrapper } = setup();
  const hidden = vi.fn(() => {
    throw new Error("Hidden cache page was traversed");
  });
  for (const [key, row] of [
    [eventRecordKeys.list(options), plannedEvent],
    [eventRecordKeys.tables(options, eventId), { ...plannedTable, gameVoteCounts: {} }],
  ] as const)
    client.setQueryData(key, {
      pages: [
        { items: [row], nextCursor: "more" },
        {
          get items() {
            return hidden();
          },
          nextCursor: null,
        },
      ],
      pageParams: ["", "more"],
    });
  const view = renderHook(
    () => ({
      event: useEventRecord({ ...options, enabled: false }, eventId),
      table: useRecordTable({ ...options, enabled: false }, eventId, tableId),
    }),
    { wrapper },
  );
  expect(view.result.current.event.data?.id).toBe(eventId);
  expect(view.result.current.table.data?.id).toBe(tableId);
  expect(hidden).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
});

it("seeds Event details from the newest own list, skipping denied and empty cache entries", async () => {
  const { client, options, wrapper } = setup();
  const now = Date.now();
  const seed = (query: string, rows: PlannedEventResponse[], updatedAt: number) => {
    const config = eventRecordsQuery(options, { query });
    client.setQueryData(
      config.queryKey,
      { pages: [{ items: rows, nextCursor: null }], pageParams: [""] },
      { updatedAt },
    );
    return config;
  };
  client.getQueryCache().build(client, {
    queryKey: eventRecordKeys.list(options, { query: "pending" }),
  });
  seed("unrelated", [{ ...plannedEvent, id: "another" }], now);
  seed("old", [plannedEvent], now);
  const newer = { ...plannedEvent, version: plannedEvent.version + 1 };
  const latest = { ...newer, name: "Newest visible event" };
  seed("newer", [newer], now - 2);
  seed("latest", [latest], now - 1);
  seed("outdated", [plannedEvent], now + 1);
  const denied = seed("denied", [{ ...newer, version: newer.version + 1 }], now);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({}, { status: 403 })),
  );
  await expect(
    client.fetchInfiniteQuery({ ...denied, staleTime: 0, retry: false }),
  ).rejects.toMatchObject({ status: 403 });

  const view = renderHook(
    ({ apiUrl, userId, id }) => useEventRecord({ ...options, apiUrl, userId, enabled: false }, id),
    { wrapper, initialProps: { apiUrl: options.apiUrl, userId: options.userId, id: eventId } },
  );
  expect(view.result.current.isPlaceholderData).toBe(true);
  expect(view.result.current.data).toEqual(latest);
  for (const props of [
    { apiUrl: options.apiUrl, userId: "another-user", id: eventId },
    { apiUrl: "", userId: options.userId, id: eventId },
    { apiUrl: options.apiUrl, userId: "", id: eventId },
    { apiUrl: options.apiUrl, userId: options.userId, id: "" },
  ]) {
    view.rerender(props);
    expect(view.result.current.data).toBeUndefined();
  }
  view.unmount();
  client.clear();
});

const socialAccess = {
  canChat: true,
  canReadWall: true,
  canPost: true,
  photoUploadsAvailable: false,
  unreadChat: false,
};

it("keeps cached chat at first paint, gates Wall on state and switches to the fresher access response", async () => {
  const { client, options, wrapper } = setup();
  const now = Date.now();
  const response = Promise.withResolvers<Response>();
  const fetcher = vi.fn(async () => response.promise);
  vi.stubGlobal("fetch", fetcher);
  client.setQueryData(eventSocialAccessQueryKey(options, eventId), socialAccess, {
    updatedAt: now - 1,
  });
  const event: PlannedEventResponse = {
    ...plannedEvent,
    status: "PLANNING",
    socialAccess,
  };
  const view = renderHook(
    ({ record, enabled }: { record?: PlannedEventResponse; enabled: boolean }) =>
      useEventDetailSocialAccess({ ...options, enabled }, eventId, record, now),
    {
      wrapper,
      initialProps: { record: undefined as PlannedEventResponse | undefined, enabled: true },
    },
  );
  expect(view.result.current).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender({ record: event, enabled: true });
  expect(view.result.current).toEqual({ ...socialAccess, canReadWall: false });
  view.rerender({ record: { ...event, status: "CONFIRMED" }, enabled: false });
  expect(view.result.current).toBeUndefined();
  view.unmount();

  const confirmed = { ...event, status: "CONFIRMED" } as const;
  const reopened = renderHook(() => useEventDetailSocialAccess(options, eventId, confirmed, now), {
    wrapper,
  });
  expect(reopened.result.current).toEqual(socialAccess);
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  await act(() => response.resolve(Response.json({ ...socialAccess, unreadChat: true })));
  await waitFor(() => expect(reopened.result.current?.unreadChat).toBe(true));
  reopened.unmount();
  client.clear();
});

it.each(["readOnly", "personalAccessOnly", "sharedResultsOnly"] as const)(
  "hides social controls when either authorized snapshot is restricted by %s",
  (flag) => {
    const { client, options, wrapper } = setup();
    const now = Date.now();
    const current = { ...plannedEvent, status: "CONFIRMED", socialAccess } as const;
    const next = { ...current, version: current.version + 1 };
    const key = eventRecordKeys.list(options);
    const seed = (record: PlannedEventResponse) =>
      client.setQueryData(
        key,
        { pages: [{ items: [record], nextCursor: null }], pageParams: [""] },
        { updatedAt: now },
      );
    vi.stubGlobal("fetch", vi.fn());
    seed({ ...next, [flag]: true });
    const view = renderHook(
      ({ record }) => useEventDetailSocialAccess(options, eventId, record, now - 1),
      { wrapper, initialProps: { record: current as PlannedEventResponse } },
    );
    expect(view.result.current).toBeUndefined();
    seed(next);
    view.rerender({ record: { ...current, [flag]: true } });
    expect(view.result.current).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    view.unmount();
    client.clear();
  },
);

it.each(["revision", "access"] as const)(
  "refetches Event detail after a list %s change and lets a current denial override cache",
  async (change) => {
    const { client, options, wrapper } = setup();
    const now = Date.now();
    const record = { ...plannedEvent, status: "CONFIRMED", socialAccess } as const;
    const refreshed =
      change === "revision"
        ? { ...record, version: record.version + 1 }
        : { ...record, readOnly: true };
    client.setQueryData(eventRecordKeys.detail(options, eventId), record, { updatedAt: now - 1 });
    client.setQueryData(
      eventRecordKeys.list(options),
      { pages: [{ items: [refreshed], nextCursor: null }], pageParams: [""] },
      { updatedAt: now },
    );
    const fetcher = vi.fn(async (url: string) =>
      url.endsWith("/social") ? Response.json({}, { status: 403 }) : Response.json(refreshed),
    );
    vi.stubGlobal("fetch", fetcher);
    const detail = renderHook(() => useEventRecord(options, eventId), { wrapper });
    await waitFor(() => expect(detail.result.current.data).toEqual(refreshed));
    expect(fetcher).toHaveBeenCalledOnce();
    detail.unmount();
    client.removeQueries({ queryKey: eventRecordKeys.list(options), exact: true });

    const access = renderHook(() => useEventDetailSocialAccess(options, eventId, record, now), {
      wrapper,
    });
    expect(access.result.current?.canChat).toBe(true);
    await waitFor(() => expect(access.result.current).toBeUndefined());
    expect(fetcher.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      `/api/events/${eventId}`,
      `/api/events/${eventId}/social`,
    ]);
    access.unmount();
    client.clear();
  },
);

it("keeps compatible cached detail and social access when an unchanged list refreshes", () => {
  const { client, options, wrapper } = setup();
  const now = Date.now();
  const record = { ...plannedEvent, status: "CONFIRMED" } as const;
  client.setQueryData(eventRecordKeys.detail(options, eventId), record, { updatedAt: now - 1 });
  client.setQueryData(eventSocialAccessQueryKey(options, eventId), socialAccess);
  client.setQueryData(
    eventRecordKeys.list(options),
    { pages: [{ items: [record], nextCursor: null }], pageParams: [""] },
    { updatedAt: now },
  );
  vi.stubGlobal("fetch", vi.fn());
  const detail = renderHook(
    () => {
      const query = useEventRecord(options, eventId);
      const access = useEventDetailSocialAccess(options, eventId, query.data, query.dataUpdatedAt);
      return { query, access };
    },
    { wrapper },
  );
  expect(detail.result.current.query.data).toEqual(record);
  expect(detail.result.current.access).toEqual(socialAccess);
  expect(detail.result.current.query.fetchStatus).toBe("idle");
  expect(fetch).not.toHaveBeenCalled();
  detail.unmount();
  client.clear();
});

it("bounds retained Table participant pages before status filtering and reveals them from cache", async () => {
  const { client, options, wrapper } = setup();
  const reads = Array.from({ length: 200 }, () => vi.fn());
  const pages = reads.map((read, index) => ({
    get items() {
      read();
      return [seat(`player-${index}`)];
    },
    nextCursor: index === reads.length - 1 ? null : `cursor-${index}`,
  }));
  const key = [...eventRecordKeys.root(options), "seats", eventId, tableId, false, ""];
  client.setQueryData(key, { pages, pageParams: pages.map((_, index) => String(index)) });
  for (const read of reads) read.mockClear();
  const view = renderHook(() => useTableSeats({ ...options, enabled: false }, eventId, tableId), {
    wrapper,
  });
  expect(view.result.current.items.map((row) => row.userId)).toEqual(["player-0"]);
  expect(reads.slice(1).every((read) => !read.mock.calls.length)).toBe(true);
  const items = view.result.current.items;
  view.rerender();
  expect(view.result.current.items).toBe(items);
  await act(() => view.result.current.fetchNextPage());
  expect(view.result.current.items.map((row) => row.userId)).toEqual(["player-0", "player-1"]);
  expect(reads.slice(2).every((read) => !read.mock.calls.length)).toBe(true);
  expect(client.getQueryData<{ pages: unknown[] }>(key)?.pages).toHaveLength(200);
  view.unmount();
  const reentry = renderHook(
    () => useTableSeats({ ...options, enabled: false }, eventId, tableId),
    { wrapper },
  );
  expect(reentry.result.current.items).toHaveLength(1);
  reentry.unmount();
  client.clear();
});

it("expires successive public Available enrollments at their exact boundaries without list polling", () => {
  vi.useFakeTimers();
  const now = Date.parse("2030-01-01T12:00:00.000Z");
  vi.setSystemTime(now);
  const { client, options, wrapper } = setup();
  const row = {
    ...plannedEvent,
    groupId: "group",
    groupType: "PUBLIC" as const,
    canManage: false,
    canRegister: true,
    myRegistrations: [],
  };
  client.setQueryData(eventRecordsQuery(options, { section: "available" }).queryKey, {
    pages: [
      {
        items: [
          { ...row, id: "first", bookingClosesAt: new Date(now + 1000).toISOString() },
          { ...row, id: "second", bookingClosesAt: new Date(now + 2000).toISOString() },
        ],
        nextCursor: null,
      },
    ],
    pageParams: [""],
  });
  const view = renderHook(
    () => useEventRecords({ ...options, enabled: false }, { section: "available" }),
    { wrapper },
  );
  expect(view.result.current.items.map((row) => row.id)).toEqual(["first", "second"]);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(view.result.current.items.map((row) => row.id)).toEqual(["second"]);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(view.result.current.items).toEqual([]);
  expect(options.getToken).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
});
it("canonicalizes equivalent first-page keys and scopes identities by API/user/resource", () => {
  const { options: o } = setup();
  expect(eventRecordsQuery(o).queryKey).toEqual(
    eventRecordsQuery(o, { query: "", periods: ["future", "past"] }).queryKey,
  );
  expect(recordTablesQuery(o, null).queryKey).toEqual(
    recordTablesQuery(o, null, { query: "", periods: ["past", "future"] }).queryKey,
  );
  expect(
    eventRecordsQuery(o, { statuses: ["TERMINATED", "CONFIRMED", "PLANNING"] }).queryKey,
  ).toEqual(eventRecordsQuery(o).queryKey);
  expect(
    recordTablesQuery(o, null, { statuses: ["PLANNING", "TERMINATED", "CONFIRMED"] }).queryKey,
  ).toEqual(recordTablesQuery(o, null).queryKey);
  expect(eventRecordsQuery(o, { statuses: [] }).queryKey).not.toEqual(
    eventRecordsQuery(o).queryKey,
  );
  expect(recordTablesQuery(o, null, { statuses: ["CONFIRMED"] }).queryKey).toEqual(
    recordTablesQuery(o, null, { statuses: ["PLANNING"] }).queryKey,
  );
  expect(recordTablesQuery(o, eventId, { statuses: ["CONFIRMED"] }).queryKey).toEqual(
    recordTablesQuery(o, eventId, { statuses: ["PLANNING"] }).queryKey,
  );
  expect(eventRecordsQuery({ ...o, userId: "other" }).queryKey).not.toEqual(
    eventRecordsQuery(o).queryKey,
  );
  expect(recordTablesQuery(o, eventId, { periods: ["past"] }).queryKey).toEqual(
    recordTablesQuery(o, eventId, { periods: ["future"] }).queryKey,
  );
  expect(eventRecordsQuery(o, { section: "available" }).queryKey).not.toEqual(
    eventRecordsQuery(o).queryKey,
  );
  expect(recordTablesQuery(o, null, { section: "mine" }).queryKey).not.toEqual(
    recordTablesQuery(o, null).queryKey,
  );
  expect(recordTablesQuery(o, null, { section: "waiting" }).queryKey).not.toEqual(
    recordTablesQuery(o, null).queryKey,
  );
  expect(eventRecordsQuery(o, { groupId: "group", section: "available" }).queryKey).toEqual(
    eventRecordsQuery(o, { groupId: "group" }).queryKey,
  );
  expect(recordTablesQuery(o, eventId, { section: "waiting" }).queryKey).toEqual(
    recordTablesQuery(o, eventId).queryKey,
  );
});
it("removes lifecycle-changed cached rows immediately without changing other filtered scopes", async () => {
  const { client, options, wrapper } = setup(),
    filters = { statuses: ["PLANNING"] as const };
  const eventKey = eventRecordsQuery(options, filters).queryKey,
    tableKey = recordTablesQuery(options, null, filters).queryKey;
  const event = { ...plannedEvent, myRegistrations: [seat("owner")] },
    table = { ...plannedTable, myRegistration: seat("owner") };
  client.setQueryData(eventKey, {
    pages: [{ items: [event], nextCursor: null }],
    pageParams: [""],
  });
  client.setQueryData(tableKey, {
    pages: [{ items: [table], nextCursor: null }],
    pageParams: [""],
  });
  const events = renderHook(() => useEventRecords({ ...options, enabled: false }, filters), {
    wrapper,
  });
  const tables = renderHook(() => useRecordTables({ ...options, enabled: false }, null, filters), {
    wrapper,
  });
  expect(events.result.current.items).toHaveLength(1);
  expect(tables.result.current.items).toHaveLength(0);
  act(() => {
    client.setQueryData(eventKey, {
      pages: [{ items: [{ ...event, status: "CONFIRMED" }], nextCursor: null }],
      pageParams: [""],
    });
    client.setQueryData(tableKey, {
      pages: [
        {
          items: [
            {
              ...table,
              eventStatus: "CONFIRMED",
              confirmed: {
                gameId: 1,
                playerIds: ["owner", "guest"],
                startsAt: "2030-06-03T18:00:00Z",
              },
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [""],
    });
  });
  await waitFor(() => expect(events.result.current.items).toEqual([]));
  expect(tables.result.current.items).toEqual([]);
});
it("does not borrow a legacy seat-only cache for the combined personal list and sends no section", async () => {
  const { client, options, wrapper } = setup();
  const pending = {
    ...plannedTable,
    id: "pending",
    myRegistration: { ...seat("owner"), status: "PENDING" as const },
  };
  client.setQueryData(recordTablesQuery(options, null, { section: "mine" }).queryKey, {
    pages: [{ items: [plannedTable], nextCursor: null }],
    pageParams: [""],
  });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    expect(u.searchParams.has("section")).toBe(false);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    return Response.json({ items: [pending], nextCursor: null });
  });
  vi.stubGlobal("fetch", fetch);
  const q = renderHook(() => useRecordTables(options, null), { wrapper });
  expect(q.result.current.items).toEqual([]);
  await waitFor(() => expect(q.result.current.isSuccess).toBe(true));
  expect(q.result.current.items).toEqual([]);
  expect(options.getToken).toHaveBeenCalledTimes(1);
});

it("source-pages event lists with fresh credentials and abortable requests", async () => {
  const { options, wrapper } = setup(),
    fetch = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(
        JSON.stringify({
          items: [plannedEvent],
          nextCursor: url.includes("cursor=") ? null : "next",
        }),
      );
    });
  vi.stubGlobal("fetch", fetch);
  const q = renderHook(
    () => useEventRecords(options, { groupId: "group", periods: ["future"], query: "club" }),
    { wrapper },
  );
  await waitFor(() => expect(q.result.current.items).toHaveLength(1));
  await act(async () => {
    await q.result.current.fetchNextPage();
  });
  await waitFor(() => expect(q.result.current.items).toHaveLength(2));
  expect(options.getToken).toHaveBeenCalledTimes(2);
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get("groupId")).toBe("group");
});
it("retains list summary while fetching missing event agreement/detail and never treats summary as fresh detail", async () => {
  const { client, options, wrapper } = setup();
  client.setQueryData(eventRecordsQuery(options).queryKey, {
    pages: [{ items: [{ ...plannedEvent, agreement: undefined }], nextCursor: null }],
    pageParams: [""],
  });
  let done!: (v: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          done = resolve;
        }),
    ),
  );
  const q = renderHook(() => useEventRecord(options, eventId), { wrapper });
  expect(q.result.current.data?.name).toBe(plannedEvent.name);
  expect(q.result.current.isPlaceholderData).toBe(true);
  await waitFor(() => expect(done).toBeDefined());
  await act(async () => {
    done(new Response(JSON.stringify(plannedEvent)));
  });
  await waitFor(() => expect(q.result.current.isPlaceholderData).toBe(false));
  expect(q.result.current.data?.agreement).toBeDefined();
});
it("seeds complete table metadata from cached first pages without a duplicate request, but fetches missing immutable result profiles", async () => {
  const { client, options, wrapper } = setup();
  client.setQueryData(recordTablesQuery(options, null).queryKey, {
    pages: [
      {
        items: [
          { ...plannedTable, gameVoteCounts: { "1": { YES: 0, NO: 0, IF_NEEDED: 0, UNKNOWN: 1 } } },
        ],
        nextCursor: null,
      },
    ],
    pageParams: [""],
  });
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ ...plannedTable, eventStatus: "TERMINATED", resultProfiles: [] }),
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const initial = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  expect(initial.result.current.data?.name).toBe(plannedTable.name);
  expect(initial.result.current.isPlaceholderData).toBe(false);
  await act(async () => Promise.resolve());
  expect(fetch).not.toHaveBeenCalled();
  initial.unmount();
  client.removeQueries({ queryKey: eventRecordKeys.table(options, eventId, tableId) });
  client.setQueryData(recordTablesQuery(options, null).queryKey, {
    pages: [{ items: [{ ...plannedTable, eventStatus: "TERMINATED" }], nextCursor: null }],
    pageParams: [""],
  });
  const final = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  await waitFor(() => expect(final.result.current.data?.resultProfiles).toEqual([]));
  expect(fetch).toHaveBeenCalledOnce();
});
it("revalidates invalidated Table-list seeds instead of reviving a fresh-looking old invitation", async () => {
  const { client, options, wrapper } = setup();
  const key = recordTablesQuery(options, null).queryKey;
  const cached = { ...plannedTable, gameVoteCounts: {} };
  client.setQueryData(key, {
    pages: [{ items: [cached], nextCursor: null }],
    pageParams: [""],
  });
  await client.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
  const invitation = { ...seat("owner"), status: "PENDING" as const };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ...cached, myRegistration: invitation, canRespond: true })),
  );
  const hook = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  expect(hook.result.current.data?.name).toBe(plannedTable.name);
  await waitFor(() => expect(hook.result.current.data?.myRegistration).toEqual(invitation));
  expect(fetch).toHaveBeenCalledOnce();
  hook.unmount();
  client.clear();
});
it("does not absorb an optimistic Table-list projection into a newly opened detail", async () => {
  const { client, options, wrapper } = setup();
  const key = recordTablesQuery(options, null).queryKey;
  client.setQueryData(key, {
    pages: [{ items: [{ ...plannedTable, gameVoteCounts: {} }], nextCursor: null }],
    pageParams: [""],
  });
  const operation = await beginOptimisticOperation(
    client,
    [...eventRecordKeys.root(options), eventId],
    { queryKey: eventRecordKeys.root(options) },
    (data) =>
      mapCommunityCache<PlannedTableResponse>(data, (row) => ({ ...row, canRegister: false })),
  );
  const hook = renderHook(() => useRecordTable({ ...options, enabled: false }, eventId, tableId), {
    wrapper,
  });
  expect(hook.result.current.data?.canRegister).toBe(false);
  act(() => operation.rollback());
  await waitFor(() => expect(hook.result.current.data?.canRegister).toBe(true));
  hook.unmount();
  client.clear();
});
it("retains cached table fields while fetching missing vote totals instead of treating a list summary as complete", async () => {
  const { client, options, wrapper } = setup();
  client.setQueryData(recordTablesQuery(options, eventId).queryKey, {
    pages: [{ items: [plannedTable], nextCursor: null }],
    pageParams: [""],
  });
  let respond: ((value: Response) => void) | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    ),
  );
  const q = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  expect(q.result.current.data?.name).toBe(plannedTable.name);
  expect(q.result.current.isPlaceholderData).toBe(true);
  await waitFor(() => expect(respond).toBeTypeOf("function"));
  if (!respond) throw new Error("Missing table request");
  const finish = respond;
  const counts = { "1": { YES: 1, NO: 0, IF_NEEDED: 0, UNKNOWN: 0 } };
  await act(async () =>
    finish(new Response(JSON.stringify({ ...plannedTable, gameVoteCounts: counts }))),
  );
  await waitFor(() => expect(q.result.current.isPlaceholderData).toBe(false));
  expect(q.result.current.data?.gameVoteCounts).toEqual(counts);
});
it("fetches named votes when an accepted player's list snapshot has only counts", async () => {
  const { client, options, wrapper } = setup();
  const cached = {
    ...plannedTable,
    games: [{ gameId: 1 }, { gameId: 2 }],
    gameVoteCounts: { "1": { YES: 1, NO: 0, IF_NEEDED: 0, UNKNOWN: 0 } },
    myRegistration: seat("owner"),
  };
  client.setQueryData(recordTablesQuery(options, eventId).queryKey, {
    pages: [{ items: [cached], nextCursor: null }],
    pageParams: [""],
  });
  const gameVoteVoters = {
    "1": {
      YES: [{ userId: "owner", name: "Owner", username: null, avatarUrl: null }],
      IF_NEEDED: [],
      NO: [],
    },
  };
  const fetch = vi.fn(async () => Response.json({ ...cached, gameVoteVoters }));
  vi.stubGlobal("fetch", fetch);
  const view = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  expect(view.result.current.data?.name).toBe(cached.name);
  expect(view.result.current.isPlaceholderData).toBe(true);
  await waitFor(() => expect(view.result.current.data?.gameVoteVoters).toEqual(gameVoteVoters));
  expect(fetch).toHaveBeenCalledOnce();
  view.unmount();
  client.clear();
});
it("keeps paged accepted/pending seats distinct and filters optimistic cancellation without fabricating missing rows", async () => {
  const { options, wrapper } = setup();
  const accepted = seat("guest"),
    cancelled = { ...seat("cancelled"), status: "CANCELLED" };
  const fetch = vi.fn(
    async (_url: string) =>
      new Response(JSON.stringify({ items: [accepted, cancelled], nextCursor: null })),
  );
  vi.stubGlobal("fetch", fetch);
  const q = renderHook(() => useTableSeats(options, eventId, tableId), { wrapper });
  await waitFor(() => expect(q.result.current.items).toHaveLength(1));
  expect(q.result.current.items[0].userId).toBe("guest");
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get("pending")).toBe("false");
});
it("keys History ordering separately while preserving the default warmup and personal sections", () => {
  const { options } = setup();
  const date = recordTablesQuery(options, null, {
    order: { sort: "date", direction: "desc" },
  });
  const players = recordTablesQuery(options, null, {
    order: { sort: "participants", direction: "desc" },
  });
  expect(date.queryKey).toEqual(recordTablesQuery(options, null).queryKey);
  expect(players.queryKey).not.toEqual(date.queryKey);
  expect(
    recordTablesQuery(options, eventId, {
      order: { sort: "participants", direction: "asc" },
    }).queryKey,
  ).toEqual(recordTablesQuery(options, eventId).queryKey);
  expect(
    recordTablesQuery(options, null, {
      section: "mine",
      order: { sort: "participants", direction: "asc" },
    }).queryKey,
  ).toEqual(recordTablesQuery(options, null, { section: "mine" }).queryKey);
});

it("keeps network failures observable, does not fetch disabled identities and pages personal versus event table endpoints", async () => {
  const { options, wrapper } = setup();
  const fetch = vi.fn(async (_url: string) => new Response("{}", { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  renderHook(() => useEventRecords({ ...options, enabled: false }), { wrapper });
  renderHook(() => useRecordTable({ ...options, userId: null }, eventId, tableId), { wrapper });
  expect(fetch).not.toHaveBeenCalled();
  const q = renderHook(() => useRecordTables(options, null, { periods: [], query: "table" }), {
    wrapper,
  });
  await waitFor(() => expect(q.result.current.isError).toBe(true));
  expect(String(fetch.mock.calls[0][0])).toContain("/api/tables?");
});

it.each(["event", "table", "events", "tables"] as const)(
  "reconciles verified %s personal access through its actual query factory",
  async (kind) => {
    const { client, options } = setup();
    const groupKey = ["groups", options.apiUrl, options.userId, "people", "revoked-group"];
    const otherKey = ["groups", options.apiUrl, options.userId, "people", "other-group"];
    client.setQueryData(groupKey, { items: [{ email: "private-member" }] });
    client.setQueryData(otherKey, { items: [{ userId: "allowed" }] });
    const row = {
      ...(kind === "table" || kind === "tables" ? plannedTable : plannedEvent),
      groupId: null,
      personalAccessOnly: true,
      readOnly: true,
      canManage: false,
      accessRevokedGroupId: "revoked-group",
    };
    const result =
      kind === "events" || kind === "tables" ? { items: [row], nextCursor: null } : row;
    const fetcher = vi.fn(async () => new Response(JSON.stringify(result), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const query =
      kind === "event"
        ? eventRecordQuery(options, eventId)
        : kind === "table"
          ? recordTableQuery(options, eventId, tableId)
          : kind === "events"
            ? eventRecordsQuery(options)
            : recordTablesQuery(options, null);
    if (kind === "events")
      await client.fetchInfiniteQuery(eventRecordsQuery(options)).catch(() => undefined);
    else if (kind === "tables")
      await client.fetchInfiniteQuery(recordTablesQuery(options, null)).catch(() => undefined);
    else if (kind === "event")
      await client.fetchQuery(eventRecordQuery(options, eventId)).catch(() => undefined);
    else
      await client.fetchQuery(recordTableQuery(options, eventId, tableId)).catch(() => undefined);
    expect(client.getQueryData(query.queryKey)).toEqual(
      kind === "events" || kind === "tables" ? { pages: [result], pageParams: [""] } : result,
    );
    expect(client.getQueryData(groupKey)).toBeUndefined();
    expect(client.getQueryData(otherKey)).toEqual({ items: [{ userId: "allowed" }] });
    expect(options.getToken).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    client.clear();
  },
);

it("filters public Event data by status after an otherwise matching cached row changed phase", () => {
  const { client, options, wrapper } = setup();
  const filters = {
    groupId: plannedEvent.groupId ?? "owned-group",
    statuses: ["PLANNING"] as const,
  };
  const current = { ...plannedEvent, groupId: filters.groupId };
  const changed = { ...current, id: "changed-event", status: "CONFIRMED" as const };
  client.setQueryData(eventRecordsQuery(options, filters).queryKey, {
    pages: [{ items: [current, changed], nextCursor: null }],
    pageParams: [""],
  });
  const { result } = renderHook(() => useEventRecords({ ...options, enabled: false }, filters), {
    wrapper,
  });
  expect(result.current.items.map(({ id }) => id)).toEqual([current.id]);
});

it("uses an explicit personal section and omits cached rows with a different Table status", () => {
  const { client, options, wrapper } = setup();
  const filters = { section: "mine" as const, statuses: ["CONFIRMED"] as const };
  const owned = {
    ...plannedTable,
    eventStatus: "CONFIRMED" as const,
    confirmed: { gameId: 1, playerIds: ["owner"], startsAt: "2030-06-03T18:00:00Z" },
  };
  const foreign = {
    ...owned,
    id: "another-table",
    confirmed: { ...owned.confirmed, playerIds: ["guest"] },
  };
  const closed = { ...owned, id: "closed-table", eventStatus: "TERMINATED" as const };
  client.setQueryData(recordTablesQuery(options, null, filters).queryKey, {
    pages: [{ items: [closed, foreign, owned], nextCursor: null }],
    pageParams: [""],
  });
  const { result } = renderHook(
    () => useRecordTables({ ...options, enabled: false }, null, filters),
    { wrapper },
  );
  expect(result.current.items.map(({ id }) => id)).toEqual([owned.id]);
});

it("uses immutable results already present in the opening history summary without a duplicate read", async () => {
  const { client, options, wrapper } = setup();
  const finished = {
    ...plannedTable,
    eventStatus: "TERMINATED" as const,
    gameVoteCounts: {},
    gameVoteVoters: {},
    resultProfiles: [],
  };
  const key = recordTablesQuery(options, null).queryKey;
  client.setQueryData(key, {
    pages: [{ items: [{ ...finished, eventId: "wrong-event" }, finished], nextCursor: null }],
    pageParams: [""],
  });
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { result } = renderHook(() => useRecordTable(options, eventId, tableId), { wrapper });
  expect(result.current.isPlaceholderData).toBe(false);
  expect(result.current.data).toEqual(finished);
  await act(async () => {});
  expect(request).not.toHaveBeenCalled();
});
