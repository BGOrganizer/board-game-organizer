import { createHmac, timingSafeEqual } from "node:crypto";
import { notificationIdSchema } from "@board-game-organizer/schemas";
import { isProductionInviteDeployment } from "../invites/app-link-association";

const lifetimeSeconds = 24 * 60 * 60;

function signature(id: string, expiresAt: number, secret: string) {
  const key = createHmac("sha256", secret).update("bgo:notification-image:v1").digest();
  return createHmac("sha256", key).update(`${id}:${expiresAt}`).digest("base64url");
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function notificationPushImageUrl(id: string) {
  const secret = process.env.CLERK_SECRET_KEY;
  const origin =
    process.env.NOTIFICATION_IMAGE_ORIGIN ||
    (isProductionInviteDeployment() ? "https://api.board-game-organizer.com" : undefined) ||
    process.env.DEPLOY_PRIME_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined);
  if (!secret || !origin || !notificationIdSchema.safeParse(id).success) return;
  const url = URL.parse(origin);
  if (!url || url.protocol !== "https:" || url.username || url.password) return;
  const expiresAt = nowSeconds() + lifetimeSeconds;
  const image = new URL(`/api/notifications/image/${id}.png`, url.origin);
  image.searchParams.set("expires", String(expiresAt));
  image.searchParams.set("signature", signature(id, expiresAt, secret));
  return image.href;
}

export function verifyNotificationPushImage(id: string, params: URLSearchParams) {
  const secret = process.env.CLERK_SECRET_KEY;
  const expiry = params.get("expires") ?? "";
  const proof = params.get("signature") ?? "";
  if (
    !secret ||
    !notificationIdSchema.safeParse(id).success ||
    !/^\d{10}$/.test(expiry) ||
    !/^[\w-]{43}$/.test(proof)
  )
    return false;
  const expiresAt = Number(expiry);
  const now = nowSeconds();
  return (
    expiresAt >= now &&
    expiresAt <= now + lifetimeSeconds &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(signature(id, expiresAt, secret)))
  );
}
