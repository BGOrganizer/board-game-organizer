import type {
  NotificationAttentionSnapshot,
  NotificationAttentionTarget,
} from "@board-game-organizer/schemas";
import { emptyAttentionSummary } from "@board-game-organizer/shared";
import { act, screen, waitFor, within } from "@testing-library/react-native";
import { expect, it, vi } from "vitest";
import {
  contactsBoundary,
  contactsFixture,
  contactsReady,
  contactTab,
  fixtureJson,
  relationship,
  renderContacts,
  socialWrites,
} from "./contactsScreenFixture";

it.each(["connections", "requests", "search"] as const)(
  "keeps %s navigation read-only and derives dots from the actual social source",
  async (section) => {
    contactsBoundary.parameter = section === "connections" ? "requests" : "connections";
    relationship("followers");
    relationship("pending");
    const unread = { connections: true, requests: true };
    const writes = vi.fn();
    const actualFetch = fetch;
    function snapshot(targets: NotificationAttentionTarget[]): NotificationAttentionSnapshot {
      const sections = {
        connections: Number(unread.connections),
        requests: Number(unread.requests),
        search: 0,
      };
      return {
        asOf: "2030-01-01T00:00:00.000Z",
        unreadCount: sections.connections + sections.requests,
        summary: {
          ...emptyAttentionSummary(),
          contacts: sections.connections + sections.requests,
          sections,
        },
        targets: targets.map((target) => {
          const person = target.kind === "contact" && target.id === contactsFixture.target.id;
          const count =
            target.kind === "contacts"
              ? sections[target.id as keyof typeof sections]
              : person
                ? sections.connections + sections.requests
                : 0;
          return {
            target,
            count,
            direct: count,
            events: 0,
            sections: person ? sections : { connections: 0, requests: 0, search: 0 },
          };
        }),
      };
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        if (url.pathname !== "/api/notifications/attention") return actualFetch(input, init);
        if ((init?.method ?? "GET") !== "GET") {
          writes(init?.method);
          return fixtureJson({ error: "Navigation must not acknowledge notifications" }, 400);
        }
        const targets = JSON.parse(
          url.searchParams.get("targets") ?? "[]",
        ) as NotificationAttentionTarget[];
        expect(targets).not.toContainEqual({ kind: "contacts", id: "search" });
        return fixtureJson(snapshot(targets));
      }),
    );
    await renderContacts();
    await contactsReady();
    await contactTab(section);
    expect(screen.getByTestId(`top-tab-${section}`)).toBeSelected();
    for (const owner of ["connections", "requests"] as const) {
      await waitFor(() =>
        expect(
          within(screen.getByTestId(`top-tab-${owner}`)).getByLabelText("Needs attention"),
        ).toBeVisible(),
      );
    }
    expect(
      within(screen.getByTestId("top-tab-search")).queryByLabelText("Needs attention"),
    ).toBeNull();
    expect(writes).not.toHaveBeenCalled();
    expect(socialWrites()).toEqual([]);

    await contactTab("connections");
    await waitFor(() =>
      expect(screen.getAllByLabelText(/^(Needs attention|Unread updates)$/)).toHaveLength(3),
    );
    // The global read receipt can clear a follow while the same actor's friend request remains unread.
    unread.connections = false;
    await act(() =>
      contactsFixture.client?.refetchQueries({ queryKey: ["notification-attention"] }),
    );
    await waitFor(() =>
      expect(screen.getAllByLabelText(/^(Needs attention|Unread updates)$/)).toHaveLength(1),
    );
    expect(
      within(screen.getByTestId("top-tab-connections")).queryByLabelText("Needs attention"),
    ).toBeNull();
    expect(
      within(screen.getByTestId("top-tab-requests")).getByLabelText("Needs attention"),
    ).toBeVisible();
    await contactTab("requests");
    await waitFor(() =>
      expect(screen.getAllByLabelText(/^(Needs attention|Unread updates)$/)).toHaveLength(2),
    );
    expect(writes).not.toHaveBeenCalled();
    expect(socialWrites()).toEqual([]);
  },
);
