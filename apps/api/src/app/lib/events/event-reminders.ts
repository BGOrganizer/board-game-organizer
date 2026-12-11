import { isGuestParticipantId, type TableRecord, type User } from "@board-game-organizer/schemas";
import type { ObjectId } from "mongodb";
import { recordServices } from "../community/record-services";
import { CommunityError } from "../community.error";
import { COLLECTIONS, getDb, withTransaction } from "../db";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { dispatchNotifications } from "../notifications/push";
import { deadlineServiceConfigured, inngest } from "./event-deadlines";
import { EventRecordsRepository } from "./event-records.repository";

const dayMs = 24 * 60 * 60 * 1000;
const catchupMs = 45 * 60 * 1000;

export function firstConfirmedTables(tables: readonly TableRecord[]) {
  const firstStarts = new Map<string, string>();
  for (const table of tables) {
    if (!table.confirmed) continue;
    for (const id of [
      ...table.confirmed.playerIds,
      ...(table.demonstratorUserId ? [table.demonstratorUserId] : []),
    ]) {
      if (isGuestParticipantId(id)) continue;
      const current = firstStarts.get(id);
      if (!current || table.confirmed.startsAt < current)
        firstStarts.set(id, table.confirmed.startsAt);
    }
  }
  return firstStarts;
}

async function remindEvent(eventId: string, from: string, through: string) {
  const ids = await withTransaction(async (session, db) => {
    const records = new EventRecordsRepository(db, session);
    const event = await records.lock(eventId);
    if (event?.status !== "CONFIRMED" || !event.confirmed) return [];
    const { confirmed } = event;
    const starts = firstConfirmedTables(await records.allTables(eventId));
    const delivered = new Set(event.eventRemindersSent);
    const eligible = [...starts.keys()].filter((id) => {
      const at = starts.get(id);
      return at && at >= from && at <= through && !delivered.has(id);
    });
    if (!eligible.length) return [];
    const optingIn = await db
      .collection<User>(COLLECTIONS.USERS)
      .find(
        { clerkId: { $in: eligible }, eventReminders: true },
        { session, projection: { clerkId: 1 } },
      )
      .toArray();
    const { events } = recordServices(db, session);
    const notifications = new NotificationsRepository(db, session);
    const inserted: ObjectId[] = [];
    const venue = event.locations.find(({ id }) => id === confirmed.locationId);
    for (const { clerkId } of optingIn) {
      try {
        await events.activityResource(clerkId, eventId);
      } catch (error) {
        if (error instanceof CommunityError && (error.status === 403 || error.status === 404))
          continue;
        throw error;
      }
      const at = starts.get(clerkId);
      if (!at) continue;
      const notification = await notifications.notify({
        kind: "event_reminder",
        actorUserId: event.adminUserId,
        recipientUserId: clerkId,
        resourceName: event.name,
        resourceHref: `/events/${eventId}`,
        details: {
          schedule: { at, timeZone: event.timeZone, venue: venue?.name || venue?.address },
        },
      });
      if (notification) {
        inserted.push(notification);
        delivered.add(clerkId);
      }
    }
    if (delivered.size > (event.eventRemindersSent?.length ?? 0))
      await records.save({ ...event, eventRemindersSent: [...delivered] });
    return inserted;
  });
  if (ids.length) await dispatchNotifications(ids);
  return ids.length;
}

export const sendEventReminders = inngest.createFunction(
  { id: "send-confirmed-event-reminders", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ event, step }) => {
    if (!deadlineServiceConfigured()) return { disabled: true };
    const due = Number(event.ts) + dayMs;
    const through = new Date(due).toISOString();
    const from = new Date(due - catchupMs).toISOString();
    const eventIds = await step.run("find-reminder-events", async () =>
      (await getDb()).collection<TableRecord>(COLLECTIONS.EVENT_TABLES).distinct("eventId", {
        removedAt: { $exists: false },
        "confirmed.startsAt": { $gte: from, $lte: through },
      }),
    );
    for (const id of eventIds)
      await step.run(`event-reminder-${id}`, () => remindEvent(id, from, through));
    return { checked: eventIds.length };
  },
);
