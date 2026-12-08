import { notificationListQuerySchema } from "@board-game-organizer/schemas";
import { corsJson, corsOptions } from "@/app/lib/cors";
import { getDb, withTransaction } from "@/app/lib/db";
import { bgoAuth } from "@/app/lib/mcp/actor";
import { NotificationAttentionRepository } from "@/app/lib/notifications/notification-attention.repository";
import { notificationNavigationReply } from "@/app/lib/notifications/notification-navigation-transport";
import { NotificationsRepository } from "@/app/lib/notifications/notifications.repository";

export const OPTIONS = corsOptions;

export async function GET(request: Request) {
  const { userId } = await bgoAuth();
  if (!userId) return corsJson({ error: "Unauthorized" }, { status: 401 }, request);
  const params = new URL(request.url).searchParams;
  const parsed = notificationListQuerySchema.safeParse(Object.fromEntries(params));
  if (!parsed.success || [...params.keys()].some((key) => params.getAll(key).length !== 1)) {
    return corsJson({ error: "Invalid query" }, { status: 400 }, request);
  }

  try {
    const db = await getDb();
    const result = await new NotificationsRepository(db).list(
      userId,
      parsed.data.limit,
      parsed.data.cursor,
      parsed.data.locale,
      parsed.data.kinds,
    );
    const attention = await new NotificationAttentionRepository(db).snapshot(
      userId,
      [],
      result.notifications.filter((row) => !row.readAt).map((row) => row.id),
    );
    return corsJson(
      notificationNavigationReply(
        {
          ...result,
          unreadCount: attention.snapshot.unreadCount,
          attention: attention.snapshot.summary,
          notifications: result.notifications.map((row) => ({
            ...row,
            attention: attention.references.get(row.id) ?? null,
            attentionItems: attention.references.has(row.id)
              ? attention.personalNotificationIds.has(row.id)
                ? row.attentionItems?.filter((item) =>
                    attention.references.get(row.id)?.itemIds?.includes(item.id),
                  )
                : row.attentionItems
              : undefined,
          })),
        },
        parsed.data.navigation,
      ),
      { headers: { "Cache-Control": "private, no-store" } },
      request,
    );
  } catch {
    return corsJson({ error: "Internal server error" }, { status: 500 }, request);
  }
}

async function updateAll(request: Request, action: "read" | "delete") {
  const { userId } = await bgoAuth();
  if (!userId) return corsJson({ error: "Unauthorized" }, { status: 401 }, request);
  const params = new URL(request.url).searchParams;
  if (
    [...params.keys()].some((key) => key !== "x-vercel-protection-bypass") ||
    params.getAll("x-vercel-protection-bypass").length > 1
  ) {
    return corsJson({ error: "Invalid query" }, { status: 400 }, request);
  }

  try {
    await withTransaction(async (session, db) => {
      const repository = new NotificationsRepository(db, session);
      if (action === "delete") await repository.deleteAll(userId);
      else await repository.markAllRead(userId);
    });
    return corsJson(
      { success: true },
      { headers: { "Cache-Control": "private, no-store" } },
      request,
    );
  } catch {
    return corsJson({ error: "Internal server error" }, { status: 500 }, request);
  }
}

export const PATCH = (request: Request) => updateAll(request, "read");
export const DELETE = (request: Request) => updateAll(request, "delete");
