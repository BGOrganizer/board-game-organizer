import type { Notification } from "@board-game-organizer/schemas";
import { createResourceArtwork } from "@board-game-organizer/shared/artwork";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { COLLECTIONS, getDb } from "@/app/lib/db";
import { verifyNotificationPushImage } from "@/app/lib/notifications/notification-image-token";
import { NotificationImages } from "@/app/lib/notifications/notification-images";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const missing = () => new Response(null, { status: 404, headers: noStore });

export async function GET(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params;
  const id = resource.endsWith(".png") ? resource.slice(0, -4) : "";
  if (!verifyNotificationPushImage(id, new URL(request.url).searchParams)) return missing();
  try {
    const db = await getDb();
    const note = await db
      .collection<Notification>(COLLECTIONS.NOTIFICATIONS)
      .findOne({ _id: new ObjectId(id) });
    if (!note) return missing();
    const image = await new NotificationImages(db).read(note);
    if (!image) return missing();
    if (image.type !== "artwork")
      return image.url
        ? new Response(null, {
            status: 302,
            headers: { ...noStore, Location: image.url, "Referrer-Policy": "no-referrer" },
          })
        : missing();
    const source = image.logo
      ? Buffer.from(image.logo.slice("data:image/webp;base64,".length), "base64")
      : Buffer.from(createResourceArtwork(image.variant, image.seed, "none").svg);
    const png = await sharp(source, { limitInputPixels: 1_000_000 })
      .resize(240, 240, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    return new Response(new Uint8Array(png), {
      headers: { ...noStore, "Content-Type": "image/png" },
    });
  } catch {
    return missing();
  }
}
