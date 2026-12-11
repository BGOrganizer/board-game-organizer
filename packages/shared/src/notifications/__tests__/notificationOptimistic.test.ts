import { describe, expect, it } from "vitest";
import { emptyAttentionSummary } from "../notificationAttention";
import { notificationReadProtected, optimisticNotificationData } from "../notificationOptimistic";

const at = "2030-01-01T00:00:00.000Z";
const page = (notifications: Array<{ id: string; readAt: string | null }>, unreadCount = 4) => ({
  pages: [
    { notifications, unreadCount, nextCursor: "next" },
    { notifications: [], unreadCount, nextCursor: null },
  ],
  pageParams: ["", "next"],
});
const data = page([
  { id: "one", readAt: null },
  { id: "two", readAt: at },
]);
const apply = (
  action: "read" | "delete",
  id: string | undefined,
  known = false,
  input: unknown = data,
) => optimisticNotificationData(input, action, id, "pending-time", known) as typeof data;

describe("notification operation projection", () => {
  it("marks one existing notification and its counter across pages without changing cursors", () => {
    const result = apply("read", "one");
    expect(result.pages.map((row) => row.unreadCount)).toEqual([3, 3]);
    expect(result.pages[0].notifications).toEqual([
      { id: "one", readAt: "pending-time" },
      { id: "two", readAt: at },
    ]);
    expect(result.pageParams).toEqual(data.pageParams);
    expect(result.pages[0].nextCursor).toBe("next");
    expect(data.pages[0].notifications[0].readAt).toBeNull();
    expect(apply("read", "two", true).pages[0].unreadCount).toBe(4);
  });
  it("updates cached bell/locale counters when the target is known from another inbox", () => {
    expect(apply("read", "unloaded", true).pages[0].unreadCount).toBe(3);
    expect(apply("read", "unloaded").pages[0].unreadCount).toBe(4);
  });
  it("removes only its target and decrements only an unread notification", () => {
    expect(apply("delete", "one").pages[0]).toMatchObject({
      unreadCount: 3,
      notifications: [{ id: "two" }],
    });
    expect(apply("delete", "two").pages[0]).toMatchObject({
      unreadCount: 4,
      notifications: [{ id: "one" }],
    });
    expect(apply("delete", "unknown").pages[0].notifications).toEqual(data.pages[0].notifications);
    // Another committed operation already removed a once-loaded target: do not
    // decrement an unrelated notification's counter a second time.
    expect(
      (optimisticNotificationData(page([]), "delete", "one", at, true, true) as typeof data)
        .pages[0].unreadCount,
    ).toBe(4);
  });
  it("clears every loaded page, count and cursor without changing the source snapshot", () => {
    const source = {
      pages: [
        { notifications: [{ id: "one", readAt: null }], unreadCount: 7, nextCursor: "one" },
        { notifications: [{ id: "two", readAt: at }], unreadCount: 7, nextCursor: "two" },
      ],
      pageParams: ["", "one"],
    };
    const result = apply("delete", undefined, false, source);
    expect(result.pages).toEqual([
      { notifications: [], unreadCount: 0, nextCursor: null },
      { notifications: [], unreadCount: 0, nextCursor: null },
    ]);
    expect(result.pageParams).toBe(source.pageParams);
    expect(source.pages[0].notifications).toHaveLength(1);
    expect(source.pages[0].nextCursor).toBe("one");
    expect(optimisticNotificationData(undefined, "delete", undefined, at, false)).toBeUndefined();
  });
  it("coordinates actual entity summaries on single read/delete and bulk actions without changing unknown or already-read slices", () => {
    const summary = { ...emptyAttentionSummary(), tables: 4, events: 4, groups: 4 };
    const source = { ...data, pages: data.pages.map((page) => ({ ...page, attention: summary })) };
    const reference = {
      target: { kind: "table" as const, id: "11111111-1111-4111-8111-111111111111" },
      eventId: "22222222-2222-4222-8222-222222222222",
      groupId: "33333333-3333-4333-8333-333333333333",
      historyTableIds: ["11111111-1111-4111-8111-111111111111"],
    };
    for (const action of ["read", "delete"] as const) {
      const changed = optimisticNotificationData(
        source,
        action,
        "one",
        at,
        true,
        true,
        reference,
      ) as typeof source;
      expect(changed.pages[0].attention).toEqual({ ...summary, tables: 3 });
      expect(
        (
          optimisticNotificationData(
            source,
            action,
            "two",
            at,
            true,
            true,
            reference,
          ) as typeof source
        ).pages[0].attention,
      ).toBe(summary);
      expect(
        (optimisticNotificationData(source, action, "one", at, true, true) as typeof source)
          .pages[0].attention,
      ).toBe(summary);
      expect(
        (optimisticNotificationData(source, action, undefined, at, false) as typeof source).pages[0]
          .attention,
      ).toEqual(action === "read" ? summary : emptyAttentionSummary());
    }
  });
  it("marks all loaded rows while preserving existing read timestamps", () => {
    const result = apply("read", undefined);
    expect(result.pages.map((row) => row.unreadCount)).toEqual([4, 4]);
    expect(result.pages[0].notifications).toEqual([
      { id: "one", readAt: "pending-time" },
      { id: "two", readAt: at },
    ]);
  });
  it("keeps legacy proposal policy metadata and permits informational Table invitation reads", () => {
    const protectedData = page([
      { id: "one", readAt: null, kind: "event_proposal_created", requiresResponse: true } as never,
    ]);
    expect(apply("read", "one", true, protectedData)).toBe(protectedData);
    expect(
      apply("read", undefined, true, protectedData).pages[0].notifications[0].readAt,
    ).toBeNull();
    expect(apply("delete", "one", true, protectedData).pages[0].notifications).toEqual([]);
    expect(notificationReadProtected({ kind: "event_proposal_created" })).toBe(true);
    expect(notificationReadProtected({ kind: "table_invitation", requiresResponse: true })).toBe(
      false,
    );
    expect(notificationReadProtected({ kind: "table_invitation", requiresResponse: false })).toBe(
      false,
    );
    expect(notificationReadProtected({ kind: "follow" })).toBe(false);
  });
  it("reads a Group invitation while preserving its still-pending decision", () => {
    const invitation = {
      id: "one",
      readAt: null,
      kind: "group_invitation",
      requiresResponse: true,
    };
    const source = page([invitation]);
    for (const id of ["one", undefined]) {
      expect(apply("read", id, true, source).pages[0].notifications).toEqual([
        { ...invitation, readAt: "pending-time" },
      ]);
    }
    expect(notificationReadProtected({ kind: "group_invitation" })).toBe(false);
  });
  it("does not create missing inbox data or negative counts", () => {
    expect(optimisticNotificationData(undefined, "read", "one", at, false)).toBeUndefined();
    expect(apply("delete", "unloaded", true, page([], 0)).pages[0].unreadCount).toBe(0);
  });
});
