import { type NotificationDto, notificationItemIdSchema } from "@board-game-organizer/schemas";
import { notificationDestination } from "@board-game-organizer/shared";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export function notificationItemHref(
  notification: Pick<
    NotificationDto,
    "href" | "kind" | "attention" | "attentionItems" | "groupAttentionType"
  >,
): ReturnType<typeof notificationHref> {
  const { href, itemId, section } = notificationDestination(notification);
  return notificationHref({ href, kind: notification.kind, attentionItemId: itemId, tab: section });
}

export type MobilePushPermissionResult =
  | { status: "granted" }
  | { status: "denied"; canAskAgain: boolean }
  | { status: "unsupported" };

export type MobilePushResult =
  | { status: "granted"; token: string; platform: "android" | "ios" }
  | { status: "denied"; canAskAgain: boolean }
  | { status: "unsupported" };

export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export async function requestMobilePushPermission(): Promise<MobilePushPermissionResult> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return { status: "unsupported" };
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Notifications",
      importance: Notifications.AndroidImportance.HIGH,
      showBadge: true,
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  let permission = await Notifications.getPermissionsAsync();
  if (permission.status !== "granted" && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  return permission.status === "granted"
    ? { status: "granted" }
    : { status: "denied", canAskAgain: permission.canAskAgain };
}

export async function registerMobilePush(): Promise<MobilePushResult> {
  const permission = await requestMobilePushPermission();
  if (permission.status !== "granted") return permission;
  const token = await Notifications.getDevicePushTokenAsync();
  return {
    status: "granted",
    token: String(token.data),
    platform: Platform.OS === "android" ? "android" : "ios",
  };
}

export function notificationHref(
  data: unknown,
):
  | "/contacts"
  | "/contacts?tab=connections"
  | "/contacts?tab=requests"
  | "/tables"
  | "/groups"
  | "/groups?tab=private"
  | "/groups?tab=public"
  | "/notifications"
  | `/user/${string}`
  | `/match/${string}`
  | `/group/${string}`
  | `/organization/${string}`
  | `/event/${string}`
  | `/event/table?eventId=${string}&tableId=${string}`
  | "/events"
  | "/events?section=mine"
  | "/moderation"
  | `/moderation/${string}` {
  if (!data || typeof data !== "object") return "/notifications";
  const {
    href,
    kind,
    attentionItemId,
    tab: suppliedTab,
  } = data as {
    href?: unknown;
    kind?: unknown;
    attentionItemId?: unknown;
    tab?: unknown;
  };
  if (typeof href !== "string" || href.includes("#")) return "/notifications";
  const [path, query = "", ...extra] = href.split("?");
  if (extra.length) return "/notifications";
  const params = new URLSearchParams(query);
  if (
    [...params.keys()].some((key) => key !== "tab" && key !== "attention") ||
    params.getAll("tab").length > 1 ||
    params.getAll("attention").length > 1
  )
    return "/notifications";
  const route = nativeNotificationPath(path, kind);
  if (route === "/notifications") return route;
  const requestedItem = attentionItemId ?? params.get("attention");
  let itemId: string | undefined;
  let field: string | undefined;
  if (notificationItemIdSchema.safeParse(requestedItem).success) {
    const [owner, id, itemField] = JSON.parse(requestedItem as string) as string[];
    const table = /^\/events\/[a-f\d-]{36}\/tables\/([a-f\d-]{36})$/i.exec(path);
    if (
      (owner === "group" && path === `/groups/${id}`) ||
      (owner === "event" && path === `/events/${id}`) ||
      (owner === "table" && table?.[1] === id)
    ) {
      itemId = requestedItem as string;
      field = itemField;
    }
  }
  const requestedTab = typeof suppliedTab === "string" ? suppliedTab : params.get("tab");
  let tab: string | undefined;
  if (route === "/events" && requestedTab === "mine") return "/events?section=mine";
  if (route === "/contacts" && (requestedTab === "connections" || requestedTab === "requests")) {
    tab = requestedTab;
  } else if (route === "/groups" && (requestedTab === "private" || requestedTab === "public")) {
    tab = requestedTab;
  } else if (route.startsWith("/group/")) {
    if (requestedTab === "info" || requestedTab === "members") tab = requestedTab;
    else if (kind === "group_membership_requested") tab = "members";
    else if (
      [
        "group_invitation",
        "group_membership_accepted",
        "group_review_approved",
        "group_review_rejected",
      ].includes(String(kind))
    )
      tab = "info";
    else if (field === "member" || field === "members") tab = "members";
  } else if (route.startsWith("/event/")) {
    if (route.startsWith("/event/table?")) {
      if (requestedTab === "results") tab = requestedTab;
      else if (requestedTab === "participants" || field === "invitation" || field === "participant")
        tab = "participants";
    } else if (requestedTab === "details" || requestedTab === "tables") tab = requestedTab;
    else if (kind === "event_table_added" || kind === "event_table_removed") tab = "tables";
    else if (typeof kind === "string" && kind.startsWith("event_")) tab = "details";
  }
  const hints = new URLSearchParams();
  if (tab) hints.set("tab", tab);
  if (itemId) hints.set("attention", itemId);
  return (hints.size ? `${route}${route.includes("?") ? "&" : "?"}${hints}` : route) as ReturnType<
    typeof notificationHref
  >;
}

function nativeNotificationPath(href: string, kind: unknown): ReturnType<typeof notificationHref> {
  const uuid = "[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}";
  if (href === "/notifications") return "/notifications";
  if (kind === "group_banned" && new RegExp(`^/groups(?:/${uuid})?$`, "i").test(href))
    return "/groups";
  const profile = /^\/profiles\/([A-Za-z0-9_-]{1,128})$/.exec(href);
  if (profile) return `/user/${profile[1]}`;
  const group = new RegExp(`^/groups/([a-f\\d]{24}|${uuid})$`, "i").exec(href);
  if (group) return `/group/${group[1]}`;
  if (new RegExp(`^/organizations/${uuid}$`, "i").test(href)) return "/groups";
  const event = new RegExp(`^/events/(${uuid})(?:/tables/(${uuid}))?$`, "i").exec(href);
  if (event)
    return event[2] ? `/event/table?eventId=${event[1]}&tableId=${event[2]}` : `/event/${event[1]}`;
  if (href === "/events") return "/events";
  if (
    href === "/tables" ||
    href === "/matches" ||
    new RegExp(`^/matches/([a-f\\d]{24}|${uuid})$`, "i").test(href)
  )
    return "/tables";
  if (href === "/moderation") return "/moderation";
  if (new RegExp(`^/moderation/${uuid}$`, "i").test(href)) return href as `/moderation/${string}`;
  if (href === "/contacts") {
    if (kind === "friend_request") return "/contacts?tab=requests";
    if (
      kind === "follow" ||
      kind === "friend_request_accepted" ||
      kind === "friend_invitation_accepted"
    )
      return "/contacts?tab=connections";
    return "/contacts";
  }
  return href === "/groups" ? href : "/notifications";
}
