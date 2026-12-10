import { notificationPreferencesSchema, type User } from "@board-game-organizer/schemas";
import { corsJson, corsOptions } from "@/app/lib/cors";
import { COLLECTIONS, getDb } from "@/app/lib/db";
import { ensureCurrentUser } from "@/app/lib/ensureCurrentUser";
import { bgoAuth } from "@/app/lib/mcp/actor";

export const OPTIONS = corsOptions;

async function preferences(request: Request, write: boolean) {
  const { userId } = await bgoAuth();
  const init = { headers: { "Cache-Control": "private, no-store" } };
  if (!userId) return corsJson({ error: "Unauthorized" }, { ...init, status: 401 }, request);
  const input = write
    ? notificationPreferencesSchema.safeParse(await request.json().catch(() => null))
    : undefined;
  if (input && !input.success)
    return corsJson({ error: "Invalid body" }, { ...init, status: 400 }, request);
  const db = await getDb();
  const users = db.collection<User>(COLLECTIONS.USERS);
  if (input?.success) {
    await ensureCurrentUser(userId, db);
    await users.updateOne({ clerkId: userId }, { $set: input.data });
    return corsJson(input.data, init, request);
  }
  const user = await users.findOne(
    { clerkId: userId },
    { projection: { _id: 0, eventReminders: 1 } },
  );
  return corsJson({ eventReminders: user?.eventReminders === true }, init, request);
}

export const GET = (request: Request) => preferences(request, false);
export const PATCH = (request: Request) => preferences(request, true);
