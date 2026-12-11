import {
  type CommunityNotificationKind,
  type EventRecord,
  type NotificationAttentionTarget,
  type NotificationItem,
  type NotificationItemField,
  notificationItemId,
  type TABLE_EDIT_NOTIFICATION_KINDS,
  type TableRecord,
} from "@board-game-organizer/schemas";
import { eventDateWall } from "../events/eventRecordPolicy";

export function eventItemTargets(
  event: Pick<EventRecord, "id" | "dates" | "locations">,
): NotificationAttentionTarget[] {
  return [
    ...event.dates.map((row) => notificationItemId(event.id, "date", row.id)),
    ...event.locations.map((row) => notificationItemId(event.id, "location", row.id)),
    ...(["overview", "dates", "locations", "tables"] as const).map((field) =>
      notificationItemId(event.id, field),
    ),
  ].map((id) => ({ kind: "item", id }));
}
export function tableItemTargets(
  table: Pick<TableRecord, "id" | "games">,
): NotificationAttentionTarget[] {
  return [
    ...table.games.map((row) => notificationItemId(table.id, "game", row.gameId)),
    ...(["overview", "games", "invitation"] as const).map((field) =>
      notificationItemId(table.id, field, undefined, "table"),
    ),
  ].map((id) => ({ kind: "item", id }));
}

/** Immutable formatting/identity references only; no notification copy is parsed to recover changes. */
export function eventNotificationItems(
  before: EventRecord,
  after: EventRecord,
  oldTables: readonly TableRecord[],
  tables: readonly TableRecord[],
): NotificationItem[] {
  const items = new Map<string, NotificationItem>();
  const add = (
    scope: string,
    field: Parameters<typeof notificationItemId>[1],
    option: string | number | undefined,
    tableIds: string[],
    resource?: Parameters<typeof notificationItemId>[3],
  ) => {
    const id = notificationItemId(scope, field, option, resource);
    items.set(id, {
      id,
      revision: after.version,
      sectionId: ["date", "location", "game"].includes(field)
        ? notificationItemId(
            scope,
            field === "date" ? "dates" : field === "location" ? "locations" : "games",
          )
        : id,
      eventId: after.id,
      ...(after.groupId ? { groupId: after.groupId } : {}),
      tableIds,
    });
  };
  const ids = tables.map((table) => table.id);
  for (const row of after.dates) {
    const old = before.dates.find((value) => value.id === row.id);
    if (
      !old ||
      eventDateWall(before, old) !== eventDateWall(after, row) ||
      before.timeZone !== after.timeZone
    )
      add(after.id, "date", row.id, ids);
  }
  if (before.dates.some((row) => !after.dates.some((value) => value.id === row.id)))
    add(after.id, "dates", undefined, ids);
  for (const row of after.locations) {
    const old = before.locations.find((value) => value.id === row.id);
    if (
      !old ||
      old.name !== row.name ||
      old.address !== row.address ||
      old.latitude !== row.latitude ||
      old.longitude !== row.longitude ||
      old.timeZone !== row.timeZone
    )
      add(after.id, "location", row.id, ids);
  }
  if (before.locations.some((row) => !after.locations.some((value) => value.id === row.id)))
    add(after.id, "locations", undefined, ids);
  for (const table of tables) {
    const old = oldTables.find((row) => row.id === table.id);
    for (const game of table.games) {
      const previous = old?.games.find((row) => row.gameId === game.gameId);
      if (!previous || previous.durationMinutes !== game.durationMinutes)
        add(table.id, "game", game.gameId, [table.id]);
    }
    if (old?.games.some((row) => !table.games.some((value) => value.gameId === row.gameId)))
      add(table.id, "games", undefined, [table.id]);
    if (
      !old ||
      old.minPlayers !== table.minPlayers ||
      old.maxPlayers !== table.maxPlayers ||
      old.startsAt !== table.startsAt ||
      old.demonstratorUserId !== table.demonstratorUserId ||
      old.demonstratorGuestName !== table.demonstratorGuestName ||
      old.rankingEnabled !== table.rankingEnabled
    )
      add(table.id, "overview", undefined, [table.id], "table");
  }
  if (oldTables.some((row) => !tables.some((value) => value.id === row.id)))
    add(after.id, "tables", undefined, ids);
  if (
    before.name !== after.name ||
    before.endsAt !== after.endsAt ||
    before.bookingClosesAt !== after.bookingClosesAt
  )
    add(after.id, "overview", undefined, ids);
  return [...items.values()];
}

/** Event-wide changes are independent of changes to any individual Table. */
export function eventEditNotifications(
  before: EventRecord,
  after: EventRecord,
  oldTables: readonly TableRecord[],
  tables: readonly TableRecord[],
): { kind: CommunityNotificationKind; items: NotificationItem[] }[] {
  const notices = new Map<CommunityNotificationKind, NotificationItem[]>();
  const add = (kind: CommunityNotificationKind, item: NotificationItem) => {
    const items = notices.get(kind);
    if (items) items.push(item);
    else notices.set(kind, [item]);
  };
  const eventItem = (field: "overview" | "table", option?: string): NotificationItem => ({
    id: notificationItemId(after.id, field, option),
    sectionId: notificationItemId(after.id, field === "table" ? "tables" : "overview"),
    eventId: after.id,
    revision: after.version,
    ...(after.groupId ? { groupId: after.groupId } : {}),
    tableIds: option ? [option] : tables.map((table) => table.id),
  });
  const previousTables = new Set(oldTables.map((table) => table.id));
  const dateReplaced =
    before.dates.length === 1 &&
    after.dates.length === 1 &&
    before.dates[0].id !== after.dates[0].id;
  const locationReplaced =
    before.locations.length === 1 &&
    after.locations.length === 1 &&
    before.locations[0].id !== after.locations[0].id;
  for (const item of eventNotificationItems(before, after, oldTables, tables)) {
    const [resource, , field, option] = JSON.parse(item.id) as [
      "event" | "table",
      string,
      NotificationItemField,
      string | null,
    ];
    if (resource === "table") continue;
    switch (field) {
      case "date":
        add(
          dateReplaced || before.dates.some((row) => row.id === option)
            ? "event_date_updated"
            : "event_date_added",
          item,
        );
        break;
      case "dates":
        if (!dateReplaced) add("event_date_removed", item);
        break;
      case "location":
        add(
          locationReplaced || before.locations.some((row) => row.id === option)
            ? "event_location_updated"
            : "event_location_added",
          item,
        );
        break;
      case "locations":
        if (!locationReplaced) add("event_location_removed", item);
        break;
      case "tables":
        add("event_table_removed", item);
        break;
    }
  }
  for (const table of tables)
    if (!previousTables.has(table.id)) add("event_table_added", eventItem("table", table.id));
  if ((before.planningMode ?? "ASSISTED") !== (after.planningMode ?? "ASSISTED"))
    add("event_planning_mode_changed", eventItem("overview"));
  if ((before.playerPreference ?? "MORE_PLAYERS") !== (after.playerPreference ?? "MORE_PLAYERS"))
    add("event_player_preference_changed", eventItem("overview"));
  if (before.bookingClosesAt !== after.bookingClosesAt)
    add("event_booking_deadline_changed", eventItem("overview"));
  if (Boolean(before.allowParticipantDates) !== Boolean(after.allowParticipantDates))
    add(
      after.allowParticipantDates
        ? "event_date_proposals_enabled"
        : "event_date_proposals_disabled",
      eventItem("overview"),
    );
  if (Boolean(before.allowParticipantLocations) !== Boolean(after.allowParticipantLocations))
    add(
      after.allowParticipantLocations
        ? "event_location_proposals_enabled"
        : "event_location_proposals_disabled",
      eventItem("overview"),
    );
  return [...notices].map(([kind, items]) => ({ kind, items }));
}

type TableEditKind = (typeof TABLE_EDIT_NOTIFICATION_KINDS)[number];

export function tableEditNotifications(
  event: EventRecord,
  previous: readonly TableRecord[],
  current: readonly TableRecord[],
) {
  const before = new Map(previous.map((table) => [table.id, table]));
  return current.flatMap((table) => {
    const old = before.get(table.id);
    if (!old) return [];

    const changes: { kind: TableEditKind; table: TableRecord; items: NotificationItem[] }[] = [];
    const add = (kind: TableEditKind, field: "overview" | "game" | "games", gameIds?: number[]) => {
      const items = (gameIds ?? [undefined]).map((gameId) => ({
        id: notificationItemId(table.id, field, gameId, "table"),
        ...(field === "game" ? { sectionId: notificationItemId(table.id, "games") } : {}),
        eventId: event.id,
        revision: event.version,
        ...(event.groupId ? { groupId: event.groupId } : {}),
        tableIds: [table.id],
      }));
      changes.push({ kind, table, items });
    };

    const added = table.games.filter(
      (game) => !old.games.some((row) => row.gameId === game.gameId),
    );
    const removed = old.games.some(
      (game) => !table.games.some((row) => row.gameId === game.gameId),
    );
    const replaced = old.games.length === 1 && table.games.length === 1 && added.length === 1;
    if (!replaced && added.length)
      add(
        "table_game_added",
        "game",
        added.map((game) => game.gameId),
      );
    if (!replaced && removed) add("table_game_removed", "games");
    if (
      replaced ||
      table.games.some((game) =>
        old.games.some(
          (row) => row.gameId === game.gameId && row.durationMinutes !== game.durationMinutes,
        ),
      )
    )
      add("table_game_updated", "games");
    if (Boolean(old.allowParticipantGames) !== Boolean(table.allowParticipantGames))
      add(
        table.allowParticipantGames
          ? "table_game_proposals_enabled"
          : "table_game_proposals_disabled",
        "overview",
      );
    if (old.rankingEnabled !== table.rankingEnabled)
      add(table.rankingEnabled ? "table_ranking_enabled" : "table_ranking_disabled", "overview");
    if (old.minPlayers !== table.minPlayers || old.maxPlayers !== table.maxPlayers)
      add("table_player_count_changed", "overview");
    if (old.startsAt !== table.startsAt) add("table_start_time_changed", "overview");
    return changes;
  });
}

export function removedNotificationItems(
  before: EventRecord,
  after: EventRecord,
  oldTables: readonly TableRecord[],
  tables: readonly TableRecord[],
) {
  const sections = eventNotificationItems(before, after, oldTables, tables);
  const changes: { from: string; to: NotificationItem }[] = [];
  for (const field of ["date", "location"] as const) {
    const section = sections.find(
      (item) => item.id === notificationItemId(after.id, field === "date" ? "dates" : "locations"),
    );
    const old = field === "date" ? before.dates : before.locations;
    const current = field === "date" ? after.dates : after.locations;
    if (section)
      for (const item of old)
        if (!current.some((row) => row.id === item.id))
          changes.push({ from: notificationItemId(before.id, field, item.id), to: section });
  }
  for (const old of oldTables) {
    const current = tables.find((row) => row.id === old.id);
    if (!current) {
      const removed = sections.find((item) => item.id === notificationItemId(after.id, "tables"));
      if (removed)
        for (const from of [
          ...old.games.map((game) => notificationItemId(old.id, "game", game.gameId)),
          notificationItemId(old.id, "games"),
          notificationItemId(old.id, "overview", undefined, "table"),
          notificationItemId(after.id, "table", old.id),
        ])
          changes.push({ from, to: removed });
      continue;
    }
    const section = sections.find((item) => item.id === notificationItemId(old.id, "games"));
    if (current && section)
      for (const game of old.games)
        if (!current.games.some((row) => row.gameId === game.gameId))
          changes.push({ from: notificationItemId(old.id, "game", game.gameId), to: section });
  }
  return changes;
}
