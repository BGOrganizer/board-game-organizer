import { EVENT_WALL_EVENT_PHOTOS } from "@board-game-organizer/schemas";
import { getDb } from "../db";
import { EventSocialRepository, type StoredWallPhoto } from "./event-social.repository";
import { deleteWallPhotos, eventWallStorageConfigured } from "./event-wall-storage";

const globalBatchSize = 40;
const retryDelayMs = 60 * 60_000;

export async function clearEventWallPhoto(
  repository: EventSocialRepository,
  photo: StoredWallPhoto,
) {
  await deleteWallPhotos([photo.paths.full, photo.paths.thumbnail]);
  await repository.removePhoto(photo.eventId, photo._id);
}

/** Only expired, unattached reservations and already hidden deletions are collectible. */
export async function cleanExpiredEventWallPhotos(eventId?: string) {
  if (!eventWallStorageConfigured()) return { checked: 0, removed: 0 };
  const now = new Date();
  const repository = new EventSocialRepository(await getDb());
  const expired = await repository.expiredPhotos(
    now,
    eventId ? EVENT_WALL_EVENT_PHOTOS : globalBatchSize,
    eventId,
  );
  const retryAt = new Date(now.getTime() + retryDelayMs);
  let removed = 0;
  for (const photo of expired) {
    if (!(await repository.claimExpiredPhoto(photo, retryAt))) continue;
    try {
      await clearEventWallPhoto(repository, photo);
      removed++;
    } catch {
      // The claimed row becomes eligible again after the retry delay.
    }
  }
  return { checked: expired.length, removed };
}
