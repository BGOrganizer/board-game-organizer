import { describe, expect, it } from "vitest";
import {
  notificationIdSchema,
  notificationListQuerySchema,
  pushSubscriptionSchema,
  removePushSubscriptionSchema,
} from "../dto/notifications";
import { notificationImageSchema } from "../notificationImage";

describe("notification DTO schemas", () => {
  it("parses bounded list queries and protection bypass", () => {
    expect(notificationListQuerySchema.parse({})).toEqual({ limit: 5 });
    expect(
      notificationListQuerySchema.parse({
        limit: "50",
        cursor: "0123456789abcdef01234567",
        kinds: "2",
        "x-vercel-protection-bypass": "token",
      }),
    ).toEqual({
      limit: 50,
      cursor: "0123456789abcdef01234567",
      kinds: "2",
      "x-vercel-protection-bypass": "token",
    });
    expect(notificationListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(notificationListQuerySchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(notificationListQuerySchema.parse({ kinds: "3" })).toEqual({ limit: 5, kinds: "3" });
    expect(notificationListQuerySchema.parse({ kinds: "4" })).toEqual({ limit: 5, kinds: "4" });
    expect(notificationListQuerySchema.safeParse({ kinds: "5" }).success).toBe(false);
    expect(notificationListQuerySchema.safeParse({ unexpected: true }).success).toBe(false);
  });

  it("validates notification identifiers", () => {
    expect(notificationIdSchema.safeParse("ABCDEF0123456789abcdef01").success).toBe(true);
    expect(notificationIdSchema.safeParse("not-an-object-id").success).toBe(false);
  });

  it("validates push registration and removal bodies", () => {
    const token = "token-1234567890123456";
    expect(pushSubscriptionSchema.parse({ token, platform: "android", locale: "it" })).toEqual({
      token,
      platform: "android",
      locale: "it",
    });
    expect(removePushSubscriptionSchema.parse({ token })).toEqual({ token });
    expect(
      pushSubscriptionSchema.safeParse({ token: "short", platform: "web", locale: "en" }).success,
    ).toBe(false);
    expect(
      pushSubscriptionSchema.safeParse({ token, platform: "windows", locale: "en" }).success,
    ).toBe(false);
    expect(pushSubscriptionSchema.safeParse({ token, platform: "ios", locale: "fr" }).success).toBe(
      false,
    );
    expect(removePushSubscriptionSchema.safeParse({ token, extra: true }).success).toBe(false);
  });
});

it("allows HTTPS image paths and rejects credentialed or noncanonical image origins", () => {
  expect(
    notificationImageSchema.safeParse({ type: "game", url: "https://img.test/cover@2x.png" })
      .success,
  ).toBe(true);
  for (const url of [
    "https://user:password@img.test/cover.png",
    "https:/user@img.test/cover.png",
    "https://user\t@img.test/cover.png",
    "http://img.test/cover.png",
  ]) {
    expect(notificationImageSchema.safeParse({ type: "game", url }).success).toBe(false);
  }
});
