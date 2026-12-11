import { notificationItemId } from "@board-game-organizer/schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  device: { isDevice: true },
  platform: { OS: "android" },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getDevicePushTokenAsync: vi.fn(),
}));

vi.mock("expo-device", () => mocks.device);
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-notifications", () => ({
  PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: mocks.setNotificationHandler,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  getDevicePushTokenAsync: mocks.getDevicePushTokenAsync,
}));

import {
  configureNotificationHandler,
  notificationHref,
  notificationItemHref,
  registerMobilePush,
  requestMobilePushPermission,
} from "../push-notifications";

describe("mobile push notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.device.isDevice = true;
    mocks.platform.OS = "android";
    mocks.getPermissionsAsync.mockResolvedValue({ status: "granted" });
    mocks.requestPermissionsAsync.mockResolvedValue({ status: "granted" });
    mocks.getDevicePushTokenAsync.mockResolvedValue({ data: "native-token" });
  });

  it("routes community links to authenticated native destinations and rejects unsafe paths", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(
      notificationHref({ href: `/organizations/${id}`, kind: "organization_invitation" }),
    ).toBe("/groups");
    expect(notificationHref({ href: "/moderation", kind: "organization_review_requested" })).toBe(
      "/moderation",
    );
    expect(notificationHref({ href: 123 })).toBe("/notifications");
    expect(notificationHref({ href: "/profiles/user_viewed" })).toBe("/user/user_viewed");
    expect(notificationHref({ href: "/profiles/../profile" })).toBe("/notifications");
    expect(notificationHref({ href: "https://evil.test/profiles/user_viewed" })).toBe(
      "/notifications",
    );
    for (const href of [
      `https://evil.test/organizations/${id}`,
      "/organizations/invalid",
      `/organizations/${id}/edit`,
      `/organizations/${id}?redirect=evil`,
    ])
      expect(notificationHref({ href })).toBe("/notifications");
  });

  it("opens the requested group review from inbox and push data without accepting arbitrary paths", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(notificationHref({ href: `/moderation/${id}`, kind: "group_review_requested" })).toBe(
      `/moderation/${id}`,
    );
    expect(notificationHref({ href: "/moderation", kind: "group_review_requested" })).toBe(
      "/moderation",
    );
    for (const href of [
      "/moderation/invalid",
      "/moderation/../profile",
      `/moderation/${id}/edit`,
      `/moderation/${id}?redirect=https://evil.test`,
      `/moderation/${id}#profile`,
      `https://evil.test/moderation/${id}`,
      `//evil.test/moderation/${id}`,
    ])
      expect(notificationHref({ href, kind: "group_review_requested" })).toBe("/notifications");
  });

  it("preserves precise inbox and push item hints only on allowed matching native resources", () => {
    const id = "11111111-1111-4111-8111-111111111111",
      tableId = "22222222-2222-4222-8222-222222222222";
    const point = notificationItemId(tableId, "game", 1),
      date = notificationItemId(id, "dates"),
      group = notificationItemId(id, "invitation");
    expect(
      notificationItemHref({
        href: `/events/${id}`,
        kind: "event_updated",
        attentionItems: [{ id: point, revision: 1, readAt: null }],
      }),
    ).toBe(`/event/table?eventId=${id}&tableId=${tableId}&attention=${encodeURIComponent(point)}`);
    expect(
      notificationItemHref({
        href: `/groups/${id}`,
        kind: "group_invitation",
        attentionItems: [{ id: group, revision: 1, readAt: null }],
      }),
    ).toBe(`/group/${id}?tab=info&attention=${encodeURIComponent(group)}`);
    expect(notificationItemHref({ href: "/contacts", kind: "follow" })).toBe(
      "/contacts?tab=connections",
    );
    expect(
      notificationHref({ href: `/events/${id}`, kind: "event_updated", attentionItemId: date }),
    ).toBe(`/event/${id}?tab=details&attention=${encodeURIComponent(date)}`);
    expect(
      notificationHref({
        href: `/events/${id}/tables/${tableId}`,
        kind: "event_updated",
        attentionItemId: point,
      }),
    ).toBe(`/event/table?eventId=${id}&tableId=${tableId}&attention=${encodeURIComponent(point)}`);
    expect(notificationHref({ href: `/events/${id}`, attentionItemId: point })).toBe(
      `/event/${id}`,
    );
    expect(notificationHref({ href: `/events/${id}`, attentionItemId: "bad" })).toBe(
      `/event/${id}`,
    );
    expect(notificationHref({ href: `/unsafe/${id}`, attentionItemId: date })).toBe(
      "/notifications",
    );
  });
  it("preserves role-change member hints in Members without performing a domain action", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const point = notificationItemId(id, "member", "user_member");
    const expected = `/group/${id}?tab=members&attention=${encodeURIComponent(point)}`;
    expect(
      notificationItemHref({
        href: `/groups/${id}`,
        kind: "group_membership_changed",
        attentionItems: [{ id: point, revision: 2, readAt: null }],
      }),
    ).toBe(expected);
    expect(
      notificationHref({
        href: `/groups/${id}`,
        kind: "group_membership_changed",
        attentionItemId: point,
      }),
    ).toBe(expected);
    expect(
      notificationHref({ href: `https://evil.test/groups/${id}`, attentionItemId: point }),
    ).toBe("/notifications");
  });

  it("opens the table participant selected by an accepted invitation or booking", () => {
    const eventId = "11111111-1111-4111-8111-111111111111";
    const tableId = "22222222-2222-4222-8222-222222222222";
    const point = notificationItemId(tableId, "participant", "user_player", "table");
    const href = `/events/${eventId}/tables/${tableId}`;
    const expected = `/event/table?eventId=${eventId}&tableId=${tableId}&tab=participants&attention=${encodeURIComponent(point)}`;
    expect(
      notificationItemHref({
        href,
        kind: "table_invitation_accepted",
        attentionItems: [{ id: point, revision: 1, readAt: null }],
      }),
    ).toBe(expected);
    expect(
      notificationHref({
        href,
        kind: "event_booking_confirmed",
        attentionItemId: point,
      }),
    ).toBe(expected);
  });
  it.each([
    ["follow", "connections"],
    ["friend_request_accepted", "connections"],
    ["friend_request", "requests"],
  ] as const)("routes %s to its exact Contacts tab for inbox and push", (kind, tab) => {
    expect(notificationItemHref({ kind, href: "/contacts" })).toBe(`/contacts?tab=${tab}`);
    expect(notificationHref({ kind, href: "/contacts" })).toBe(`/contacts?tab=${tab}`);
    expect(notificationHref({ href: `/contacts?tab=${tab}` })).toBe(`/contacts?tab=${tab}`);
    expect(notificationHref({ href: "/contacts", tab })).toBe(`/contacts?tab=${tab}`);
  });

  it.each([
    ["group_invitation", "info"],
    ["group_membership_requested", "members"],
    ["group_membership_accepted", "info"],
    ["group_review_approved", "info"],
    ["group_review_rejected", "info"],
  ] as const)("routes %s to the Group owner tab", (kind, tab) => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(notificationItemHref({ kind, href: `/groups/${id}` })).toBe(`/group/${id}?tab=${tab}`);
    expect(notificationHref({ kind, href: `/groups/${id}` })).toBe(`/group/${id}?tab=${tab}`);
    expect(notificationHref({ href: `/groups/${id}?tab=${tab}` })).toBe(`/group/${id}?tab=${tab}`);
  });

  it.each([
    "event_confirmed",
    "event_replanning",
    "event_terminated",
    "event_date_added",
    "event_date_removed",
    "event_date_updated",
    "event_location_added",
    "event_location_removed",
    "event_location_updated",
    "event_planning_mode_changed",
    "event_player_preference_changed",
    "event_date_proposals_enabled",
    "event_date_proposals_disabled",
    "event_location_proposals_enabled",
    "event_location_proposals_disabled",
    "event_table_added",
    "event_table_removed",
  ] as const)("keeps %s on its Event owner and exact tab", (kind) => {
    const id = "11111111-1111-4111-8111-111111111111";
    const tab =
      kind === "event_table_added" || kind === "event_table_removed" ? "tables" : "details";
    expect(notificationItemHref({ kind, href: `/events/${id}` })).toBe(`/event/${id}?tab=${tab}`);
    expect(notificationHref({ kind, href: `/events/${id}`, tab })).toBe(`/event/${id}?tab=${tab}`);
    expect(notificationHref({ href: `/events/${id}?tab=${tab}` })).toBe(`/event/${id}?tab=${tab}`);
  });

  it("uses the saved Groups top tab when the affected group is no longer accessible", () => {
    const href = "/groups/11111111-1111-4111-8111-111111111111";
    expect(
      notificationItemHref({ kind: "group_member_removed", href, groupAttentionType: "PUBLIC" }),
    ).toBe("/groups?tab=public");
    expect(
      notificationItemHref({
        kind: "group_invitation_revoked",
        href,
        groupAttentionType: "PRIVATE",
      }),
    ).toBe("/groups?tab=private");
    expect(notificationHref({ href: "/events", tab: "mine" })).toBe("/events?section=mine");
    expect(notificationItemHref({ href, kind: "event_cancelled" })).toBe("/events?section=mine");
    expect(notificationHref({ href: "/groups", tab: "public" })).toBe("/groups?tab=public");
    expect(notificationHref({ href: "/groups?tab=private" })).toBe("/groups?tab=private");
    expect(notificationHref({ href: "/groups?tab=connections" })).toBe("/groups");
  });

  it("opens a newly accepted social link in Connections", () => {
    expect(
      notificationItemHref({
        kind: "friend_invitation_accepted",
        href: "/contacts?tab=connections",
      }),
    ).toBe("/contacts?tab=connections");
  });

  it("retains the Event-owned new Table point without retargeting its alert to the Table", () => {
    const eventId = "11111111-1111-4111-8111-111111111111";
    const tableId = "22222222-2222-4222-8222-222222222222";
    const point = notificationItemId(eventId, "table", tableId);
    expect(
      notificationItemHref({
        kind: "event_table_added",
        href: `/events/${eventId}`,
        attentionItems: [{ id: point, revision: 1, readAt: null }],
      }),
    ).toBe(`/event/${eventId}?tab=tables&attention=${encodeURIComponent(point)}`);
    expect(
      notificationHref({
        kind: "event_table_added",
        href: `/events/${eventId}`,
        attentionItemId: point,
      }),
    ).toBe(`/event/${eventId}?tab=tables&attention=${encodeURIComponent(point)}`);
  });

  it("routes exclusion to Groups and rejects ambiguous or foreign query parameters", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(notificationHref({ kind: "group_banned", href: `/groups/${id}` })).toBe("/groups");
    for (const href of [
      `/groups/${id}?redirect=/profile`,
      `/events/${id}?tab=details&tab=tables`,
      `/events/${id}?attention=one&attention=two`,
      `/events/${id}?tab=details?redirect=/profile`,
      `/events/${id}#profile`,
    ])
      expect(notificationHref({ href })).toBe("/notifications");
    expect(notificationHref({ href: `/groups/${id}?tab=tables` })).toBe(`/group/${id}`);
    expect(notificationHref({ href: `/events/${id}?tab=members` })).toBe(`/event/${id}`);
  });

  it("configures foreground notification behavior", async () => {
    configureNotificationHandler();
    const handler = mocks.setNotificationHandler.mock.calls[0]?.[0];
    await expect(handler.handleNotification()).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    });
  });

  it("returns unsupported outside Android and iOS", async () => {
    mocks.platform.OS = "web";
    await expect(registerMobilePush()).resolves.toEqual({ status: "unsupported" });
  });

  it("requests native permission before token registration", async () => {
    mocks.getPermissionsAsync.mockResolvedValue({ status: "undetermined", canAskAgain: true });

    await expect(requestMobilePushPermission()).resolves.toEqual({ status: "granted" });
    expect(mocks.requestPermissionsAsync).toHaveBeenCalledOnce();
    expect(mocks.getDevicePushTokenAsync).not.toHaveBeenCalled();
  });

  it("does not repeat the prompt when native permission cannot be requested again", async () => {
    mocks.getPermissionsAsync.mockResolvedValue({ status: "denied", canAskAgain: false });

    await expect(requestMobilePushPermission()).resolves.toEqual({
      status: "denied",
      canAskAgain: false,
    });
    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it("creates Android channel and returns FCM device token on an emulator", async () => {
    mocks.device.isDevice = false;
    await expect(registerMobilePush()).resolves.toEqual({
      status: "granted",
      token: "native-token",
      platform: "android",
    });
    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith("default", {
      name: "Notifications",
      importance: 4,
      showBadge: true,
      vibrationPattern: [0, 250, 250, 250],
    });
    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it("requests permission on iOS and handles grant or denial", async () => {
    mocks.platform.OS = "ios";
    mocks.getPermissionsAsync.mockResolvedValue({ status: "undetermined", canAskAgain: true });
    await expect(registerMobilePush()).resolves.toMatchObject({
      status: "granted",
      platform: "ios",
    });
    expect(mocks.setNotificationChannelAsync).not.toHaveBeenCalled();

    mocks.requestPermissionsAsync.mockResolvedValue({ status: "denied", canAskAgain: false });
    await expect(registerMobilePush()).resolves.toEqual({
      status: "denied",
      canAskAgain: false,
    });
  });

  it("allows only known in-app notification links", () => {
    expect(notificationHref({ href: "/contacts" })).toBe("/contacts");
    expect(notificationHref({ href: "/contacts", kind: "friend_request" })).toBe(
      "/contacts?tab=requests",
    );
    expect(notificationHref({ href: "/contacts", kind: "friend_request_accepted" })).toBe(
      "/contacts?tab=connections",
    );
    expect(notificationHref({ href: "/matches" })).toBe("/tables");
    expect(notificationHref({ href: "/tables" })).toBe("/tables");
    expect(notificationHref({ href: "/groups" })).toBe("/groups");
    expect(notificationHref({ href: "/matches/507f1f77bcf86cd799439011" })).toBe("/tables");
    expect(notificationHref({ href: "/groups/507f1f77bcf86cd799439012" })).toBe(
      "/group/507f1f77bcf86cd799439012",
    );
    expect(notificationHref({ href: "/groups/4ddc08de-7d21-4e90-8560-a478ab935224" })).toBe(
      "/group/4ddc08de-7d21-4e90-8560-a478ab935224",
    );
    expect(notificationHref({ href: "/matches/5b3adbd6-8490-488a-b0ce-dd8e852734ba" })).toBe(
      "/tables",
    );
    expect(notificationHref({ href: "/groups/not-a-valid-uuid" })).toBe("/notifications");
    expect(notificationHref({ href: "/groups/../profile" })).toBe("/notifications");
    expect(notificationHref({ href: "/notifications" })).toBe("/notifications");
    expect(notificationHref({ href: "https://evil.example" })).toBe("/notifications");
    expect(notificationHref(null)).toBe("/notifications");
  });
});
