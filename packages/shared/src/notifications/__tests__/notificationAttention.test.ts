import type {
  NotificationAttentionCount,
  NotificationAttentionReference,
  NotificationAttentionSnapshot,
  NotificationAttentionTarget,
} from "@board-game-organizer/schemas";
import { notificationItemId } from "@board-game-organizer/schemas";
import { describe, expect, it } from "vitest";
import {
  attentionKey,
  attentionMatches,
  attentionReference,
  emptyAttentionSummary,
  projectAttentionSnapshot,
  readReference,
  subtractAttention,
} from "../notificationAttention";

const eventId = "11111111-1111-4111-8111-111111111111",
  groupId = "22222222-2222-4222-8222-222222222222",
  tableId = "33333333-3333-4333-8333-333333333333";
const target = (kind: "table" | "event" | "group", id: string): NotificationAttentionTarget => ({
  kind,
  id,
});
const table: NotificationAttentionReference = {
  target: target("table", tableId),
  eventId,
  groupId,
};
function row(target: NotificationAttentionTarget, direct = 2): NotificationAttentionCount {
  return {
    target,
    count: 8,
    direct,
    events: 5,
    sections: { connections: 2, requests: 3, search: 1 },
    eventId,
    groupId,
  };
}
function snapshot(): NotificationAttentionSnapshot {
  return {
    asOf: "2027-01-01T00:00:00.000Z",
    unreadCount: 12,
    summary: {
      tables: 4,
      events: 7,
      groups: 9,
      contacts: 6,
      sections: { connections: 2, requests: 3, search: 1 },
    },
    targets: [
      row(target("table", tableId)),
      row(target("event", eventId)),
      row(target("group", groupId)),
      row({ kind: "contact", id: "friend" }),
      row({ kind: "contacts", id: "requests" }),
    ],
  };
}

it("adds the Scheduled dot for an event notice with legacy attention and no item list", () => {
  expect(
    attentionReference({
      kind: "event_confirmed",
      href: `/events/${eventId}`,
      attention: { target: target("event", eventId) },
    }),
  ).toEqual({ target: target("event", eventId), eventNavigation: true });
});
it("subtracts navigation dots only from their actual source lists, retaining unknown legacy totals", () => {
  const summary = { ...emptyAttentionSummary(), events: 5, tables: 5 };
  const reference = {
    target: target("event", eventId),
    containers: [target("event", eventId), target("table", tableId)],
  };
  expect(subtractAttention(summary, reference, 2)).toEqual(summary);
  expect(
    subtractAttention(
      summary,
      { ...reference, lists: [{ kind: "event-list", id: groupId }], historyTableIds: [] },
      2,
    ),
  ).toEqual(summary);
  for (const id of ["mine", "available", "terminated"] as const) {
    expect(
      subtractAttention(
        summary,
        { ...reference, lists: [{ kind: "event-list", id }], historyTableIds: [tableId] },
        2,
      ),
    ).toMatchObject({ events: 3, tables: 3 });
  }
  expect(
    subtractAttention(
      summary,
      { ...reference, lists: [{ kind: "group-list", id: "PRIVATE" }], historyTableIds: [eventId] },
      2,
    ),
  ).toEqual(summary);
  const row = {
    ...snapshot().targets[0],
    target: target("table", tableId),
    historyTableIds: [tableId],
    lists: [],
  };
  expect(readReference(row).historyTableIds).toEqual([tableId]);
});

it("prunes History ownership when its only Table item has already been read", () => {
  const reference = {
    target: target("event", eventId),
    eventId,
    containers: [target("event", eventId), target("table", tableId)],
    historyTableIds: [tableId],
    lists: [{ kind: "event-list" as const, id: "terminated" as const }],
  };
  const notice: Parameters<typeof attentionReference>[0] = {
    kind: "event_updated",
    href: `/events/${eventId}`,
    attention: reference,
    attentionItems: [
      { id: JSON.stringify(["event", eventId, "overview"]), revision: 1, readAt: null },
      {
        id: JSON.stringify(["table", tableId, "overview"]),
        revision: 1,
        readAt: "2030-01-01T00:00:00.000Z",
      },
    ],
  };
  expect(attentionReference(notice)?.historyTableIds).toEqual([]);
  expect(attentionReference({ ...notice, attentionItems: [] })?.historyTableIds).toEqual([tableId]);
});

it("keeps the authoritative Event and Scheduled indicators until the last Table point is read", () => {
  const eventTarget = target("event", eventId);
  const tableTarget = target("table", tableId);
  const groupTarget = target("group", groupId);
  const first = { id: notificationItemId(tableId, "game", 8), revision: 1, readAt: null };
  const second = { id: notificationItemId(tableId, "game", 9), revision: 1, readAt: null };
  const readAt = "2030-01-01T00:00:00.000Z";
  const scheduled = { kind: "event-list", id: "mine" } as const;
  const notice: Parameters<typeof attentionReference>[0] = {
    kind: "table_game_added",
    href: `/events/${eventId}/tables/${tableId}`,
    attention: {
      ...table,
      containers: [tableTarget, groupTarget, eventTarget],
      lists: [scheduled],
    },
    attentionItems: [{ ...first, readAt }, second],
  };
  expect(attentionReference(notice)).toMatchObject({
    containers: [tableTarget, eventTarget],
    lists: [scheduled],
    itemIds: [second.id],
  });
  expect(attentionReference({ ...notice, attentionItems: [{ ...second, readAt }] })).toMatchObject({
    containers: [],
    lists: [],
    itemIds: [],
  });
  expect(
    attentionReference({
      ...notice,
      attention: { ...table, containers: [tableTarget, groupTarget], lists: [scheduled] },
    }),
  ).toMatchObject({ containers: [tableTarget], lists: [], itemIds: [second.id] });
  expect(
    attentionReference({
      ...notice,
      attention: {
        ...table,
        containers: [tableTarget, target("event", groupId)],
        lists: [scheduled],
      },
    }),
  ).toMatchObject({ containers: [tableTarget], lists: [] });
});

it("keeps a legacy Group ban in the global inbox when it has no canonical Group href", () => {
  expect(
    attentionReference({ kind: "group_banned", href: "/groups", attention: null }),
  ).toBeUndefined();
});

describe("notification attention entity ownership", () => {
  it("uses explicit server references first and never guesses parents or actor IDs", () => {
    expect(attentionReference({ kind: "table_invitation", href: "/wrong", attention: table })).toBe(
      table,
    );
    expect(attentionReference({ kind: "friend_request", href: "/contacts" })).toBeUndefined();
    expect(
      attentionReference({ kind: "event_confirmed", href: `/events/${eventId}`, attention: null }),
    ).toBeUndefined();
    for (const kind of ["friend_request_accepted", "follow"] as const)
      expect(
        attentionReference({
          kind,
          href: "/contacts",
          attention: { target: { kind: "contact", id: "friend" }, section: "connections" },
        })?.section,
      ).toBe("connections");
    expect(
      attentionReference({
        kind: "table_invitation",
        href: `/events/${eventId}/tables/${tableId}`,
      }),
    ).toEqual({ target: target("table", tableId), eventId });
    expect(attentionReference({ kind: "event_confirmed", href: `/events/${eventId}` })).toEqual({
      target: target("event", eventId),
      eventId,
    });
    expect(
      attentionReference({ kind: "group_review_requested", href: `/groups/${groupId}` }),
    ).toEqual({ target: target("group", groupId), groupId });
  });
  it("isolates moderation from Groups and keeps an inaccessible ban visible in navigation", () => {
    const moderation = attentionReference({
      kind: "group_review_requested",
      href: `/moderation/${groupId}`,
    });
    expect(attentionMatches(moderation, { kind: "moderation", id: groupId })).toBe(true);
    expect(attentionMatches(moderation, { kind: "moderation", id: "groups" })).toBe(true);
    expect(attentionMatches(moderation, { kind: "moderation", id: eventId })).toBe(false);
    expect(attentionMatches(moderation, { kind: "group", id: groupId })).toBe(false);
    const ban = attentionReference({
      kind: "group_banned",
      href: `/groups/${groupId}`,
      attention: null,
    });
    expect(attentionMatches(ban, { kind: "group", id: groupId })).toBe(false);
    if (!ban || !moderation) throw new Error("Expected both notification references");
    const summary = { ...emptyAttentionSummary(), groups: 1 };
    expect(subtractAttention(summary, ban, 1).groups).toBe(0);
    expect(subtractAttention(summary, moderation, 1).groups).toBe(1);
  });
  it("clears the Events tab for an Event-wide notice without broadening list or proposal ownership", () => {
    const notice = {
      href: `/events/${eventId}`,
      attention: {
        target: { kind: "event" as const, id: eventId },
        containers: [target("event", eventId)],
      },
    };
    const event = attentionReference({ ...notice, kind: "event_terminated" });
    const proposal = attentionReference({ ...notice, kind: "event_proposal_created" });
    if (!event || !proposal) throw new Error("Expected both notification references");
    const summary = { ...emptyAttentionSummary(), events: 1 };
    expect(subtractAttention(summary, event, 1).events).toBe(0);
    expect(subtractAttention(summary, proposal, 1).events).toBe(1);
    expect(attentionMatches(event, { kind: "event-list", id: "terminated" })).toBe(false);
    expect(
      attentionReference({ ...notice, kind: "event_terminated", attention: null }),
    ).toBeUndefined();
    expect(
      attentionReference({
        ...notice,
        kind: "event_date_added",
        attentionItems: [
          { id: notificationItemId(eventId, "date", tableId), readAt: null, revision: 1 },
        ],
      }),
    ).toMatchObject({ eventNavigation: true, containers: [target("event", eventId)] });
    expect(
      attentionReference({
        ...notice,
        kind: "event_terminated",
        attention: { target: table.target },
      }),
    ).not.toHaveProperty("eventNavigation");
  });
  it("preserves safe fallbacks for unsupported or foreign paths", () => {
    for (const href of [
      "/groups",
      "/events",
      `/events/${eventId}/tables/${tableId}?other=1`,
      "https://foreign/events/1",
    ])
      expect(attentionReference({ kind: "group_invitation", href })).toBeUndefined();
    for (const href of [
      `/groups/${groupId}`,
      `/events/${eventId}`,
      `/events/${eventId}/tables/${tableId}`,
    ])
      expect(attentionReference({ kind: "organization_invitation", href })).toBeUndefined();
  });
  it("marks only the affected entity; ancestry never creates unread points", () => {
    expect(attentionMatches(undefined, table.target)).toBe(false);
    expect(attentionMatches(table, table.target, true)).toBe(true);
    expect(attentionMatches(table, target("event", eventId))).toBe(false);
    expect(attentionMatches(table, target("group", groupId))).toBe(false);
    expect(attentionMatches(table, target("event", eventId), true)).toBe(false);
    expect(attentionMatches(table, target("group", eventId))).toBe(false);
    expect(
      attentionMatches(
        { target: { kind: "contact", id: "friend" }, section: "requests" },
        { kind: "contacts", id: "requests" },
        true,
      ),
    ).toBe(true);
    expect(attentionMatches(table, { kind: "contacts", id: "requests" })).toBe(false);
    const original = snapshot(),
      next = projectAttentionSnapshot(original, table, 2)!;
    expect(next.unreadCount).toBe(10);
    expect(next.summary).toEqual(original.summary);
    expect(next.targets[0]).toMatchObject({ count: 6, direct: 0 });
    expect(next.targets[1]).toBe(original.targets[1]);
    expect(next.targets[2]).toBe(original.targets[2]);
    expect(next.targets[3]).toBe(original.targets[3]);
    const ownGroup = projectAttentionSnapshot(original, readReference(original.targets[2]), 2)!;
    expect(ownGroup.targets[2]).toMatchObject({ count: 6, direct: 0, events: 5 });
    expect(ownGroup.targets[0]).toBe(original.targets[0]);
    expect(ownGroup.summary).toEqual({ ...original.summary, groups: 7 });
    const ownEvent = projectAttentionSnapshot(original, readReference(original.targets[1]), 2)!;
    expect(ownEvent.summary.tables).toBe(4);
    expect(ownEvent.targets[0].count).toBe(8);
    expect(original.unreadCount).toBe(12);
  });
  it("consumes only selected Contact subsection, including each known person's own slice", () => {
    const original = snapshot(),
      reference: NotificationAttentionReference = {
        target: { kind: "contacts", id: "requests" },
        section: "requests",
      };
    const next = projectAttentionSnapshot(original, reference, 3)!;
    expect(next.summary.contacts).toBe(3);
    expect(next.summary.sections).toEqual({ connections: 2, requests: 0, search: 1 });
    expect(next.targets[3]).toMatchObject({
      count: 5,
      direct: 0,
      sections: { connections: 2, requests: 0, search: 1 },
    });
    expect(next.targets[4]).toMatchObject({ count: 5, direct: 0, sections: { requests: 0 } });
    expect(next.targets[0]).toBe(original.targets[0]);
    expect(
      projectAttentionSnapshot(
        original,
        { target: { kind: "contact", id: "friend" }, section: "connections" },
        1,
      )!.targets[3],
    ).toMatchObject({ count: 7, direct: 1, sections: { connections: 1, requests: 3 } });
    expect(
      projectAttentionSnapshot(
        original,
        { target: { kind: "contact", id: "friend" }, section: "requests" },
        1,
      )!.targets[4],
    ).toMatchObject({ count: 7, direct: 1, sections: { requests: 2 } });
    expect(
      subtractAttention(original.summary, { target: { kind: "contacts", id: "search" } }, 1)
        .sections.search,
    ).toBe(0);
    expect(
      subtractAttention(original.summary, { target: { kind: "contact", id: "friend" } }, 1)
        .contacts,
    ).toBe(5);
  });
  it("preserves missing/unknown data, clamps zeros, and bulk removal clears every hierarchy", () => {
    expect(projectAttentionSnapshot(undefined, table, 1)).toBeUndefined();
    const original = snapshot(),
      unknown = projectAttentionSnapshot(original, undefined, 10)!;
    expect(unknown.summary).toBe(original.summary);
    expect(unknown.targets[0]).toBe(original.targets[0]);
    expect(unknown.unreadCount).toBe(2);
    expect(projectAttentionSnapshot(original, table, 99)!.unreadCount).toBe(0);
    const cleared = projectAttentionSnapshot(original, undefined, 0, true)!;
    expect(cleared.summary).toEqual(emptyAttentionSummary());
    expect(cleared.unreadCount).toBe(0);
    expect(
      cleared.targets.every(
        (value) => value.count === 0 && value.direct === 0 && value.events === 0,
      ),
    ).toBe(true);
  });
  it("builds direct-read references by actual target kind, never child metadata on containers", () => {
    expect(readReference(row(target("group", groupId)))).toEqual({
      target: target("group", groupId),
      groupId,
      eventId: undefined,
      section: undefined,
    });
    expect(readReference(row(target("event", eventId)))).toEqual({
      target: target("event", eventId),
      groupId,
      eventId,
      section: undefined,
    });
    expect(readReference(row(target("table", tableId)))).toEqual(table);
    expect(readReference(row({ kind: "contact", id: "friend" }))).toMatchObject({
      eventId: undefined,
      groupId: undefined,
    });
    expect(
      readReference({ ...row({ kind: "contact", id: "friend" }), section: "connections" }).section,
    ).toBe("connections");
    expect(readReference(row({ kind: "contacts", id: "requests" })).section).toBe("requests");
    expect(attentionKey(table.target)).toBe(`table:${tableId}`);
  });
});
