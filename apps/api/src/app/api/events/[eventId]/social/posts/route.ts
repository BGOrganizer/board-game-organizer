import {
  createEventWallPostSchema,
  eventSocialPageQuerySchema,
} from "@board-game-organizer/schemas";
import { communityBody, communityId, runRecordOperation } from "@/app/lib/community/record-http";
import { emptyRecordQuery, recordQuery } from "@/app/lib/community/record-query";
import { CommunityError } from "@/app/lib/community.error";
import { corsJson, corsOptions } from "@/app/lib/cors";
import { runEventWallOperation, transactEventWall } from "@/app/lib/events/event-wall-http";
import { retainWallPhotos } from "@/app/lib/events/event-wall-storage";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string }> };
export function GET(request: Request, { params }: Context) {
  return runRecordOperation(request, async (actor, { eventSocial }) =>
    eventSocial.posts(
      communityId((await params).eventId),
      actor,
      recordQuery(request, eventSocialPageQuerySchema),
    ),
  );
}

export function POST(request: Request, { params }: Context) {
  return runEventWallOperation(request, async (actor) => {
    recordQuery(request, emptyRecordQuery);
    const eventId = communityId((await params).eventId);
    const input = await communityBody(request, createEventWallPostSchema);
    if (input.photoIds.length) {
      const paths = await transactEventWall((social) =>
        social.publicationPaths(eventId, actor, input.photoIds),
      );
      if (paths.length) {
        try {
          await retainWallPhotos(paths);
        } catch {
          throw new CommunityError(503, "EVENT_PHOTO_STORAGE_UNAVAILABLE");
        }
      }
    }
    const result = await transactEventWall((social) => social.publish(eventId, actor, input));
    return corsJson(
      result,
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
      request,
    );
  });
}
