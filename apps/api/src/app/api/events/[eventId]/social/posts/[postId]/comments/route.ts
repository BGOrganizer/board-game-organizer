import {
  createEventWallCommentSchema,
  eventSocialPageQuerySchema,
} from "@board-game-organizer/schemas";
import { communityBody, communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { corsOptions } from "@/app/lib/cors";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string; postId: string }> };

export function GET(request: Request, { params }: Context) {
  return runRecordOperation(request, async (actor, { eventSocial }) => {
    const { eventId, postId } = await params;
    return eventSocial.comments(
      communityId(eventId),
      actor,
      postId,
      recordQuery(request, eventSocialPageQuerySchema),
    );
  });
}

export function POST(request: Request, { params }: Context) {
  return runRecordOperation(
    request,
    async (actor, { eventSocial }) => {
      recordQuery(request, emptyRecordQuery);
      const { eventId, postId } = await params;
      const { text } = await communityBody(request, createEventWallCommentSchema);
      return eventSocial.comment(communityId(eventId), actor, postId, text);
    },
    201,
  );
}
