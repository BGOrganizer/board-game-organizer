import { after } from "next/server";
import { communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsOptions } from "@/app/lib/cors";
import { cleanExpiredEventWallPhotos } from "@/app/lib/events/event-wall-http";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string; postId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  const response = await runRecordOperation(request, async (actor, { eventSocial }) => {
    recordQuery(request, emptyRecordQuery);
    const { eventId, postId } = await params;
    return eventSocial.deletePost(communityId(eventId), actor, postId);
  });
  if (response.ok) {
    const { eventId } = await params;
    after(() => cleanExpiredEventWallPhotos(eventId));
  }
  return response;
}
