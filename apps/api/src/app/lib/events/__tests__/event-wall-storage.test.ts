import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const blob = vi.hoisted(() => ({ del: vi.fn(), put: vi.fn(), get: vi.fn(), setTtl: vi.fn() }));
vi.mock("@vercel/blob", () => blob);

import {
  deleteWallPhotos,
  eventWallStorageConfigured,
  getWallPhoto,
  prepareWallPhoto,
  retainWallPhotos,
  uploadWallPhoto,
  wallPhotoPaths,
} from "../event-wall-storage";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token");
  vi.stubEnv("BLOB_STORE_ID", "");
  vi.stubEnv("VERCEL_OIDC_TOKEN", "");
});
afterEach(() => vi.unstubAllEnvs());

it("requires private storage credentials and uses OIDC only with both required fields", async () => {
  expect(eventWallStorageConfigured({})).toBe(false);
  expect(eventWallStorageConfigured({ BLOB_STORE_ID: "store" })).toBe(false);
  expect(eventWallStorageConfigured({ BLOB_STORE_ID: "store", VERCEL_OIDC_TOKEN: "oidc" })).toBe(
    true,
  );
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  await expect(getWallPhoto("private")).rejects.toMatchObject({ status: 503 });
  vi.stubEnv("BLOB_STORE_ID", "store");
  vi.stubEnv("VERCEL_OIDC_TOKEN", "oidc");
  blob.get.mockResolvedValueOnce(null);
  await expect(getWallPhoto("private")).rejects.toMatchObject({ status: 404 });
  expect(blob.get).toHaveBeenLastCalledWith("private", { access: "private" });
});

it("isolates paths per deployment database, stages private files, promotes, reads and deletes them", async () => {
  vi.stubEnv("MONGODB_DB_NAME", "");
  const another = wallPhotoPaths("event", "photo");
  vi.stubEnv("MONGODB_DB_NAME", "preview");
  const paths = wallPhotoPaths("event", "photo");
  expect(paths).not.toEqual(another);
  const bytes = Buffer.from("preview image");
  await uploadWallPhoto(paths, { full: bytes, thumbnail: bytes, width: 7, height: 7 });
  const putOptions = {
    access: "private",
    contentType: "image/webp",
    ttlDays: 2,
    token: "test-token",
  };
  expect(blob.put).toHaveBeenNthCalledWith(1, paths.full, bytes, putOptions);
  expect(blob.put).toHaveBeenNthCalledWith(2, paths.thumbnail, bytes, putOptions);
  await retainWallPhotos(Object.values(paths));
  expect(blob.setTtl).toHaveBeenNthCalledWith(1, paths.full, {
    token: "test-token",
    ttlDays: null,
  });
  expect(blob.setTtl).toHaveBeenNthCalledWith(2, paths.thumbnail, {
    token: "test-token",
    ttlDays: null,
  });
  const stream = new ReadableStream();
  blob.get.mockResolvedValueOnce({ statusCode: 304, stream });
  await expect(getWallPhoto(paths.thumbnail)).rejects.toMatchObject({ status: 404 });
  blob.get.mockResolvedValueOnce({ statusCode: 200, stream });
  await expect(getWallPhoto(paths.thumbnail)).resolves.toBe(stream);
  await deleteWallPhotos([]);
  await deleteWallPhotos(Object.values(paths));
  expect(blob.del).toHaveBeenCalledExactlyOnceWith(Object.values(paths), { token: "test-token" });
});

it("prepares bounded WebP output and rejects undecodable, oversized and unsupported input", async () => {
  const image = sharp({ create: { width: 400, height: 300, channels: 3, background: "blue" } });
  for (const format of ["png", "jpeg", "webp"] as const) {
    const bytes = await image.clone().toFormat(format).toBuffer();
    const result = await prepareWallPhoto(bytes.toString("base64"));
    expect(result).toMatchObject({ width: 400, height: 300 });
    expect((await sharp(result.thumbnail).metadata()).width).toBe(360);
  }
  const gif = await image.gif().toBuffer();
  for (const bad of [Buffer.alloc(1_000), Buffer.alloc(2_000_001), gif]) {
    await expect(prepareWallPhoto(bad.toString("base64"))).rejects.toMatchObject({ status: 400 });
  }
});

function texturedImage(side: number) {
  const pixels = Buffer.alloc(side * side * 3);
  let seed = 121;
  for (let index = 0; index < pixels.length; index++) {
    seed = Math.imul(1664525, seed) + 1013904223;
    pixels[index] = seed >>> 24;
  }
  return sharp(pixels, { raw: { width: side, height: side, channels: 3 } });
}

it("rejects animated WebP", async () => {
  const animated = await sharp(Buffer.concat([Buffer.alloc(12, 100), Buffer.alloc(12, 180)]), {
    raw: { width: 2, height: 4, channels: 3, pageHeight: 2 },
  })
    .webp({ loop: 0, delay: [50, 50] })
    .toBuffer();
  expect((await sharp(animated).metadata()).pages).toBe(2);
  await expect(prepareWallPhoto(animated.toString("base64"))).rejects.toMatchObject({
    status: 400,
  });
});

it("rejects a photo whose full rendition exceeds the storage budget", async () => {
  const input = await texturedImage(1320).webp({ quality: 54 }).toBuffer();
  expect(input.length).toBeLessThan(2_000_000);
  await expect(prepareWallPhoto(input.toString("base64"))).rejects.toMatchObject({ status: 400 });
});

it("rejects a photo whose thumbnail alone exceeds its storage budget", async () => {
  const input = await texturedImage(360).png().toBuffer();
  const full = await sharp(input).webp({ quality: 78 }).toBuffer();
  const thumbnail = await sharp(input).webp({ quality: 72 }).toBuffer();
  expect(full.length).toBeLessThan(450_000);
  expect(thumbnail.length).toBeGreaterThan(70_000);
  await expect(prepareWallPhoto(input.toString("base64"))).rejects.toMatchObject({
    code: "INVALID_EVENT_PHOTO",
    status: 400,
  });
});
