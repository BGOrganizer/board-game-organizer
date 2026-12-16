import { recordServices } from "../community/record-services";
import { CommunityError } from "../community.error";
import { corsJson } from "../cors";
import { getDb, withTransaction } from "../db";
import { ensureCurrentUser } from "../ensureCurrentUser";
import { bgoAuth } from "../mcp/actor";
import { EventSocialRepository } from "./event-social.repository";
import { cleanExpiredEventWallPhotos, clearEventWallPhoto } from "./event-wall-cleanup";
import { prepareWallPhoto, uploadWallPhoto } from "./event-wall-storage";

export { cleanExpiredEventWallPhotos } from "./event-wall-cleanup";

export async function runEventWallOperation(
  request: Request,
  operation: (actor: string) => Promise<Response>,
) {
  const { userId } = await bgoAuth();
  const responseHeaders = { "Cache-Control": "private, no-store" };
  if (!userId)
    return corsJson({ error: "Unauthorized" }, { status: 401, headers: responseHeaders }, request);
  try {
    await ensureCurrentUser(userId, await getDb());
    return await operation(userId);
  } catch (error) {
    const domain = error instanceof CommunityError;
    return corsJson(
      { error: domain ? error.code : "Internal server error" },
      { status: domain ? error.status : 500, headers: responseHeaders },
      request,
    );
  }
}

export function transactEventWall<T>(
  operation: (social: ReturnType<typeof recordServices>["eventSocial"]) => Promise<T>,
) {
  return withTransaction((session, db) => operation(recordServices(db, session).eventSocial));
}

export async function processWallUpload(eventId: string, actor: string, base64: string) {
  await transactEventWall((social) => social.checkUpload(eventId, actor));
  const image = await prepareWallPhoto(base64);
  await cleanExpiredEventWallPhotos(eventId);
  const photo = await transactEventWall((social) =>
    social.reservePhoto(eventId, actor, {
      width: image.width,
      height: image.height,
    }),
  );
  try {
    await uploadWallPhoto(photo.paths, image);
    return await transactEventWall((social) => social.completeUpload(eventId, actor, photo));
  } catch (error) {
    try {
      await clearEventWallPhoto(new EventSocialRepository(await getDb()), photo);
    } catch {
      // Unclaimed blobs have a provider TTL, including partial uploads.
    }
    if (error instanceof CommunityError) throw error;
    throw new CommunityError(503, "EVENT_PHOTO_STORAGE_UNAVAILABLE");
  }
}
