import type {
  NotificationAttentionCount,
  NotificationAttentionSnapshot,
  NotificationAttentionTarget,
} from "@board-game-organizer/schemas";
import { notificationAttentionQuery, notificationListKey } from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Contacts } from "@/components/contacts/Contacts";
import { NotificationNavigationBadge } from "@/components/notifications/NotificationNavigationBadge";
import { renderWithI18n } from "@/test-utils";

const mutations = vi.hoisted(() => ({
  mutate: vi.fn(),
  isError: false,
  isPending: false,
  searchUsers: false,
  deviceOnly: false,
  suggestionFollowing: false,
}));
const getToken = async () => "fresh";
const options = { apiUrl: "https://api.test", userId: "user_1", getToken };
const user = {
  id: "user_2",
  name: "Target User",
  email: "target@example.com",
  avatarUrl: null,
  presence: { online: true, lastActiveAt: "2026-01-01T00:00:00.000Z" },
  isFollowing: true,
  isFriend: false,
  blockedByMe: false,
  blockedMe: false,
};
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ getToken, userId: "user_1", isLoaded: true, isSignedIn: true }),
}));
vi.mock("@board-game-organizer/shared", async (original) => ({
  ...(await original<typeof import("@board-game-organizer/shared")>()),
  resolveApiUrl: () => "https://api.test",
  reportPresence: vi.fn(async () => undefined),
  useContacts: () => {
    const page = {
      data: [],
      isLoading: false,
      isError: false,
      isSuccess: true,
      hasNextPage: false,
      fetchNextPage: vi.fn(),
    };
    return {
      knownConnectionIds: {
        friends: new Set(),
        following: new Set(mutations.deviceOnly ? [] : [user.id]),
        followers: new Set(),
        blocked: new Set(),
      },
      friendRequestContext: (id: string) =>
        !mutations.deviceOnly && id === user.id ? "incoming" : undefined,
      friends: page,
      following: {
        ...page,
        data: mutations.deviceOnly
          ? []
          : [{ fromUserId: "user_1", toUserId: user.id, profile: user }],
      },
      followers: page,
      blocked: page,
      pending: {
        ...page,
        data: mutations.deviceOnly
          ? []
          : [{ fromUserId: user.id, toUserId: "user_1", profile: user }],
      },
      sent: page,
      suggestions: {
        ...page,
        data: {
          users: mutations.deviceOnly
            ? [{ ...user, isFollowing: mutations.suggestionFollowing }]
            : [],
        },
      },
      search: { ...page, data: { users: mutations.searchUsers ? [user] : [] } },
      runSearch: vi.fn(),
      isBusy: () => false,
      follow: mutations,
      unfollow: mutations,
      unfriend: mutations,
      friendRequest: mutations,
      cancelFriendRequest: mutations,
      acceptFriendRequest: mutations,
      rejectFriendRequest: mutations,
      block: mutations,
      unblock: mutations,
    };
  },
}));
const targets: NotificationAttentionTarget[] = [
  { kind: "contacts", id: "connections" },
  { kind: "contacts", id: "requests" },
  { kind: "contact", id: "user_2" },
];
function source(): NotificationAttentionSnapshot {
  const row = (target: NotificationAttentionTarget, count: number): NotificationAttentionCount => ({
    target,
    count,
    direct: count,
    events: 0,
    sections:
      target.kind === "contact"
        ? { connections: 2, requests: 2, search: 0 }
        : {
            connections: target.id === "connections" ? 2 : 0,
            requests: target.id === "requests" ? 2 : 0,
            search: 0,
          },
  });
  return {
    asOf: "2027-01-01T00:00:00.000Z",
    unreadCount: 4,
    summary: {
      tables: 0,
      events: 0,
      groups: 0,
      contacts: 4,
      sections: { connections: 2, requests: 2, search: 0 },
    },
    targets: targets.map((target) => row(target, target.kind === "contact" ? 4 : 2)),
  };
}
let client: QueryClient | undefined;
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mutations.searchUsers = false;
  mutations.deviceOnly = false;
  mutations.suggestionFollowing = false;
});
it.each([false, true])(
  "keeps discovery outside notification attention (already following: %s)",
  async (alreadyFollowing) => {
    mutations.deviceOnly = true;
    mutations.suggestionFollowing = alreadyFollowing;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
      const requested = JSON.parse(new URL(url).searchParams.get("targets") ?? "[]");
      return Response.json({
        ...source(),
        targets: source().targets.filter((row) =>
          requested.some(
            (target: NotificationAttentionTarget) =>
              target.kind === row.target.kind && target.id === row.target.id,
          ),
        ),
      });
    });
    vi.stubGlobal("fetch", fetcher);
    renderWithI18n(
      <QueryClientProvider client={client}>
        <Contacts />
      </QueryClientProvider>,
    );
    const device = screen.getByRole("tab", { name: "Search" });
    fireEvent.click(device);
    if (alreadyFollowing) {
      expect(await screen.findByText("No contacts to invite")).toBeVisible();
      expect(screen.queryByText("Target User")).toBeNull();
    } else {
      expect(await screen.findByText("Target User")).toBeVisible();
      expect(screen.queryByRole("img", { name: "Unread updates" })).toBeNull();
    }
    expect(within(device).queryByRole("img", { name: "Needs attention" })).toBeNull();
    expect(
      fetcher.mock.calls.some(([url]) =>
        new URL(url).searchParams.get("targets")?.includes('"kind":"contact"'),
      ),
    ).toBe(false);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  },
);
it("keeps an existing connection and its unread marker out of Search without reading another subsection", async () => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const snapshot = source();
  snapshot.unreadCount = 2;
  snapshot.summary.contacts = 2;
  snapshot.summary.sections.connections = 0;
  for (const row of snapshot.targets) {
    if (row.target.kind === "contacts" && row.target.id === "connections")
      row.count = row.direct = 0;
    if (row.target.kind === "contact") {
      row.count = row.direct = 2;
      row.sections.connections = 0;
    }
  }
  client.setQueryData(notificationAttentionQuery(options, targets).queryKey, snapshot);
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(snapshot));
  vi.stubGlobal("fetch", fetcher);
  renderWithI18n(
    <QueryClientProvider client={client}>
      <Contacts />
    </QueryClientProvider>,
  );
  await screen.findByText("Target User");
  expect(
    within(screen.getByRole("tab", { name: "Connections" })).queryByRole("img", {
      name: "Needs attention",
    }),
  ).toBeNull();
  expect(
    within(screen.getByRole("tab", { name: /Requests/ })).getByRole("img", {
      name: "Needs attention",
    }),
  ).toBeVisible();
  expect(screen.queryByRole("img", { name: "Unread updates" })).toBeNull();
  const search = screen.getByRole("tab", { name: "Search" });
  expect(within(search).queryByRole("img")).toBeNull();
  fireEvent.click(search);
  mutations.searchUsers = true;
  const input = screen.getByRole("searchbox");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "target" } });
  expect(await screen.findByText("No users found")).toBeVisible();
  expect(screen.queryByText("Target User")).toBeNull();
  expect(within(search).queryByRole("img", { name: "Needs attention", hidden: true })).toBeNull();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
  expect(mutations.mutate).not.toHaveBeenCalled();
});

it("keeps Contact tabs and their rows unread until authoritative explicit acknowledgment", async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = notificationAttentionQuery(options, targets).queryKey;
  const snapshot = source();
  client.setQueryData(key, snapshot);
  const navigationKey = notificationListKey({ ...options, locale: "en" }, 3);
  const navigation = (state: NotificationAttentionSnapshot) => ({
    pages: [
      {
        notifications: [],
        nextCursor: null,
        unreadCount: state.unreadCount,
        attention: state.summary,
      },
    ],
    pageParams: [undefined],
  });
  client.setQueryData(navigationKey, navigation(snapshot));
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(snapshot));
  vi.stubGlobal("fetch", fetcher);
  renderWithI18n(
    <QueryClientProvider client={client}>
      <fieldset aria-label="Main Contacts">
        <NotificationNavigationBadge section="contacts" />
      </fieldset>
      <Contacts initialTab="requests" />
    </QueryClientProvider>,
  );
  const requests = screen.getByRole("tab", { name: /Requests/ });
  const connections = screen.getByRole("tab", { name: /Connections/ });
  const nav = within(screen.getByLabelText("Main Contacts"));
  expect(requests).toHaveAttribute("aria-selected", "true");
  await screen.findByRole("img", { name: "Unread updates" });
  expect(within(requests).getByRole("img", { name: "Needs attention" })).toBeVisible();
  expect(within(connections).getByRole("img", { name: "Needs attention" })).toBeVisible();
  expect(nav.getByRole("img", { name: "Needs attention" })).toBeVisible();
  fireEvent.click(connections);
  expect(screen.getByRole("img", { name: "Unread updates" })).toBeVisible();
  fireEvent.click(requests);
  expect(screen.getByRole("img", { name: "Unread updates" })).toBeVisible();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(0);
  expect(mutations.mutate).not.toHaveBeenCalled();

  const refreshed = source();
  refreshed.unreadCount = refreshed.summary.contacts = 2;
  refreshed.summary.sections.requests = 0;
  for (const row of refreshed.targets) {
    row.sections.requests = 0;
    if (row.target.kind === "contact" || row.target.id === "requests") {
      row.count = row.direct = row.sections.connections;
    }
  }
  await act(async () => {
    client?.setQueryData(key, refreshed);
    client?.setQueryData(navigationKey, navigation(refreshed));
  });
  await waitFor(() =>
    expect(within(requests).queryByRole("img", { name: "Needs attention" })).toBeNull(),
  );
  expect(screen.queryByRole("img", { name: "Unread updates" })).toBeNull();
  expect(within(connections).getByRole("img", { name: "Needs attention" })).toBeVisible();
  expect(nav.getByRole("img", { name: "Needs attention" })).toBeVisible();
  expect(screen.getByText("Target User")).toBeVisible();
});
