import { communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsOptions } from "@/app/lib/cors";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string }> };

export function GET(request: Request, { params }: Context) {
  return runRecordOperation(request, async (actor, { eventSocial }) => {
    recordQuery(request, emptyRecordQuery);
    return eventSocial.access(communityId((await params).eventId), actor);
  });
}
