import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationPushImageUrl, verifyNotificationPushImage } from "../notification-image-token";

const id = "1234567890abcdefabcdefab";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-10T08:00:00Z"));
  vi.stubEnv("CLERK_SECRET_KEY", "scope-secret-for-test");
  vi.stubEnv("NOTIFICATION_IMAGE_ORIGIN", "https://api.test");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("VERCEL_URL", "");
  vi.stubEnv("DEPLOY_PRIME_URL", "");
  vi.stubEnv("BGO_NETLIFY_STAGE", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("notification artwork proof", () => {
  it("binds a short-lived URL to one notification and the server secret", () => {
    const url = new URL(notificationPushImageUrl(id) ?? "");
    expect(url.origin).toBe("https://api.test");
    expect(url.pathname).toBe(`/api/notifications/image/${id}.png`);
    expect(verifyNotificationPushImage(id, url.searchParams)).toBe(true);
    expect(verifyNotificationPushImage("a".repeat(24), url.searchParams)).toBe(false);
    expect(verifyNotificationPushImage("bad-id", url.searchParams)).toBe(false);
    vi.stubEnv("CLERK_SECRET_KEY", "another-scope-secret");
    expect(verifyNotificationPushImage(id, url.searchParams)).toBe(false);
    vi.stubEnv("CLERK_SECRET_KEY", "scope-secret-for-test");
    vi.advanceTimersByTime(86_401_000);
    expect(verifyNotificationPushImage(id, url.searchParams)).toBe(false);
  });

  it("rejects malformed or out-of-window proofs before accessing the image", () => {
    const params = new URL(notificationPushImageUrl(id) ?? "").searchParams;
    expect(verifyNotificationPushImage(id, new URLSearchParams())).toBe(false);
    const expires = params.get("expires") ?? "";
    params.set("expires", String(Number(expires) + 60));
    expect(verifyNotificationPushImage(id, params)).toBe(false);
    params.set("expires", expires);
    params.set("signature", "bad");
    expect(verifyNotificationPushImage(id, params)).toBe(false);
    vi.stubEnv("CLERK_SECRET_KEY", "");
    expect(verifyNotificationPushImage(id, params)).toBe(false);
    expect(notificationPushImageUrl(id)).toBeUndefined();
  });

  it("uses the respective trusted deployment origin when there is no override", () => {
    vi.stubEnv("NOTIFICATION_IMAGE_ORIGIN", "");
    expect(notificationPushImageUrl(id)).toBeUndefined();
    vi.stubEnv("VERCEL_URL", "api-preview.vercel.app");
    expect(new URL(notificationPushImageUrl(id) ?? "").hostname).toBe("api-preview.vercel.app");
    vi.stubEnv("DEPLOY_PRIME_URL", "https://api-staging.netlify.app");
    expect(new URL(notificationPushImageUrl(id) ?? "").hostname).toBe("api-staging.netlify.app");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(new URL(notificationPushImageUrl(id) ?? "").hostname).toBe(
      "api.board-game-organizer.com",
    );
  });

  it.each(["not-a-url", "http://api.test", "https://user@api.test", "https://:pw@api.test"])(
    "never produces a push image URL for the unusable origin %s",
    (origin) => {
      vi.stubEnv("NOTIFICATION_IMAGE_ORIGIN", origin);
      expect(notificationPushImageUrl(id)).toBeUndefined();
    },
  );

  it("rejects invalid notification identifiers", () => {
    expect(notificationPushImageUrl("invalid")).toBeUndefined();
  });
});
