import { readEventChatSchema } from "@board-game-organizer/schemas";
import { communityBody, communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsOptions } from "@/app/lib/cors";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string }> };

export function PATCH(request: Request, { params }: Context) {
  return runRecordOperation(request, async (actor, { eventSocial }) => {
    recordQuery(request, emptyRecordQuery);
    const { throughId } = await communityBody(request, readEventChatSchema);
    return eventSocial.readChat(communityId((await params).eventId), actor, throughId);
  });
}
