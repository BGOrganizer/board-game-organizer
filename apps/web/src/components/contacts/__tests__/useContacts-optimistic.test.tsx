import { type ContactUser, groupRecordKeys, useContacts } from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const apiUrl = "https://api.example.test";
const token = "viewer";
const feedback = {
  onOptimisticUpdate: vi.fn(),
  onSuccess: vi.fn(),
  onError: vi.fn(),
};

const target: ContactUser = {
  id: "target",
  name: "Target",
  email: "target@example.com",
  avatarUrl: null,
  presence: { online: false, lastActiveAt: "2026-01-01T00:00:00.000Z" },
};

function Harness() {
  const contacts = useContacts(apiUrl, token, undefined, undefined, "viewer", feedback);
  return (
    <>
      <output data-testid="sent">
        {(contacts.sent.data ?? []).map((row) => row.profile?.id).join(",")}
      </output>
      <output data-testid="has-contacts">
        {String(contacts.suggestions.data?.hasContacts ?? false)}
      </output>
      <button
        type="button"
        onClick={() =>
          contacts.friendRequest.mutate({ targetUserId: target.id, targetUser: target })
        }
      >
        Send
      </button>
      <button
        type="button"
        onClick={() => contacts.unfriend.mutate({ targetUserId: target.id, targetUser: target })}
      >
        Unfriend
      </button>
      <button
        type="button"
        onClick={() => contacts.syncContacts.mutate({ emails: [], phoneNumbers: [] })}
      >
        Sync
      </button>
      {contacts.friendRequest.isError ? <p role="alert">Failed</p> : null}
      {contacts.syncContacts.isError ? <p role="alert">Sync failed</p> : null}
    </>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("reconciles an acknowledged empty snapshot even when background suggestions cannot be refreshed", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ["contacts", "suggestions", apiUrl, token, "device", "pages-v2"];
  client.setQueryData(key, {
    pages: [{ users: [], hasContacts: true, nextCursor: null }],
    pageParams: [""],
  });
  let saved = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        saved = true;
        return Response.json({
          stored: 0,
          users: [],
          registeredIdentifiers: { emails: [], phoneNumbers: [] },
        });
      }
      if (String(input).includes("suggestions")) {
        if (saved) throw new Error("background unavailable");
        return Response.json({ users: [], hasContacts: true });
      }
      return Response.json([]);
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));
  await waitFor(() => expect(feedback.onOptimisticUpdate).toHaveBeenCalledWith("sync_contacts"));
  await waitFor(() => expect(client.getQueryState(key)?.status).toBe("error"));
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledOnce();
  expect(feedback.onSuccess).not.toHaveBeenCalled();
  expect(screen.getByTestId("has-contacts").textContent).toBe("false");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("optimistically marks contact sync and rolls it back on failure", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["contacts", "suggestions", apiUrl, token, "device", "pages-v2"], {
    pages: [{ users: [], hasContacts: false, nextCursor: null }],
    pageParams: [""],
  });

  let failRequest = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Promise<Response>((_resolve, reject) => {
          failRequest = () => reject(new Error("network failed"));
        });
      }
      const body = String(input).includes("suggestions") ? { users: [], hasContacts: false } : [];
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );

  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));

  await waitFor(() => expect(screen.getByTestId("has-contacts").textContent).toBe("true"));
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledWith("sync_contacts");
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledOnce();
  expect(feedback.onSuccess).not.toHaveBeenCalled();
  failRequest();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Sync failed"));
  expect(screen.getByTestId("has-contacts").textContent).toBe("false");
  expect(feedback.onError).toHaveBeenCalledWith(expect.any(Error), "verify_saved_changes");
});

it("revalidates friend-scoped results and group discovery after changes by the same account", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const shared = ["events", apiUrl, "viewer", "detail", "shared"],
    table = ["events", apiUrl, "viewer", "table", "shared", "table"];
  const unrelated = ["events", apiUrl, "viewer", "detail", "ordinary"],
    other = ["events", apiUrl, "other", "detail", "shared"],
    otherApi = ["events", "https://other.test", "viewer", "detail", "shared"];
  for (const key of [shared, table, other, otherApi])
    client.setQueryData(key, { sharedResultsOnly: true });
  client.setQueryData(unrelated, { sharedResultsOnly: false });
  const groupOwner = { apiUrl, userId: "viewer" };
  const ownSearch = groupRecordKeys.list(
    groupOwner,
    "public",
    "",
    undefined,
    undefined,
    undefined,
    { friends: true },
  );
  const otherSearch = groupRecordKeys.list(
    { ...groupOwner, userId: "other" },
    "public",
    "",
    undefined,
    undefined,
    undefined,
    { friends: true },
  );
  const ownedGroups = groupRecordKeys.list(groupOwner, "mine");
  for (const key of [ownSearch, otherSearch, ownedGroups])
    client.setQueryData(key, { pages: [], pageParams: [] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init?: RequestInit) =>
      Response.json(
        init?.method === "DELETE"
          ? {}
          : String(url).includes("suggestions")
            ? { users: [], hasContacts: false }
            : [],
      ),
    ),
  );
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Unfriend" }));
  await waitFor(() => expect(client.getQueryState(shared)?.isInvalidated).toBe(true));
  expect(client.getQueryState(table)?.isInvalidated).toBe(true);
  expect(client.getQueryState(ownSearch)?.isInvalidated).toBe(true);
  for (const key of [unrelated, other, otherApi, otherSearch, ownedGroups])
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledWith("unfriend");
});

it("rolls all contact caches back when an optimistic mutation fails", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const view of ["following", "followers", "friends", "pending", "sent", "blocked"]) {
    client.setQueryData(["contacts", view, apiUrl, token, "pages-v1"], {
      pages: [{ rows: [], nextCursor: null }],
      pageParams: [""],
    });
  }
  client.setQueryData(["contacts", "suggestions", apiUrl, token, "device", "pages-v2"], {
    pages: [{ users: [target], hasContacts: true, nextCursor: null }],
    pageParams: [""],
  });

  let failRequest = () => {};
  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "POST") {
      return new Promise<Response>((_resolve, reject) => {
        failRequest = () => reject(new Error("network failed"));
      });
    }
    const body = String(input).includes("suggestions")
      ? { users: [target], hasContacts: true }
      : [];
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Send" }));

  await waitFor(() => expect(screen.getByTestId("sent").textContent).toBe("target"));
  expect(feedback.onOptimisticUpdate).toHaveBeenCalledWith("friend_request");
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true),
  );
  failRequest();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Failed"));
  expect(screen.getByTestId("sent").textContent).toBe("");
  expect(feedback.onError).toHaveBeenCalledWith(expect.any(Error), "verify_saved_changes");
  expect(
    client.getQueryData<{ pages: { users: ContactUser[] }[] }>([
      "contacts",
      "suggestions",
      apiUrl,
      token,
      "device",
      "pages-v2",
    ])?.pages[0].users,
  ).toEqual([target]);
});
