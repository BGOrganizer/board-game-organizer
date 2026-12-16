import { uploadEventWallPhotoSchema } from "@board-game-organizer/schemas";
import { communityBody, communityId } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsJson, corsOptions } from "@/app/lib/cors";
import { processWallUpload, runEventWallOperation } from "@/app/lib/events/event-wall-http";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string }> };
export function POST(request: Request, { params }: Context) {
  return runEventWallOperation(request, async (actor) => {
    recordQuery(request, emptyRecordQuery);
    const eventId = communityId((await params).eventId);
    const { base64 } = await communityBody(request, uploadEventWallPhotoSchema);
    const result = await processWallUpload(eventId, actor, base64);
    return corsJson(
      result,
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
      request,
    );
  });
}
