import type { ObjectId } from "mongodb";
import type { NotificationItem } from "../notificationItems";

export const RETIRED_NOTIFICATION_KINDS = [
  "group_membership_updated",
  "group_reviewed",
  "group_ban_revoked",
] as const;

export const EVENT_EDIT_NOTIFICATION_KINDS = [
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
] as const;

export const EVENT_NAVIGATION_NOTIFICATION_KINDS = [
  "event_agreement_ready",
  "event_agreement_blocked",
  "event_confirmed",
  "event_replanning",
  "event_terminated",
  ...EVENT_EDIT_NOTIFICATION_KINDS,
] as const;

export const COMMUNITY_NOTIFICATION_KINDS = [
  ...RETIRED_NOTIFICATION_KINDS,
  "group_membership_requested",
  "group_membership_accepted",
  "group_membership_rejected",
  "group_membership_changed",
  "group_review_requested",
  "group_review_approved",
  "group_review_rejected",
  "group_banned",
  "table_invitation",
  "event_agreement_ready",
  "event_agreement_blocked",
  "event_confirmed",
  "event_replanning",
  "event_terminated",
  "organization_invitation",
  "organization_join_requested",
  "organization_membership_changed",
  "organization_review_requested",
  "organization_reviewed",
  "event_published",
  "event_updated",
  ...EVENT_EDIT_NOTIFICATION_KINDS,
  "event_proposal_created",
  "event_proposal_accepted",
  "event_proposal_rejected",
  "event_cancelled",
  "event_booking_requested",
  "event_booking_confirmed",
  "event_booking_removed",
  "event_table_cancelled",
  "event_table_created",
  "event_demonstrator",
] as const;
export type CommunityNotificationKind = (typeof COMMUNITY_NOTIFICATION_KINDS)[number];
export const NOTIFICATION_KINDS = [
  ...COMMUNITY_NOTIFICATION_KINDS,
  "friend_request",
  "friend_request_accepted",
  "follow",
  "group_invitation",
  "group_invitation_accepted",
  "match_invitation",
  "match_invitation_accepted",
  "match_invitation_declined",
  "match_updated",
  "match_created",
  "match_replanning",
  "match_terminated",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type PushPlatform = "web" | "android" | "ios";
export type PushProvider = "fcm" | "apns";

/** Persisted notification inbox item. Push delivery is best-effort transport. */
export interface Notification {
  _id: ObjectId;
  recipientUserId: string;
  actorUserId: string;
  kind: NotificationKind;
  title: string;
  description: string;
  /** Immutable formatting inputs for per-device delivery; absent on historical records. */
  copy?: { actorName: string; resourceName?: string; formatVersion?: 2; banUntil?: string };
  href: string;
  readAt?: Date;
  /** Recipient-owned partial acknowledgements; notification is read only when all items are read. */
  attentionItems?: NotificationItem[];
  createdAt: Date;
}

/** One browser or native installation registered for remote push. */
export interface PushSubscription {
  _id: ObjectId;
  userId: string;
  token: string;
  platform: PushPlatform;
  provider: PushProvider;
  locale: "en" | "it";
  createdAt: Date;
  updatedAt: Date;
}

export const NOTIFICATION_INDEXES = [
  { key: { recipientUserId: 1, createdAt: -1 } },
  { key: { recipientUserId: 1, readAt: 1 } },
  { key: { actorUserId: 1 } },
] as const;

export const PUSH_SUBSCRIPTION_INDEXES = [
  { key: { token: 1 }, unique: true },
  { key: { userId: 1, updatedAt: -1 } },
] as const;
