import type {
  CommunityNotificationKind,
  EventRecord,
  Notification,
  TableRecord,
} from "@board-game-organizer/schemas";
import { eventDateWall } from "@board-game-organizer/shared";

type Details = NonNullable<Notification["copy"]>["details"];

function optionDelta<T extends { id: string }>(
  previous: T[],
  current: T[],
  from: (row: T) => string,
  to: (row: T) => string,
  kind: "added" | "removed" | "updated",
): Details {
  if (kind === "added")
    return { current: current.filter(({ id }) => !previous.some((row) => row.id === id)).map(to) };
  if (kind === "removed")
    return {
      previous: previous.filter(({ id }) => !current.some((row) => row.id === id)).map(from),
    };
  const pairs = current.flatMap((row) => {
    const old =
      previous.find(({ id }) => row.id === id) ??
      (previous.length === 1 && current.length === 1 ? previous[0] : undefined);
    return old && from(old) !== to(row) ? [[from(old), to(row)] as const] : [];
  });
  return { previous: pairs.map(([old]) => old), current: pairs.map(([, value]) => value) };
}

function locationLabel(location: EventRecord["locations"][number]) {
  return location.name && location.name !== location.address
    ? `${location.name} · ${location.address}`
    : location.address;
}

export function eventNotificationDetails(
  kind: CommunityNotificationKind,
  before: EventRecord,
  after: EventRecord,
  previous: readonly TableRecord[],
  tables: readonly TableRecord[],
): Details {
  switch (kind) {
    case "event_date_added":
    case "event_date_removed":
    case "event_date_updated":
      return optionDelta(
        before.dates,
        after.dates,
        (row) => eventDateWall(before, row),
        (row) => eventDateWall(after, row),
        kind === "event_date_added"
          ? "added"
          : kind === "event_date_removed"
            ? "removed"
            : "updated",
      );
    case "event_location_added":
    case "event_location_removed":
    case "event_location_updated":
      return optionDelta(
        before.locations,
        after.locations,
        locationLabel,
        locationLabel,
        kind === "event_location_added"
          ? "added"
          : kind === "event_location_removed"
            ? "removed"
            : "updated",
      );
    case "event_table_added":
      return {
        current: tables
          .filter(({ id }) => !previous.some((table) => table.id === id))
          .map(({ order }) => `#${order + 1}`),
      };
    case "event_table_removed":
      return {
        previous: previous
          .filter(({ id }) => !tables.some((table) => table.id === id))
          .map(({ order }) => `#${order + 1}`),
      };
    case "event_planning_mode_changed":
      return {
        previous: [before.planningMode ?? "ASSISTED"],
        current: [after.planningMode ?? "ASSISTED"],
      };
    case "event_player_preference_changed":
      return {
        previous: [before.playerPreference ?? "MORE_PLAYERS"],
        current: [after.playerPreference ?? "MORE_PLAYERS"],
      };
    case "event_booking_deadline_changed":
      return {
        previous: before.bookingClosesAt ? [before.bookingClosesAt] : [],
        current: after.bookingClosesAt ? [after.bookingClosesAt] : [],
        timeZone: after.timeZone,
      };
    default:
      return undefined;
  }
}

export function tableNotificationDetails(
  kind: CommunityNotificationKind,
  previous: TableRecord,
  table: TableRecord,
  games: ReadonlyMap<number, string>,
  timeZone?: string,
): Details {
  const names = (ids: number[]) =>
    ids.flatMap((gameId) => {
      const name = games.get(gameId);
      return name ? [name] : [];
    });
  switch (kind) {
    case "table_game_added":
      return {
        current: names(
          table.games
            .filter(({ gameId }) => !previous.games.some((row) => row.gameId === gameId))
            .map(({ gameId }) => gameId),
        ),
      };
    case "table_game_removed":
      return {
        previous: names(
          previous.games
            .filter(({ gameId }) => !table.games.some((row) => row.gameId === gameId))
            .map(({ gameId }) => gameId),
        ),
      };
    case "table_game_updated": {
      const replaced =
        previous.games.length === 1 &&
        table.games.length === 1 &&
        previous.games[0].gameId !== table.games[0].gameId;
      if (replaced)
        return {
          previous: names([previous.games[0].gameId]),
          current: names([table.games[0].gameId]),
        };
      const durationChanges = table.games.flatMap((game) => {
        const old = previous.games.find(({ gameId }) => gameId === game.gameId);
        const name = games.get(game.gameId);
        if (!old || !name || old.durationMinutes === game.durationMinutes) return [];
        return [{ name, from: old.durationMinutes, to: game.durationMinutes }];
      });
      const label = (name: string, value?: number) => (value ? `${name} (${value} min)` : name);
      return {
        previous: durationChanges.map(({ name, from }) => label(name, from)),
        current: durationChanges.map(({ name, to }) => label(name, to)),
      };
    }
    case "table_player_count_changed":
      return {
        previous: [`${previous.minPlayers}–${previous.maxPlayers}`],
        current: [`${table.minPlayers}–${table.maxPlayers}`],
      };
    case "table_start_time_changed":
      return {
        previous: previous.startsAt ? [previous.startsAt] : [],
        current: table.startsAt ? [table.startsAt] : [],
        ...(timeZone ? { timeZone } : {}),
      };
    default:
      return undefined;
  }
}
