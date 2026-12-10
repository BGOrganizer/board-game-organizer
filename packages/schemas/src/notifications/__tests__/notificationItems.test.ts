import { describe, expect, it } from "vitest";
import { changeEventVoteSchema } from "../../events/dto/eventRecords";
import {
  notificationAttentionTargetSchema,
  readNotificationAttentionSchema,
} from "../dto/notificationAttention";
import { notificationItemId, notificationItemIdSchema } from "../notificationItems";

const scope = "11111111-1111-4111-8111-111111111111",
  option = "22222222-2222-4222-8222-222222222222";
describe("precise notification item identity", () => {
  it("separates grouped pending targets from the options that subsequently enter a ballot", () => {
    const eventProposal = notificationItemId(scope, "proposal", "a".repeat(64));
    const gameProposal = notificationItemId(scope, "proposal", 12, "table");
    expect(notificationItemIdSchema.parse(eventProposal)).toBe(eventProposal);
    expect(notificationItemIdSchema.parse(gameProposal)).toBe(gameProposal);
    expect(gameProposal).not.toBe(notificationItemId(scope, "game", 12));
    expect(
      notificationItemIdSchema.safeParse(notificationItemId(scope, "proposal", option)).success,
    ).toBe(false);
    expect(
      notificationItemIdSchema.safeParse(notificationItemId(scope, "proposal", 12, "group"))
        .success,
    ).toBe(false);
    expect(
      notificationItemIdSchema.safeParse(
        notificationItemId(scope, "proposal", "a".repeat(64), "table"),
      ).success,
    ).toBe(false);
  });
  it.each(["date", "location", "table"] as const)("requires a canonical %s option", (field) => {
    expect(
      notificationItemIdSchema.safeParse(notificationItemId(scope, field, option)).success,
    ).toBe(true);
    expect(notificationItemIdSchema.safeParse(notificationItemId(scope, field)).success).toBe(
      false,
    );
  });
  it("admits aggregate and exact Group moderation attention as read-only targets", () => {
    for (const id of ["groups", scope])
      expect(notificationAttentionTargetSchema.parse({ kind: "moderation", id })).toEqual({
        kind: "moderation",
        id,
      });
    expect(
      notificationAttentionTargetSchema.safeParse({ kind: "moderation", id: "other" }).success,
    ).toBe(false);
    expect(
      readNotificationAttentionSchema.safeParse({
        target: { kind: "moderation", id: scope },
        through: "2027-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
  it("validates numeric games, section/invitation identities and the strict read boundary", () => {
    expect(notificationItemIdSchema.parse(notificationItemId(scope, "game", 1))).toBe(
      notificationItemId(scope, "game", "1"),
    );
    for (const value of [null, "", "0", "-1", "a", "9007199254740992"])
      expect(
        notificationItemIdSchema.safeParse(JSON.stringify(["table", scope, "game", value])).success,
      ).toBe(false);
    for (const field of [
      "invitation",
      "dates",
      "locations",
      "games",
      "overview",
      "tables",
    ] as const) {
      const id = notificationItemId(scope, field);
      expect(notificationAttentionTargetSchema.parse({ kind: "item", id })).toEqual({
        kind: "item",
        id,
      });
      expect(
        readNotificationAttentionSchema.safeParse({
          target: { kind: "item", id },
          through: "2027-01-01T00:00:00.000Z",
        }).success,
      ).toBe(true);
      expect(
        notificationItemIdSchema.safeParse(notificationItemId(scope, field, option)).success,
      ).toBe(false);
    }
    for (const value of [
      "not json",
      "null",
      "[]",
      JSON.stringify(["event", scope, "unknown", null]),
      JSON.stringify(["event", "bad", "dates", null]),
      "x".repeat(1001),
    ])
      expect(notificationItemIdSchema.safeParse(value).success).toBe(false);
    expect(
      readNotificationAttentionSchema.safeParse({
        target: { kind: "item", id: notificationItemId(scope, "dates") },
        through: "bad",
      }).success,
    ).toBe(false);
  });
  it("namespaces identities so coincident Group/Event/Table UUIDs can never acknowledge each other", () => {
    const group = notificationItemId(scope, "invitation"),
      table = notificationItemId(scope, "invitation", undefined, "table");
    expect(group).not.toBe(table);
    expect(notificationItemIdSchema.safeParse(table).success).toBe(true);
    expect(notificationItemId(scope, "overview")).not.toBe(
      notificationItemId(scope, "overview", undefined, "table"),
    );
    for (const [resource, field] of [
      ["group", "dates"],
      ["event", "game"],
      ["table", "date"],
      ["event", "invitation"],
    ])
      expect(
        notificationItemIdSchema.safeParse(JSON.stringify([resource, scope, field, null])).success,
      ).toBe(false);
  });
  it("validates Group member identities without granting member fields to Events or Tables", () => {
    for (const field of ["members", "overview"] as const)
      expect(
        notificationItemIdSchema.safeParse(notificationItemId(scope, field, undefined, "group"))
          .success,
      ).toBe(true);
    expect(notificationItemIdSchema.parse(notificationItemId(scope, "member", "user_member"))).toBe(
      notificationItemId(scope, "member", "user_member"),
    );
    for (const resource of ["event", "table"] as const)
      expect(
        notificationItemIdSchema.safeParse(
          notificationItemId(scope, "member", "user_member", resource),
        ).success,
      ).toBe(false);
    for (const value of [null, "", " ", "x".repeat(256)])
      expect(
        notificationItemIdSchema.safeParse(JSON.stringify(["group", scope, "member", value]))
          .success,
      ).toBe(false);
  });
  it("admits an optional source cutoff only with a valid vote, retaining every original validation", () => {
    for (const kind of ["date", "location", "game"] as const) {
      const body =
        kind === "game"
          ? { kind, tableId: scope, gameId: 1, vote: "YES" }
          : { kind, optionId: option, vote: "NO" };
      expect(changeEventVoteSchema.safeParse(body).success).toBe(true);
      expect(
        changeEventVoteSchema.safeParse({ ...body, attentionThrough: "2027-01-01T00:00:00.000Z" })
          .success,
      ).toBe(true);
      expect(changeEventVoteSchema.safeParse({ ...body, attentionThrough: "bad" }).success).toBe(
        false,
      );
      expect(
        changeEventVoteSchema.safeParse({
          ...body,
          vote: "UNKNOWN",
          attentionThrough: "2027-01-01T00:00:00.000Z",
        }).success,
      ).toBe(false);
    }
  });
  it("scopes a participant point to a Table and a valid user", () => {
    const point = notificationItemId(scope, "participant", "user_attendee");
    expect(notificationItemIdSchema.parse(point)).toBe(point);
    for (const resource of ["group", "event"] as const)
      expect(
        notificationItemIdSchema.safeParse(
          notificationItemId(scope, "participant", "user_attendee", resource),
        ).success,
      ).toBe(false);
    expect(
      notificationItemIdSchema.safeParse(notificationItemId(scope, "participant")).success,
    ).toBe(false);
  });
});
