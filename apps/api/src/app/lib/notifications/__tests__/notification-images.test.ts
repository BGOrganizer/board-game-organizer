import type { Notification } from "@board-game-organizer/schemas";
import type { Db } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  blocked: vi.fn(),
  person: vi.fn(),
  group: vi.fn(),
  moderationGroup: vi.fn(),
  event: vi.fn(),
  findOne: vi.fn(),
}));
vi.mock("../../contacts/relationship.repository", () => ({
  RelationshipRepository: class {
    isBlocked = mocks.blocked;
  },
}));
vi.mock("../../users/users.repository", () => ({
  UsersRepository: class {
    findById = mocks.person;
  },
}));
vi.mock("../../community/record-services", () => ({
  recordServices: () => ({
    groups: { detail: mocks.group, moderationDetail: mocks.moderationGroup },
    events: { activityResource: mocks.event },
  }),
}));

import { hasNotificationImageSource, NotificationImages } from "../notification-images";

const entity = "11111111-1111-4111-8111-111111111111";
const table = "22222222-2222-4222-8222-222222222222";
const tableHref = `/events/${entity}/tables/${table}`;
const logo = "data:image/webp;base64,ZWQ=";
const db = { collection: () => ({ findOne: mocks.findOne }) } as unknown as Db;
const note = (kind: Notification["kind"], href: string, gameId?: number) => ({
  recipientUserId: "recipient",
  actorUserId: "actor",
  kind,
  href,
  gameId,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.blocked.mockResolvedValue(false);
  mocks.group.mockResolvedValue({ id: entity, logo });
  mocks.moderationGroup.mockResolvedValue({ id: entity });
  mocks.event.mockResolvedValue({});
});

describe("notification artwork sources", () => {
  it("only enqueues artwork for supported notification subjects", () => {
    expect(hasNotificationImageSource(note("follow", "/contacts"))).toBe(true);
    expect(hasNotificationImageSource(note("table_invitation", tableHref))).toBe(true);
    expect(hasNotificationImageSource(note("group_invitation", `/groups/${entity}`))).toBe(true);
    expect(hasNotificationImageSource(note("group_invitation", "/groups"))).toBe(false);
  });

  it("uses the current profile visible to the recipient, including initials fallback", async () => {
    mocks.person.mockResolvedValueOnce({ firstName: "Ada", avatarUrl: "https://img.test/ada.png" });
    const invitation = note("friend_request", "/contacts");
    const images = new NotificationImages(db);
    const [image, repeated] = await Promise.all([images.read(invitation), images.read(invitation)]);
    expect(image).toMatchObject({
      type: "person",
      url: "https://img.test/ada.png",
    });
    expect(repeated).toEqual(image);
    expect(mocks.person).toHaveBeenCalledOnce();
    mocks.person.mockResolvedValueOnce({ firstName: "Ada", avatarUrl: "javascript:alert(1)" });
    const fallback = await new NotificationImages(db).read(invitation);
    expect(fallback).toMatchObject({ type: "person" });
    expect(fallback).not.toHaveProperty("url");
    expect(await new NotificationImages(db).read(invitation)).toBeUndefined();
    mocks.blocked.mockResolvedValueOnce(true);
    expect(await new NotificationImages(db).read(invitation)).toBeUndefined();
    expect(mocks.person).toHaveBeenCalledTimes(3);
  });

  it("keeps approved and moderation artwork behind the matching detail authorization", async () => {
    const images = new NotificationImages(db);
    expect(await images.read(note("group_invitation", `/groups/${entity}`))).toEqual({
      type: "artwork",
      variant: "groups",
      seed: entity,
      logo,
    });
    expect(await images.read(note("group_review_requested", `/moderation/${entity}`))).toEqual({
      type: "artwork",
      variant: "groups",
      seed: entity,
    });
    expect(mocks.moderationGroup).toHaveBeenCalledWith("recipient", entity);
    mocks.group.mockRejectedValueOnce(new Error("Group access changed"));
    expect(
      await new NotificationImages(db).read(note("group_invitation", `/groups/${entity}`)),
    ).toBeUndefined();
    expect(await images.read(note("group_invitation", "/groups"))).toBeUndefined();
  });

  it("ignores oversized avatar sources and refuses artwork on non-resource URLs", async () => {
    mocks.person.mockResolvedValueOnce({
      name: "Ada",
      avatarUrl: `https://img.test/${"a".repeat(2050)}`,
    });
    const images = new NotificationImages(db);
    await expect(images.read(note("follow", "/contacts"))).resolves.toEqual({
      type: "person",
      name: "Ada",
    });
    await expect(images.read(note("group_deleted", "/notifications"))).resolves.toBeUndefined();
  });

  it("seeds event and table artwork with the underlying authorized entity", async () => {
    const images = new NotificationImages(db);
    expect(await images.read(note("event_confirmed", `/events/${entity}`))).toEqual({
      type: "artwork",
      variant: "events",
      seed: entity,
    });
    expect(await images.read(note("table_invitation", tableHref))).toEqual({
      type: "artwork",
      variant: "tables",
      seed: table,
    });
    expect(mocks.event).toHaveBeenCalledWith("recipient", entity, table);
  });

  it("never substitutes table art for a missing or unauthorized game cover", async () => {
    const images = new NotificationImages(db);
    mocks.findOne.mockResolvedValueOnce({ image: "https://img.test/cover.png" });
    expect(await images.read(note("table_game_proposal_created", tableHref, 100))).toEqual({
      type: "game",
      url: "https://img.test/cover.png",
    });
    expect(await images.read(note("table_game_added", tableHref))).toBeUndefined();
    mocks.findOne.mockResolvedValueOnce({ image: "https://user:pw@img.test/unused.png" });
    expect(await images.read(note("table_game_added", tableHref, 101))).toBeUndefined();
    mocks.event.mockRejectedValueOnce(new Error("Event access changed"));
    expect(await images.read(note("table_game_added", tableHref, 102))).toBeUndefined();
    expect(mocks.findOne).toHaveBeenCalledTimes(2);
  });
});
