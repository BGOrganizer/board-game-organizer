import type {
  CommunityNotificationKind,
  EventRecord,
  TableRecord,
} from "@board-game-organizer/schemas";
import { describe, expect, it } from "vitest";
import { eventNotificationDetails, tableNotificationDetails } from "../event-notification-details";

const date = { id: "date", day: "2027-01-03" };
const location = {
  id: "venue",
  name: "Club",
  address: "Via Roma 1",
  latitude: 41.9,
  longitude: 12.5,
};
const event: EventRecord = {
  id: "event",
  groupId: "group",
  adminUserId: "owner",
  name: "Game night",
  dates: [date],
  locations: [location],
  timeZone: "Europe/Rome",
  startTime: "18:00",
  status: "PLANNING",
  version: 1,
  planningGeneration: 1,
  nextPriority: 0,
  nextTableOrder: 1,
  createdAt: "2027-01-01T10:00:00.000Z",
  updatedAt: "2027-01-01T10:00:00.000Z",
};
const table: TableRecord = {
  id: "table",
  eventId: event.id,
  order: 0,
  minPlayers: 2,
  maxPlayers: 3,
  games: [{ gameId: 1, durationMinutes: 45 }],
  rankingEnabled: false,
  createdAt: event.createdAt,
  updatedAt: event.updatedAt,
};
const newDate = { ...date, id: "next-date", day: "2027-01-05" };
const newLocation = { ...location, id: "new-venue", name: "Via Milano 2", address: "Via Milano 2" };
const names = new Map([
  [1, "Game one"],
  [2, "Game two"],
]);

describe("Event notification snapshot details", () => {
  it.each([
    [
      "event_date_added",
      { dates: [date, newDate, { id: "last", day: "2027-01-06" }] },
      { current: ["2027-01-05T18:00", "2027-01-06T18:00"] },
    ],
    ["event_date_removed", { dates: [] }, { previous: ["2027-01-03T18:00"] }],
    [
      "event_date_updated",
      { dates: [newDate] },
      { previous: ["2027-01-03T18:00"], current: ["2027-01-05T18:00"] },
    ],
    ["event_location_added", { locations: [location, newLocation] }, { current: ["Via Milano 2"] }],
    ["event_location_removed", { locations: [] }, { previous: ["Club · Via Roma 1"] }],
    [
      "event_location_updated",
      { locations: [newLocation] },
      { previous: ["Club · Via Roma 1"], current: ["Via Milano 2"] },
    ],
    [
      "event_planning_mode_changed",
      { planningMode: "MANUAL" },
      { previous: ["ASSISTED"], current: ["MANUAL"] },
    ],
    [
      "event_player_preference_changed",
      { playerPreference: "BEST" },
      { previous: ["MORE_PLAYERS"], current: ["BEST"] },
    ],
    [
      "event_booking_deadline_changed",
      { bookingClosesAt: "2027-01-03T10:00:00.000Z" },
      { previous: [], current: ["2027-01-03T10:00:00.000Z"], timeZone: "Europe/Rome" },
    ],
  ] satisfies Array<[CommunityNotificationKind, Partial<EventRecord>, Record<string, unknown>]>)(
    "captures immutable values for %s",
    (kind, change, expected) => {
      expect(
        eventNotificationDetails(kind, event, { ...event, ...change }, [table], [table]),
      ).toEqual(expected);
    },
  );
  it("keeps numbers for added and removed Tables, and omits details for unrelated kinds", () => {
    const added = { ...table, id: "other", order: 3 };
    expect(
      eventNotificationDetails("event_table_added", event, event, [table], [table, added]),
    ).toEqual({ current: ["#4"] });
    expect(
      eventNotificationDetails("event_table_removed", event, event, [table, added], [table]),
    ).toEqual({ previous: ["#4"] });
    expect(eventNotificationDetails("event_confirmed", event, event, [], [])).toBeUndefined();
  });
  it("tracks changes to an option under the same ID without returning unchanged options", () => {
    expect(
      eventNotificationDetails(
        "event_date_updated",
        { ...event, dates: [date, newDate] },
        { ...event, dates: [{ ...date, startTime: "19:00" }, newDate] },
        [],
        [],
      ),
    ).toEqual({ previous: ["2027-01-03T18:00"], current: ["2027-01-03T19:00"] });
  });

  it("keeps purely added or removed options out of update details", () => {
    const third = { id: "another-date", day: "2027-01-08" };
    expect(
      eventNotificationDetails(
        "event_date_updated",
        { ...event, dates: [date, newDate] },
        { ...event, dates: [third] },
        [],
        [],
      ),
    ).toEqual({ previous: [], current: [] });
    expect(
      eventNotificationDetails(
        "event_date_updated",
        event,
        { ...event, dates: [date, third] },
        [],
        [],
      ),
    ).toEqual({ previous: [], current: [] });
  });

  it("lists removed dates, defaults and cutoffs using the previous snapshot", () => {
    const before = {
      ...event,
      dates: [date, newDate],
      bookingClosesAt: "2027-01-02T18:00:00.000Z",
      planningMode: "MANUAL" as const,
      playerPreference: "BEST" as const,
    };
    expect(eventNotificationDetails("event_date_removed", before, event, [], [])).toEqual({
      previous: ["2027-01-05T18:00"],
    });
    expect(
      eventNotificationDetails("event_booking_deadline_changed", before, event, [], []),
    ).toEqual({
      previous: ["2027-01-02T18:00:00.000Z"],
      current: [],
      timeZone: "Europe/Rome",
    });
    expect(eventNotificationDetails("event_planning_mode_changed", before, event, [], [])).toEqual({
      previous: ["MANUAL"],
      current: ["ASSISTED"],
    });
    expect(
      eventNotificationDetails("event_player_preference_changed", before, event, [], []),
    ).toEqual({ previous: ["BEST"], current: ["MORE_PLAYERS"] });
  });

  it("identifies a legacy venue with no saved display name by its address", () => {
    expect(
      eventNotificationDetails(
        "event_location_added",
        event,
        { ...event, locations: [location, { ...newLocation, name: "" }] },
        [],
        [],
      ),
    ).toEqual({ current: ["Via Milano 2"] });
  });
});

describe("Table notification snapshot details", () => {
  const second = { gameId: 2, durationMinutes: 60 };
  it("captures added, removed and replaced games and their adjusted durations", () => {
    const both = { ...table, games: [...table.games, second] };
    expect(tableNotificationDetails("table_game_added", table, both, names)).toEqual({
      current: ["Game two"],
    });
    expect(tableNotificationDetails("table_game_removed", both, table, names)).toEqual({
      previous: ["Game two"],
    });
    expect(
      tableNotificationDetails("table_game_updated", table, { ...table, games: [second] }, names),
    ).toEqual({ previous: ["Game one"], current: ["Game two"] });
    expect(
      tableNotificationDetails(
        "table_game_updated",
        both,
        {
          ...both,
          games: [{ ...table.games[0], durationMinutes: 90 }, second],
        },
        names,
      ),
    ).toEqual({ previous: ["Game one (45 min)"], current: ["Game one (90 min)"] });
    expect(tableNotificationDetails("table_game_added", table, both, new Map())).toEqual({
      current: [],
    });
  });
  it("captures range and schedule, including new or removed custom times", () => {
    expect(
      tableNotificationDetails(
        "table_player_count_changed",
        table,
        {
          ...table,
          minPlayers: 1,
          maxPlayers: 6,
        },
        names,
      ),
    ).toEqual({ previous: ["2–3"], current: ["1–6"] });
    const earlier = { ...table, startsAt: "2027-01-03T09:00:00.000Z" };
    const later = { ...table, startsAt: "2027-01-03T10:00:00.000Z" };
    expect(
      tableNotificationDetails("table_start_time_changed", earlier, later, names, "UTC"),
    ).toEqual({ previous: [earlier.startsAt], current: [later.startsAt], timeZone: "UTC" });
    expect(tableNotificationDetails("table_start_time_changed", later, table, names)).toEqual({
      previous: [later.startsAt],
      current: [],
    });
    expect(tableNotificationDetails("table_start_time_changed", table, later, names)).toEqual({
      previous: [],
      current: [later.startsAt],
    });
    expect(tableNotificationDetails("table_ranking_disabled", table, table, names)).toBeUndefined();
  });

  it("distinguishes existing duration changes from newly added and unknown games", () => {
    const third = { gameId: 3, durationMinutes: 30 };
    const previous = { ...table, games: [{ gameId: 1 }] };
    const updated = { ...table, games: [...table.games, second] };
    expect(tableNotificationDetails("table_game_updated", previous, updated, names)).toEqual({
      previous: ["Game one"],
      current: ["Game one (45 min)"],
    });
    expect(tableNotificationDetails("table_game_updated", updated, previous, names)).toEqual({
      previous: ["Game one (45 min)"],
      current: ["Game one"],
    });
    expect(
      tableNotificationDetails(
        "table_game_updated",
        { ...updated, games: [...updated.games, third] },
        { ...updated, games: [...updated.games, { ...third, durationMinutes: 40 }] },
        names,
      ),
    ).toEqual({ previous: [], current: [] });
    expect(tableNotificationDetails("table_game_updated", table, table, names)).toEqual({
      previous: [],
      current: [],
    });
  });
});
