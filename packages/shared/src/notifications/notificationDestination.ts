import {
  EVENT_NAVIGATION_NOTIFICATION_KINDS,
  type NotificationDto,
  notificationItemIdSchema,
  TABLE_ACTIVITY_NOTIFICATION_KINDS,
  TABLE_EDIT_NOTIFICATION_KINDS,
  TABLE_PROPOSAL_NOTIFICATION_KINDS,
} from "@board-game-organizer/schemas";
import { attentionReference } from "./notificationAttention";
import { notificationChangeTab } from "./notificationChanges";

const explicitlyRead = new Set<NotificationDto["kind"]>([
  "follow",
  "friend_request",
  "friend_request_accepted",
  "group_invitation",
  "group_membership_requested",
  "group_membership_accepted",
  "group_membership_rejected",
  "group_review_requested",
  "group_review_approved",
  "group_review_rejected",
  "group_banned",
  ...EVENT_NAVIGATION_NOTIFICATION_KINDS,
  ...TABLE_EDIT_NOTIFICATION_KINDS,
  ...TABLE_PROPOSAL_NOTIFICATION_KINDS,
  ...TABLE_ACTIVITY_NOTIFICATION_KINDS,
]);

export function shouldReadOnNotificationOpen(
  notification: Pick<NotificationDto, "href" | "kind" | "attention" | "attentionItems">,
) {
  if (notification.attentionItems?.length || explicitlyRead.has(notification.kind)) return false;
  const reference = attentionReference(notification);
  return !reference || reference.target.kind === "contact" || reference.target.kind === "contacts";
}

/** A precise link is navigation only. Opening it never acknowledges every affected item. */
export function notificationDestination(
  notification: Pick<NotificationDto, "href" | "kind" | "attention" | "attentionItems">,
) {
  if (
    /^\/contacts(?:\?tab=(?:connections|requests))?$/.test(notification.href) ||
    /^\/profiles\/[a-z\d_-]+$/i.test(notification.href)
  ) {
    if (notification.kind === "friend_request")
      return { href: "/contacts", itemId: undefined, section: "requests" as const };
    if (notification.kind === "follow" || notification.kind === "friend_request_accepted")
      return { href: "/contacts", itemId: undefined, section: "connections" as const };
  }
  if (
    (notification.kind === "group_banned" || notification.kind === "group_membership_rejected") &&
    /^\/groups(?:\/[a-f\d-]{36})?$/i.test(notification.href)
  )
    return { href: "/groups", itemId: undefined, section: undefined };

  const isTableLink = /^\/events\/[a-f\d-]{36}\/tables\/([a-f\d-]{36})$/i.exec(notification.href);
  const sectionForKind =
    notification.kind === "group_membership_requested"
      ? ("members" as const)
      : notification.kind === "group_invitation" ||
          notification.kind === "group_membership_accepted" ||
          notification.kind === "group_review_approved" ||
          notification.kind === "group_review_rejected"
        ? ("info" as const)
        : notification.kind === "event_table_added" || notification.kind === "event_table_removed"
          ? ("tables" as const)
          : (TABLE_EDIT_NOTIFICATION_KINDS as readonly string[]).includes(notification.kind) ||
              (TABLE_PROPOSAL_NOTIFICATION_KINDS as readonly string[]).includes(
                notification.kind,
              ) ||
              (!isTableLink &&
                (EVENT_NAVIGATION_NOTIFICATION_KINDS as readonly string[]).includes(
                  notification.kind,
                ))
            ? ("details" as const)
            : undefined;
  const reference = attentionReference(notification);
  const item =
    reference &&
    (notification.attentionItems?.find(
      (point) => !point.readAt && notificationItemIdSchema.safeParse(point.id).success,
    ) ??
      reference.itemIds
        ?.map((id) => ({ id }))
        .find((point) => notificationItemIdSchema.safeParse(point.id).success));
  if (!item) {
    const section =
      sectionForKind ??
      (isTableLink &&
      notificationChangeTab({ kind: "table", id: isTableLink[1] }, notification.kind) ===
        "participants"
        ? ("participants" as const)
        : undefined);
    return { href: notification.href, itemId: undefined, section };
  }
  const [resource, scope, field] = JSON.parse(item.id) as [string, string, string];
  const href = reference.eventId
    ? resource === "event"
      ? `/events/${reference.eventId}`
      : `/events/${reference.eventId}/tables/${scope}`
    : notification.href;
  return {
    href,
    itemId: item.id,
    section:
      sectionForKind ??
      (resource === "group" && ["member", "members"].includes(field)
        ? ("members" as const)
        : resource === "table" &&
            notificationChangeTab({ kind: "table", id: scope }, notification.kind, item.id) ===
              "participants"
          ? ("participants" as const)
          : undefined),
  };
}
export function notificationWebHref(notification: Parameters<typeof notificationDestination>[0]) {
  const { href, itemId, section } = notificationDestination(notification);
  return itemId
    ? `${href}?${section ? `tab=${section}&` : ""}attention=${encodeURIComponent(itemId)}#attention-${encodeURIComponent(itemId)}`
    : section
      ? `${href}?tab=${section}`
      : href;
}
