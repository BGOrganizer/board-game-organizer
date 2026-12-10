import { z } from "zod";
import type { NOTIFICATION_KINDS } from "../models/notifications";
import type { NotificationImage } from "../notificationImage";
import type { NotificationItemDto } from "../notificationItems";
import type {
  NotificationAttentionReference,
  NotificationAttentionSummary,
} from "./notificationAttention";
import { notificationNavigationQuerySchema } from "./notificationAttention";

export const notificationIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const notificationPreferencesSchema = z.object({ eventReminders: z.boolean() }).strict();
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const notificationListQuerySchema = notificationNavigationQuerySchema
  .extend({
    limit: z.coerce.number().int().min(1).max(50).default(5),
    cursor: notificationIdSchema.optional(),
    locale: z.enum(["en", "it"]).optional(),
    kinds: z.enum(["2", "3", "4"]).optional(),
    "x-vercel-protection-bypass": z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export const pushSubscriptionSchema = z
  .object({
    token: z.string().trim().min(16).max(4096),
    platform: z.enum(["web", "android", "ios"]),
    locale: z.enum(["en", "it"]),
  })
  .strict();

export const removePushSubscriptionSchema = z
  .object({ token: z.string().trim().min(16).max(4096) })
  .strict();

export interface NotificationDto {
  id: string;
  kind: (typeof NOTIFICATION_KINDS)[number];
  title: string;
  description: string;
  href: string;
  readAt: string | null;
  createdAt: string;
  image?: NotificationImage;
  /** null means the source explicitly excluded this notification from navigation counts. */
  attention?: NotificationAttentionReference | null;
  attentionItems?: NotificationItemDto[];
  requiresResponse?: boolean;
  groupAttentionType?: "PRIVATE" | "PUBLIC";
}

export interface NotificationListResponse {
  notifications: NotificationDto[];
  unreadCount: number;
  nextCursor: string | null;
  attention?: NotificationAttentionSummary;
}

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;
