import {
  notificationItemId,
  PROPOSAL_NOTIFICATION_KINDS,
  TABLE_EDIT_NOTIFICATION_KINDS,
} from "@board-game-organizer/schemas";
import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { attentionReference, GROUP_ACCESS_LOSS_NOTICE_KINDS } from "../notificationAttention";
import { notificationReadAliases } from "../notificationAttentionCache";
import {
  notificationDestination,
  notificationWebHref,
  shouldReadOnNotificationOpen,
} from "../notificationDestination";

const eventId = "11111111-1111-4111-8111-111111111111",
  tableId = "22222222-2222-4222-8222-222222222222";
const href = `/events/${eventId}/tables/${tableId}`,
  at = "2026-01-01T00:00:00.000Z";
it("opens generic Table participation at Participants, never Details, without acknowledging it", () => {
  for (const kind of [
    "table_invitation",
    "table_invitation_accepted",
    "table_invitation_declined",
    "event_booking_requested",
    "event_booking_confirmed",
    "event_booking_removed",
    "event_demonstrator",
  ] as const) {
    expect(notificationDestination({ kind, href })).toEqual({
      href,
      itemId: undefined,
      section: "participants",
    });
    expect(notificationWebHref({ kind, href })).toBe(href + "?tab=participants");
  }
  expect(notificationWebHref({ kind: "event_updated", href })).toBe(href);
});
it.each(TABLE_EDIT_NOTIFICATION_KINDS)("opens %s at Table Details", (kind) => {
  const point = notificationItemId(tableId, "game", 8);
  const note = { href, kind, attentionItems: [{ id: point, revision: 1, readAt: null }] };
  expect(notificationDestination(note)).toEqual({ href, section: "details", itemId: point });
  expect(notificationWebHref({ kind, href })).toBe(`${href}?tab=details`);
  expect(shouldReadOnNotificationOpen(note)).toBe(false);
});
it.each(PROPOSAL_NOTIFICATION_KINDS)("opens %s at Details without reading the notice", (kind) => {
  const game = kind.startsWith("table_");
  const destination = game ? href : `/events/${eventId}`;
  const created = kind.endsWith("_created");
  const itemId = kind.endsWith("_rejected")
    ? undefined
    : game
      ? notificationItemId(tableId, created ? "proposal" : "game", 8, "table")
      : created
        ? notificationItemId(eventId, "proposal", "a".repeat(64))
        : notificationItemId(eventId, kind.startsWith("event_date") ? "date" : "location", tableId);
  const notice = {
    kind,
    href: destination,
    ...(itemId
      ? {
          attentionItems: [{ id: itemId, revision: 1, readAt: null }],
        }
      : {}),
  };
  expect(notificationDestination(notice)).toEqual({
    href: destination,
    itemId,
    section: "details",
  });
  expect(shouldReadOnNotificationOpen(notice)).toBe(false);
});
it("links accepted invitations and bookings to the same participant", () => {
  const point = notificationItemId(tableId, "participant", "user_player");
  for (const kind of ["table_invitation_accepted", "event_booking_confirmed"] as const)
    expect(
      notificationDestination({
        kind,
        href,
        attentionItems: [{ id: point, revision: 1, readAt: null }],
      }),
    ).toEqual({ href, section: "participants", itemId: point });
});
it("routes a precise Table invitation to Participants while preserving the exact captured anchor", () => {
  const point = notificationItemId(tableId, "invitation", undefined, "table");
  const note = {
    kind: "table_invitation" as const,
    href,
    attentionItems: [{ id: point, revision: 1, readAt: null }],
  };
  expect(notificationDestination(note)).toEqual({ href, itemId: point, section: "participants" });
  expect(notificationWebHref(note)).toBe(
    `${href}?tab=participants&attention=${encodeURIComponent(point)}#attention-${encodeURIComponent(point)}`,
  );
});
it.each([
  ["follow", "/contacts", "/contacts?tab=connections"],
  ["friend_request", "/contacts", "/contacts?tab=requests"],
  ["friend_request_accepted", "/contacts", "/contacts?tab=connections"],
  ["friend_invitation_accepted", "/contacts?tab=connections", "/contacts?tab=connections"],
  ["follow", "/profiles/user_legacy", "/contacts?tab=connections"],
  ["friend_request", "/profiles/older-contact", "/contacts?tab=requests"],
  ["friend_request_accepted", "/contacts?tab=requests", "/contacts?tab=connections"],
  [
    "follow",
    "//elsewhere.example/profiles/user_legacy",
    "//elsewhere.example/profiles/user_legacy",
  ],
  ["group_invitation", `/groups/${eventId}`, `/groups/${eventId}?tab=info`],
  ["group_membership_requested", `/groups/${eventId}`, `/groups/${eventId}?tab=members`],
  ["group_membership_accepted", `/groups/${eventId}`, `/groups/${eventId}?tab=info`],
  ["group_invitation_accepted", `/groups/${eventId}`, `/groups/${eventId}?tab=members`],
  ["group_invitation_declined", `/groups/${eventId}`, `/groups/${eventId}?tab=members`],
  ["group_member_left", `/groups/${eventId}`, `/groups/${eventId}?tab=members`],
  ["group_membership_withdrawn", `/groups/${eventId}`, `/groups/${eventId}?tab=members`],
  ["group_membership_rejected", `/groups/${eventId}`, "/groups"],
  ["group_review_approved", `/groups/${eventId}`, `/groups/${eventId}?tab=info`],
  ["group_review_rejected", `/groups/${eventId}`, `/groups/${eventId}?tab=info`],
  ["group_changes_rejected", `/groups/${eventId}`, `/groups/${eventId}?tab=info`],
  ["group_review_requested", `/moderation/${eventId}`, `/moderation/${eventId}`],
  ["group_banned", `/groups/${eventId}`, "/groups"],
  ["group_banned", "/groups", "/groups"],
  ["group_membership_rejected", "/groups", "/groups"],
  ["event_cancelled", "/events", "/events?section=mine"],
  ["event_booking_access_lost", "/events", "/events?section=mine"],
  ["event_confirmed", `/events/${eventId}`, `/events/${eventId}?tab=details`],
  ["event_player_preference_changed", `/events/${eventId}`, `/events/${eventId}?tab=details`],
  ["event_table_removed", `/events/${eventId}`, `/events/${eventId}?tab=tables`],
] as const)("opens %s at the destination without reading it", (kind, href, destination) => {
  expect(notificationWebHref({ kind, href })).toBe(destination);
  expect(shouldReadOnNotificationOpen({ kind, href, attention: null })).toBe(false);
});
it.each(["group_moderator_promoted", "group_member_demoted"] as const)(
  "opens the affected member row for %s",
  (kind) => {
    const href = `/groups/${eventId}`;
    const id = notificationItemId(eventId, "member", "user_player");
    const note = { href, kind, attentionItems: [{ id, revision: 1, readAt: null }] };
    expect(notificationDestination(note)).toEqual({ href, section: "members", itemId: id });
    expect(shouldReadOnNotificationOpen(note)).toBe(false);
  },
);
it.each(
  GROUP_ACCESS_LOSS_NOTICE_KINDS.flatMap((kind) =>
    (["PRIVATE", "PUBLIC", undefined] as const).map(
      (groupAttentionType) => [kind, groupAttentionType] as const,
    ),
  ),
)(
  "routes %s to the saved group list %s without granting Group access",
  (kind, groupAttentionType) => {
    const notice = { kind, href: `/groups/${eventId}`, groupAttentionType, attention: null };
    expect(notificationWebHref(notice)).toBe(
      groupAttentionType ? `/groups?tab=${groupAttentionType.toLowerCase()}` : "/groups",
    );
    expect(shouldReadOnNotificationOpen(notice)).toBe(false);
    expect(attentionReference(notice)).toEqual(
      groupAttentionType
        ? {
            target: { kind: "group", id: eventId },
            containers: [],
            groupNavigation: true,
            lists: [{ kind: "group-list", id: groupAttentionType }],
          }
        : undefined,
    );
  },
);
it.each(["event_cancelled", "event_table_removed", "table_invitation_revoked"] as const)(
  "keeps %s visible in Scheduled when the resource is inaccessible",
  (kind) => {
    const notice = { kind, href: "/events", attention: null };
    expect(notificationWebHref(notice)).toBe("/events?section=mine");
    expect(attentionReference(notice)).toMatchObject({
      containers: [],
      lists: [{ kind: "event-list", id: "mine" }],
      eventNavigation: true,
    });
  },
);
it.each([
  "table_booking_removed",
  "table_demonstrator_removed",
  "table_invitation_revoked",
] as const)("opens the event Tables tab when %s can link only to the event", (kind) => {
  const href = `/events/${eventId}`;
  expect(notificationWebHref({ kind, href })).toBe(`${href}?tab=tables`);
});
it.each([
  ["event_reminder", `/events/${eventId}`, "details"],
  ["event_group_published", `/events/${eventId}`, "tables"],
  ["event_results_available", `/events/${eventId}`, "tables"],
  ["event_results_available", href, "results"],
] as const)("opens %s at the destination tab %s", (kind, destination, section) => {
  const notice = { kind, href: destination };
  expect(notificationDestination(notice)).toEqual({
    href: destination,
    itemId: undefined,
    section,
  });
  expect(notificationWebHref(notice)).toBe(`${destination}?tab=${section}`);
  expect(shouldReadOnNotificationOpen(notice)).toBe(false);
});
it.each(["event_cancelled", "event_booking_access_lost"] as const)(
  "routes %s away from stale event and table links",
  (kind) => {
    for (const link of [`/events/${eventId}`, href]) {
      expect(notificationWebHref({ kind, href: link })).toBe("/events?section=mine");
    }
  },
);
it("recovers a legacy member anchor from the saved attention metadata", () => {
  const href = `/groups/${eventId}`;
  const itemId = notificationItemId(eventId, "member", "user_player");
  const note = {
    kind: "group_membership_updated" as const,
    href,
    attention: { target: { kind: "group" as const, id: eventId }, itemIds: ["invalid", itemId] },
  };
  expect(notificationDestination(note)).toEqual({ href, section: "members", itemId });
  expect(shouldReadOnNotificationOpen(note)).toBe(false);
});
it("routes a table addition to the Event Tables tab and its exact card", () => {
  const href = `/events/${eventId}`;
  const itemId = notificationItemId(eventId, "table", tableId);
  expect(
    notificationDestination({
      kind: "event_table_added",
      href,
      attentionItems: [{ id: itemId, revision: 1, readAt: null }],
    }),
  ).toEqual({ href, section: "tables", itemId });
});
it("serializes shared source notices from materialized changes caches, not later/other points or absent pages", () => {
  const client = new QueryClient(),
    o = { apiUrl: "api", userId: "user", getToken: async () => "token" };
  const point = notificationItemId(tableId, "game", 1),
    other = notificationItemId(tableId, "game", 2),
    target = { kind: "item" as const, id: point };
  client
    .getQueryCache()
    .build(client, { queryKey: ["notification-changes", "api", "user", "absent"] });
  client.setQueryData(["notification-changes", "api", "user", "loaded"], {
    pages: [
      {
        changes: [
          { notificationId: "a", itemId: point, effectiveAt: at },
          { notificationId: "b", itemId: other, effectiveAt: at },
          { notificationId: "c", itemId: point, effectiveAt: "2026-01-02T00:00:00.000Z" },
        ],
      },
    ],
  });
  expect(notificationReadAliases(client, o, target, at)).toEqual([
    ["notifications", "api", "user", "item", "a"],
  ]);
  client.clear();
});
