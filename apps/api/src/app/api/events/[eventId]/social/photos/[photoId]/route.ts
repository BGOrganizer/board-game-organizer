import { eventWallPhotoQuerySchema } from "@board-game-organizer/schemas";
import { communityId } from "@/app/lib/community/record-http";
import { recordQuery } from "@/app/lib/community/record-query";
import { corsOptions, getCorsHeaders } from "@/app/lib/cors";
import { runEventWallOperation, transactEventWall } from "@/app/lib/events/event-wall-http";
import { getWallPhoto } from "@/app/lib/events/event-wall-storage";

export const OPTIONS = corsOptions;
type Context = { params: Promise<{ eventId: string; photoId: string }> };
export function GET(request: Request, { params }: Context) {
  return runEventWallOperation(request, async (actor) => {
    const { eventId, photoId } = await params;
    const { size } = recordQuery(request, eventWallPhotoQuerySchema);
    const path = await transactEventWall((social) =>
      social.photoPath(communityId(eventId), actor, photoId, size),
    );
    return new Response(await getWallPhoto(path), {
      headers: {
        ...getCorsHeaders(request),
        "Content-Type": "image/webp",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
