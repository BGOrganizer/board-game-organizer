import { deletePlannedRecordSchema, editPlannedEventSchema } from "@board-game-organizer/schemas";
import { after } from "next/server";
import { communityBody, communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsOptions } from "@/app/lib/cors";
import { cleanExpiredEventWallPhotos } from "@/app/lib/events/event-wall-http";
export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string }> };
export function GET(request: Request, context: Context) {
  return runRecordOperation(request, async (userId, { events }) => {
    recordQuery(request, emptyRecordQuery);
    return events.detail(userId, communityId((await context.params).eventId));
  });
}
export async function DELETE(request: Request, context: Context) {
  const response = await runRecordOperation(request, async (userId, { events }) => {
    recordQuery(request, emptyRecordQuery);
    return events.remove(
      userId,
      communityId((await context.params).eventId),
      await communityBody(request, deletePlannedRecordSchema),
    );
  });
  if (response.ok) {
    const { eventId } = await context.params;
    after(() => cleanExpiredEventWallPhotos(eventId));
  }
  return response;
}
export function PATCH(request: Request, context: Context) {
  return runRecordOperation(request, async (userId, { events }) => {
    recordQuery(request, emptyRecordQuery);
    return events.update(
      userId,
      communityId((await context.params).eventId),
      await communityBody(request, editPlannedEventSchema),
    );
  });
}
