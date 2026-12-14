import {
  clearSessionQueryCache,
  eventRecordKeys,
  tableGuestVotesQuery,
  useTableGuestActions,
} from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { eventId, optionId, plannedTable, seat, tableId } from "@/test-fixtures/eventRecords";

const options = {
  apiUrl: "https://guest-host.test",
  userId: "owner",
  getToken: async () => "event-manager",
};
const collection = `/api/events/${eventId}/tables/${tableId}/guests`;
const guest = {
  ...seat("guest"),
  kind: "GUEST",
  guestName: "Guest Alice",
  seatIndex: 0,
  eventVersion: 2,
};
const clients: QueryClient[] = [];
const details = { name: "Guest Alice" };

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const feedback = { onOptimisticUpdate: vi.fn(), onSuccess: vi.fn(), onError: vi.fn() };
  return {
    client,
    feedback,
    ...renderHook(() => useTableGuestActions({ ...options, feedback }, eventId, tableId), {
      wrapper,
    }),
  };
}

function transport(reply: (init?: RequestInit) => Promise<Response> | Response) {
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    expect(new URL(url).origin).toBe(options.apiUrl);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer event-manager");
    return reply(init);
  });
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) clearSessionQueryCache(client);
  vi.unstubAllGlobals();
});

it("keeps one registration in flight, retries with the same receipt ID, and starts a new request after success", async () => {
  const { result, feedback } = setup();
  const responses: ((response: Response) => void)[] = [];
  const send = transport(() => new Promise<Response>((resolve) => responses.push(resolve)));
  const onSaved = vi.fn();
  const untouched = vi.fn();

  act(() => {
    result.current.addGuest(details, onSaved);
    result.current.addGuest({ name: "Another guest" }, untouched);
  });
  await waitFor(() => expect(responses).toHaveLength(1));
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledExactlyOnceWith("add_table_guest");
  expect(feedback.onSuccess).not.toHaveBeenCalled();
  await act(() => responses[0](Response.json({ error: "UNAVAILABLE" }, { status: 503 })));
  await waitFor(() => expect(result.current.add.isError).toBe(true));
  expect(feedback.onError).toHaveBeenCalledExactlyOnceWith(
    expect.any(Error),
    "verify_saved_changes",
  );

  act(() => result.current.addGuest(details, onSaved));
  await waitFor(() => expect(responses).toHaveLength(2));
  await act(() =>
    responses[1](
      Response.json({ ...guest, id: JSON.parse(String(send.mock.calls[1][1]?.body)).requestId }),
    ),
  );
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());

  act(() => result.current.addGuest(details, onSaved));
  await waitFor(() => expect(responses).toHaveLength(3));
  await act(() =>
    responses[2](
      Response.json({ ...guest, id: JSON.parse(String(send.mock.calls[2][1]?.body)).requestId }),
    ),
  );
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledTimes(3);
  expect(feedback.onSuccess).not.toHaveBeenCalled();

  const bodies = send.mock.calls.map(([url, init]) => {
    expect(new URL(url).pathname).toBe(collection);
    expect(init?.method).toBe("POST");
    return JSON.parse(String(init?.body));
  });
  expect(bodies[0]).toMatchObject({ ...details, requestId: expect.any(String) });
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[2].requestId).not.toBe(bodies[0].requestId);
  expect(untouched).not.toHaveBeenCalled();
});

it.each([{ name: "Guest Bea" }, { ...details, email: "alice@example.test" }])(
  "assigns a new request ID after an ambiguous failure if the guest details change to %j",
  async (changed) => {
    const { result } = setup();
    const send = transport(() => Response.json({ error: "UNAVAILABLE" }, { status: 503 }));
    const onSaved = vi.fn();
    act(() => result.current.addGuest(details, onSaved));
    await waitFor(() => expect(result.current.add.isError).toBe(true));
    act(() => result.current.addGuest(changed, onSaved));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.add.isError).toBe(true));
    const [first, updated] = send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(updated).toMatchObject(changed);
    expect(updated.requestId).not.toBe(first.requestId);
    expect(onSaved).not.toHaveBeenCalled();
  },
);

it("writes only preferences and invalidates related owned records after an acknowledged vote", async () => {
  const { client, result } = setup();
  const same = [
    eventRecordKeys.list(options),
    eventRecordKeys.tables(options, null),
    eventRecordKeys.tables(options, eventId),
  ];
  const other = [
    eventRecordKeys.detail(options, "another-event"),
    eventRecordKeys.detail({ ...options, userId: "other-user" }, eventId),
    eventRecordKeys.detail({ ...options, apiUrl: "https://other-api.test" }, eventId),
  ];
  for (const key of [...same, ...other]) client.setQueryData(key, { receipt: true });
  const response = { guestName: details.name, dateVotes: {}, locationVotes: {}, gameVotes: {} };
  const send = transport(() => Response.json(response));
  const votes = [{ kind: "game" as const, tableId, gameId: 1, vote: "YES" as const }];

  await act(async () => {
    expect(await result.current.vote.mutateAsync({ registrationId: "guest/one", votes })).toEqual(
      response,
    );
  });
  const [[url, init]] = send.mock.calls;
  expect(new URL(url).pathname).toBe(`${collection}/guest%2Fone/votes`);
  expect(JSON.parse(String(init?.body))).toEqual({ votes });
  for (const key of same) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of other) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});

it("projects guest preferences during the request and keeps the accepted server receipt", async () => {
  const { client, result, feedback } = setup();
  const registrationId = "guest/one";
  const { queryKey } = tableGuestVotesQuery(options, eventId, tableId, registrationId);
  const initial = { guestName: details.name, dateVotes: {}, locationVotes: {}, gameVotes: {} };
  client.setQueryData(queryKey, initial);
  let reply!: (response: Response) => void;
  transport(
    () =>
      new Promise((resolve) => {
        reply = resolve;
      }),
  );
  act(() =>
    result.current.vote.mutate({
      registrationId,
      votes: [
        { kind: "game", tableId, gameId: 1, vote: "YES" },
        { kind: "date", optionId, vote: "IF_NEEDED" },
        { kind: "location", optionId, vote: "NO" },
      ],
    }),
  );
  await waitFor(() =>
    expect(client.getQueryData(queryKey)).toEqual({
      ...initial,
      gameVotes: { "1": "YES" },
      dateVotes: { [optionId]: "IF_NEEDED" },
      locationVotes: { [optionId]: "NO" },
    }),
  );
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledExactlyOnceWith("set_event_vote");
  const saved = { ...initial, gameVotes: { "1": "IF_NEEDED" } };
  await act(() => reply(Response.json(saved)));
  await waitFor(() => expect(result.current.vote.isSuccess).toBe(true));
  expect(client.getQueryData(queryKey)).toEqual(saved);
  expect(feedback.onSuccess).not.toHaveBeenCalled();
});

const managed = { ...plannedTable, canManage: true };
const rosterKey = [...eventRecordKeys.root(options), "seats", eventId, tableId, false, ""];
const guestRequestId = "00000000-0000-4000-8000-000000000001";
const guestReceipt = { ...guest, id: guestRequestId, userId: `guest:${guestRequestId}` };
const initialSeat = { ...seat("first"), seatIndex: 1 };
const firstPage = { items: [initialSeat], nextCursor: null };
const roster = { pages: [firstPage], pageParams: [undefined] };

it.each([0, null])(
  "hydrates a complete manager roster after a guest receipt with seat %s",
  async (seatIndex) => {
    const { client, result } = setup();
    const tableKey = eventRecordKeys.table(options, eventId, tableId);
    const filteredKey = [...rosterKey.slice(0, -1), "first"];
    client.setQueryData(tableKey, managed);
    client.setQueryData(rosterKey, roster);
    client.setQueryData(filteredKey, roster);
    const receipt = { ...guestReceipt, seatIndex };
    transport(() => Response.json(receipt));

    await act(async () => {
      await result.current.add.mutateAsync({ ...details, requestId: guestRequestId });
    });
    expect(client.getQueryData(rosterKey)).toEqual({
      ...roster,
      pages: [
        {
          ...firstPage,
          items: [
            initialSeat,
            expect.objectContaining({
              id: receipt.id,
              position: seatIndex === null ? "WAITING" : "SEATED",
              seatIndex,
              name: details.name,
              username: null,
              avatarUrl: null,
            }),
          ],
        },
      ],
    });
    expect(client.getQueryData(filteredKey)).toEqual(roster);
  },
);

it.each([
  ["missing table", undefined, roster],
  ["lost manager access", { ...managed, canManage: false }, roster],
  ["already confirmed table", { ...managed, eventStatus: "CONFIRMED" }, roster],
  ["more recent table", { ...managed, eventVersion: 3 }, roster],
  ["cold roster", managed, undefined],
  [
    "partially loaded roster",
    managed,
    { ...roster, pages: [{ ...firstPage, nextCursor: "more" }] },
  ],
  [
    "multi-page roster",
    managed,
    { pages: [firstPage, firstPage], pageParams: [undefined, "more"] },
  ],
  [
    "matching guest",
    managed,
    { ...roster, pages: [{ ...firstPage, items: [{ ...initialSeat, id: guestRequestId }] }] },
  ],
  [
    "occupied seat",
    managed,
    { ...roster, pages: [{ ...firstPage, items: [{ ...initialSeat, seatIndex: 0 }] }] },
  ],
])("keeps the authoritative snapshot with %s", async (_label, table, cached) => {
  const { client, result } = setup();
  client.setQueryData(eventRecordKeys.table(options, eventId, tableId), table);
  client.setQueryData(rosterKey, cached);
  transport(() => Response.json(guestReceipt));
  await act(async () => {
    await result.current.add.mutateAsync({ ...details, requestId: guestRequestId });
  });
  expect(client.getQueryData(rosterKey)).toEqual(cached);
});

it.each([
  { id: optionId },
  { eventId: optionId },
  { tableId: optionId },
  { kind: "SELF" },
  { status: "PENDING" },
  { guestName: "Another guest" },
  { seatIndex: undefined },
])("rejects an invalid guest receipt without replacing the roster (%j)", async (invalid) => {
  const { client, result } = setup();
  client.setQueryData(eventRecordKeys.table(options, eventId, tableId), managed);
  client.setQueryData(rosterKey, roster);
  transport(() => Response.json({ ...guestReceipt, ...invalid }));
  await act(async () => {
    await expect(
      result.current.add.mutateAsync({ ...details, requestId: guestRequestId }),
    ).rejects.toThrow("MUTATION_READ_UNVERIFIED");
  });
  expect(client.getQueryData(rosterKey)).toEqual(roster);
});

it("rolls back a rejected guest ballot and preserves other guest preferences", async () => {
  const { client, result, feedback } = setup();
  const registrationId = "guest/one";
  const { queryKey } = tableGuestVotesQuery(options, eventId, tableId, registrationId);
  const otherKey = tableGuestVotesQuery(options, eventId, tableId, "guest/two").queryKey;
  const initial = { guestName: details.name, dateVotes: {}, locationVotes: {}, gameVotes: {} };
  const other = { ...initial, guestName: "Guest Bea" };
  client.setQueryData(queryKey, initial);
  client.setQueryData(otherKey, other);
  feedback.onError.mockImplementation(() => expect(client.getQueryData(queryKey)).toEqual(initial));
  let reply!: (response: Response) => void;
  transport(
    () =>
      new Promise((resolve) => {
        reply = resolve;
      }),
  );
  act(() =>
    result.current.vote.mutate({
      registrationId,
      votes: [{ kind: "game", tableId, gameId: 1, vote: "YES" }],
    }),
  );
  await waitFor(() =>
    expect(client.getQueryData(queryKey)).toEqual({ ...initial, gameVotes: { 1: "YES" } }),
  );
  expect(client.getQueryData(otherKey)).toEqual(other);
  await act(() => reply(Response.json({ error: "INVALID_VOTE" }, { status: 400 })));
  await waitFor(() => expect(result.current.vote.isError).toBe(true));
  expect(client.getQueryData(queryKey)).toEqual(initial);
  expect(client.getQueryData(otherKey)).toEqual(other);
  expect(feedback.onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), "set_event_vote", {
    rolledBack: true,
  });
});

it("reports a rejected guest vote without claiming a cold cache was restored", async () => {
  const { result, feedback } = setup();
  transport(() => Response.json({ error: "INVALID_VOTE" }, { status: 400 }));
  await act(async () => {
    await expect(
      result.current.vote.mutateAsync({
        registrationId: "guest/one",
        votes: [{ kind: "game", tableId, gameId: 1, vote: "YES" }],
      }),
    ).rejects.toThrow("INVALID_VOTE");
  });
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledExactlyOnceWith("set_event_vote");
  expect(feedback.onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), "set_event_vote");
});

it("reports an authentication failure without claiming the removed guest data was restored", async () => {
  const { client, result, feedback } = setup();
  const registrationId = "guest/one";
  const { queryKey } = tableGuestVotesQuery(options, eventId, tableId, registrationId);
  client.setQueryData(queryKey, {
    guestName: details.name,
    dateVotes: {},
    locationVotes: {},
    gameVotes: {},
  });
  transport(() => Response.json({ error: "UNAUTHORIZED" }, { status: 401 }));
  await act(async () => {
    await expect(
      result.current.vote.mutateAsync({
        registrationId,
        votes: [{ kind: "game", tableId, gameId: 1, vote: "YES" }],
      }),
    ).rejects.toThrow("UNAUTHORIZED");
  });
  expect(client.getQueryData(queryKey)).toBeUndefined();
  expect(feedback.onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), "set_event_vote");
});

it.each(["add", "vote"] as const)(
  "drops a delayed %s receipt after the session owner has been cleared",
  async (kind) => {
    const { client, result, feedback } = setup();
    let respond: (response: Response) => void = () => {};
    const send = transport(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    const onSaved = vi.fn();
    act(() => {
      if (kind === "add") result.current.addGuest(details, onSaved);
      else result.current.vote.mutate({ registrationId: "guest-one", votes: [] });
    });
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    await act(async () => {
      clearSessionQueryCache(client);
      respond(Response.json(guest));
    });
    await waitFor(() => expect(result.current[kind].error?.message).toBe("MUTATION_OWNER_CHANGED"));
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(feedback.onError).not.toHaveBeenCalled();
    expect(feedback.onSuccess).not.toHaveBeenCalled();
  },
);

it.each([
  [{ ...options, userId: "" }, "guest"],
  [{ ...options, apiUrl: "" }, "guest"],
  [{ ...options, enabled: false }, "guest"],
  [options, ""],
] as const)("disables receipt reads for an incomplete or disabled query (%j, %s)", (owner, id) => {
  expect(tableGuestVotesQuery(owner, eventId, tableId, id).enabled).toBe(false);
});
