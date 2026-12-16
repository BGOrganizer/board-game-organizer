import { EVENT_WALL_EVENT_PHOTOS } from "@board-game-organizer/schemas";
import { ObjectId } from "mongodb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanExpiredEventWallPhotos } from "../event-wall-cleanup";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  expiredPhotos: vi.fn(),
  removePhoto: vi.fn(),
  claimExpiredPhoto: vi.fn(),
  deleteWallPhotos: vi.fn(),
  eventWallStorageConfigured: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../event-social.repository", () => ({
  EventSocialRepository: class {
    expiredPhotos = mocks.expiredPhotos;
    removePhoto = mocks.removePhoto;
    claimExpiredPhoto = mocks.claimExpiredPhoto;
  },
}));
vi.mock("../event-wall-storage", () => ({
  deleteWallPhotos: mocks.deleteWallPhotos,
  eventWallStorageConfigured: mocks.eventWallStorageConfigured,
}));

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe("expired wall photo cleanup", () => {
  it("does not query the database when photo storage is disabled", async () => {
    mocks.eventWallStorageConfigured.mockReturnValue(false);

    await expect(cleanExpiredEventWallPhotos()).resolves.toEqual({ checked: 0, removed: 0 });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("only deletes claimed photos and leaves failed attempts eligible for retry", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-07-14T00:00:00.000Z");
    vi.setSystemTime(now);
    const first = {
      _id: new ObjectId(),
      eventId: "event",
      paths: { full: "first-full", thumbnail: "first-thumb" },
    };
    const second = {
      _id: new ObjectId(),
      eventId: "event",
      paths: { full: "second-full", thumbnail: "second-thumb" },
    };
    const alreadyAttached = { ...second, _id: new ObjectId() };
    mocks.eventWallStorageConfigured.mockReturnValue(true);
    mocks.expiredPhotos
      .mockResolvedValueOnce([first, second, alreadyAttached])
      .mockResolvedValueOnce([]);
    mocks.claimExpiredPhoto
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    mocks.deleteWallPhotos.mockRejectedValueOnce(new Error("provider unavailable"));

    await expect(cleanExpiredEventWallPhotos()).resolves.toEqual({ checked: 3, removed: 1 });
    expect(mocks.expiredPhotos).toHaveBeenCalledWith(now, 40, undefined);
    expect(mocks.claimExpiredPhoto).toHaveBeenCalledWith(first, new Date("2026-07-14T01:00:00Z"));
    expect(mocks.claimExpiredPhoto).toHaveBeenCalledTimes(3);
    expect(mocks.deleteWallPhotos).toHaveBeenCalledTimes(2);
    expect(mocks.removePhoto).toHaveBeenCalledExactlyOnceWith("event", second._id);
    expect(mocks.deleteWallPhotos).toHaveBeenLastCalledWith(["second-full", "second-thumb"]);

    await expect(cleanExpiredEventWallPhotos("event")).resolves.toEqual({ checked: 0, removed: 0 });
    expect(mocks.expiredPhotos).toHaveBeenCalledWith(now, EVENT_WALL_EVENT_PHOTOS, "event");
  });
});
