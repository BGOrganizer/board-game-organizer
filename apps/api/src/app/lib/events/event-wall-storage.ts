import { createHash } from "node:crypto";
import { EVENT_WALL_PHOTO_BYTES } from "@board-game-organizer/schemas";
import { del, get, put, setTtl } from "@vercel/blob";
import sharp from "sharp";
import { CommunityError } from "../community.error";

const maxAlbumImageBytes = 450_000;
const maxThumbnailBytes = 70_000;

export function eventWallStorageConfigured(env: NodeJS.Dict<string> = process.env) {
  return Boolean(
    env.BLOB_READ_WRITE_TOKEN?.trim() ||
      (env.BLOB_STORE_ID?.trim() && env.VERCEL_OIDC_TOKEN?.trim()),
  );
}

function storageCredentials() {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token) return { token };
  if (eventWallStorageConfigured()) return {};
  throw new CommunityError(503, "EVENT_PHOTO_STORAGE_UNAVAILABLE");
}

export function wallPhotoPaths(eventId: string, photoId: string) {
  const namespace = createHash("sha256")
    .update(process.env.MONGODB_DB_NAME ?? "")
    .digest("hex")
    .slice(0, 20);
  const prefix = `bgo/event-wall/${namespace}/${eventId}/${photoId}`;
  return { full: `${prefix}/full.webp`, thumbnail: `${prefix}/thumbnail.webp` };
}

export async function prepareWallPhoto(base64: string) {
  const raw = Buffer.from(base64, "base64");
  if (!raw.length || raw.length > EVENT_WALL_PHOTO_BYTES || raw.toString("base64") !== base64) {
    throw new CommunityError(400, "INVALID_EVENT_PHOTO");
  }
  try {
    const source = sharp(raw, { limitInputPixels: 32_000_000, failOn: "warning" });
    const metadata = await source.metadata();
    if (
      (metadata.format !== "jpeg" && metadata.format !== "png" && metadata.format !== "webp") ||
      (metadata.pages ?? 1) !== 1
    )
      throw new Error("Unsupported photo");
    // Encoding removes the original EXIF, including coordinates.
    const oriented = source.rotate();
    const full = await oriented
      .clone()
      .resize(1560, 1560, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 78 })
      .toBuffer({ resolveWithObject: true });
    const thumbnail = await oriented
      .resize(360, 360, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 72 })
      .toBuffer();
    if (full.data.length > maxAlbumImageBytes || thumbnail.length > maxThumbnailBytes)
      throw new Error("Photo output is too large");
    return { full: full.data, thumbnail, width: full.info.width, height: full.info.height };
  } catch {
    throw new CommunityError(400, "INVALID_EVENT_PHOTO");
  }
}

export async function uploadWallPhoto(
  paths: ReturnType<typeof wallPhotoPaths>,
  image: Awaited<ReturnType<typeof prepareWallPhoto>>,
) {
  const auth = storageCredentials();
  const options = { ...auth, access: "private" as const, contentType: "image/webp", ttlDays: 2 };
  await put(paths.full, image.full, options);
  await put(paths.thumbnail, image.thumbnail, options);
}

export async function retainWallPhotos(paths: string[]) {
  const auth = storageCredentials();
  for (const pathname of paths) await setTtl(pathname, { ...auth, ttlDays: null });
}

export async function deleteWallPhotos(paths: string[]) {
  if (!paths.length) return;
  await del(paths, storageCredentials());
}

export async function getWallPhoto(pathname: string) {
  const blob = await get(pathname, { ...storageCredentials(), access: "private" });
  if (!blob?.stream || blob.statusCode !== 200)
    throw new CommunityError(404, "EVENT_PHOTO_NOT_FOUND");
  return blob.stream;
}
