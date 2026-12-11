import type { NotificationCopyDetails, NotificationKind } from "@board-game-organizer/schemas";

type Locale = "en" | "it";
type Message = readonly [en: string, it: string];

export const detailedTitles = {
  friend_invitation_accepted: ["Friend invitation accepted", "Invito di amicizia accettato"],
  group_moderator_promoted: ["Promoted to moderator", "Promozione a moderatore"],
  group_member_demoted: ["Changed to member", "Retrocessione a membro"],
  group_member_left: ["Member left the group", "Abbandono di un membro"],
  group_membership_withdrawn: ["Group request withdrawn", "Richiesta di iscrizione ritirata"],
  group_member_removed: ["Removed from group", "Rimozione dal gruppo"],
  group_invitation_accepted: ["Group invitation accepted", "Invito al gruppo accettato"],
  group_invitation_declined: ["Group invitation declined", "Invito al gruppo rifiutato"],
  group_invitation_revoked: ["Group invitation revoked", "Invito al gruppo revocato"],
  group_deleted: ["Group deleted", "Gruppo eliminato"],
  group_changes_rejected: ["Group edits rejected", "Modifiche al gruppo rifiutate"],
  event_group_published: ["New event in your group", "Nuovo evento nel gruppo"],
  event_booking_deadline_changed: [
    "Registration deadline changed",
    "Chiusura iscrizioni modificata",
  ],
  event_participation_removed: ["Removed from event", "Partecipazione rimossa dall’evento"],
  event_booking_access_lost: [
    "Bookings cancelled after loss of access",
    "Prenotazioni annullate per perdita di accesso",
  ],
  table_booking_removed: ["Booking removed", "Prenotazione rimossa dal tavolo"],
  table_invitation_revoked: ["Table invitation revoked", "Invito al tavolo revocato"],
  table_seat_assigned: ["Seat assigned", "Posto assegnato"],
  table_seat_waitlisted: ["Moved to the waiting list", "Passaggio in lista d’attesa"],
  table_demonstrator_assigned: ["Demonstrator assigned", "Dimostratore assegnato"],
  table_demonstrator_removed: ["Demonstrator removed", "Dimostratore rimosso"],
  table_start_time_changed: ["Table time changed", "Orario del tavolo modificato"],
  event_results_available: ["Final results available", "Risultati definitivi disponibili"],
  event_reminder: ["Event reminder", "Promemoria evento"],
} as const satisfies Partial<Record<NotificationKind, Message>>;

const descriptions: Partial<Record<NotificationKind, Message>> = {
  friend_invitation_accepted: [
    "{actor} accepted your friend invitation.",
    "{actor} ha accettato il tuo invito di amicizia.",
  ],
  group_moderator_promoted: [
    "You were promoted to moderator of “{resource}”.",
    "Sei stato promosso al ruolo di moderatore del gruppo “{resource}”.",
  ],
  group_member_demoted: [
    "Your role in “{resource}” changed to member.",
    "Sei stato retrocesso al ruolo di membro del gruppo “{resource}”.",
  ],
  group_member_left: [
    "{actor} left the group “{resource}”.",
    "L’utente {actor} ha abbandonato il gruppo “{resource}”.",
  ],
  group_membership_withdrawn: [
    "{actor} withdrew their request to join “{resource}”.",
    "L’utente {actor} ha ritirato la richiesta di iscrizione al gruppo “{resource}”.",
  ],
  group_member_removed: [
    "You were removed from the group “{resource}”.",
    "Sei stato rimosso dal gruppo “{resource}”.",
  ],
  group_invitation_accepted: [
    "{actor} accepted the invitation to “{resource}”.",
    "{actor} ha accettato l’invito al gruppo “{resource}”.",
  ],
  group_invitation_declined: [
    "{actor} declined the invitation to “{resource}”.",
    "{actor} ha rifiutato l’invito al gruppo “{resource}”.",
  ],
  group_invitation_revoked: [
    "Your invitation to the group “{resource}” was revoked.",
    "Il tuo invito al gruppo “{resource}” è stato revocato.",
  ],
  group_deleted: [
    "The group “{resource}” was deleted.",
    "Il gruppo “{resource}” è stato eliminato.",
  ],
  group_changes_rejected: [
    "The changes to “{resource}” were rejected. Open the group details to see why.",
    "Le modifiche al gruppo “{resource}” sono state rifiutate. Apri i dettagli per vedere la motivazione.",
  ],
  event_group_published: [
    "“{group}” published “{resource}”. Registration is open.",
    "“{group}” ha pubblicato “{resource}”. Le iscrizioni sono aperte.",
  ],
  event_cancelled: [
    "The event “{resource}” was cancelled.",
    "L’evento “{resource}” è stato annullato.",
  ],
  event_booking_deadline_changed: [
    "Registration for “{resource}” now closes at {after}, previously {before}.",
    "La chiusura delle iscrizioni per l’evento “{resource}” è stata spostata da {before} a {after}.",
  ],
  event_participation_removed: [
    "{actor} removed you from the event “{resource}”.",
    "{actor} ha rimosso la tua partecipazione all’evento “{resource}”.",
  ],
  event_booking_access_lost: [
    "Your bookings for “{resource}” were cancelled because you no longer have access to the event.",
    "Le tue prenotazioni per l’evento “{resource}” sono state annullate perché non hai più accesso all’evento.",
  ],
  table_booking_removed: [
    "{actor} removed your booking for table {table} at “{resource}”.",
    "{actor} ha rimosso la tua prenotazione per il tavolo {table} dell’evento “{resource}”.",
  ],
  table_invitation_revoked: [
    "Your invitation to table {table} at “{resource}” was revoked.",
    "Il tuo invito al tavolo {table} dell’evento “{resource}” è stato revocato.",
  ],
  table_seat_assigned: [
    "You have a seat at table {table} for “{resource}”.",
    "Si è liberato un posto per te al tavolo {table} dell’evento “{resource}”.",
  ],
  table_seat_waitlisted: [
    "You are now on the waiting list for table {table} at “{resource}”.",
    "Ora sei in lista d’attesa per il tavolo {table} dell’evento “{resource}”.",
  ],
  table_demonstrator_assigned: [
    "You were assigned as demonstrator at table {table} for “{resource}”.",
    "Sei stato assegnato come dimostratore al tavolo {table} dell’evento “{resource}”.",
  ],
  table_demonstrator_removed: [
    "You are no longer the demonstrator at table {table} for “{resource}”.",
    "Non sei più dimostratore al tavolo {table} dell’evento “{resource}”.",
  ],
  table_start_time_changed: [
    "The time for table {table} at “{resource}” changed from {before} to {after}.",
    "L’orario del tavolo {table} dell’evento “{resource}” è cambiato da {before} a {after}.",
  ],
  event_results_available: [
    "Results are available for your tables at “{resource}”.",
    "Sono disponibili i risultati dei tuoi tavoli per l’evento “{resource}”.",
  ],
  event_reminder: [
    "“{resource}” starts on {schedule}{venue}.",
    "“{resource}” inizia il {schedule}{venue}.",
  ],
};

const editDescriptions: Partial<Record<NotificationKind, Message>> = {
  event_date_added: [
    "New date and time for “{resource}” — {after}.",
    "Nuove date e orari per l’evento “{resource}” — {after}.",
  ],
  event_date_removed: [
    "Removed date and time from “{resource}” — {before}.",
    "Date e orari rimossi dall’evento “{resource}” — {before}.",
  ],
  event_date_updated: [
    "Dates and times for “{resource}” changed from {before} to {after}.",
    "Le date e gli orari dell’evento “{resource}” sono cambiati da {before} a {after}.",
  ],
  event_location_added: [
    "Places added to “{resource}” — {after}.",
    "Luoghi aggiunti all’evento “{resource}” — {after}.",
  ],
  event_location_removed: [
    "Places removed from “{resource}” — {before}.",
    "Luoghi rimossi dall’evento “{resource}” — {before}.",
  ],
  event_location_updated: [
    "Places for “{resource}” changed from {before} to {after}.",
    "I luoghi dell’evento “{resource}” sono cambiati da {before} a {after}.",
  ],
  event_planning_mode_changed: [
    "Planning mode for “{resource}” changed from {before} to {after}.",
    "La modalità dell’evento “{resource}” è passata da {before} a {after}.",
  ],
  event_player_preference_changed: [
    "The priority for “{resource}” changed from {before} to {after}.",
    "La priorità dell’evento “{resource}” è passata da {before} a {after}.",
  ],
  event_table_added: [
    "Tables added to “{resource}” — {after}.",
    "Tavoli aggiunti all’evento “{resource}” — {after}.",
  ],
  event_table_removed: [
    "Tables removed from “{resource}” — {before}.",
    "Tavoli rimossi dall’evento “{resource}” — {before}.",
  ],
  table_game_added: [
    "Games added to table {table} at “{resource}” — {after}.",
    "Giochi aggiunti al tavolo {table} dell’evento “{resource}” — {after}.",
  ],
  table_game_removed: [
    "Games removed from table {table} at “{resource}” — {before}.",
    "Giochi rimossi dal tavolo {table} dell’evento “{resource}” — {before}.",
  ],
  table_game_updated: [
    "The games at table {table} for “{resource}” changed from {before} to {after}.",
    "I giochi al tavolo {table} dell’evento “{resource}” sono cambiati da {before} a {after}.",
  ],
  table_player_count_changed: [
    "Table {table} at “{resource}” changed from {before} to {after} players.",
    "Il tavolo {table} dell’evento “{resource}” passa da {before} a {after} giocatori.",
  ],
};

const proposalDescriptions: Partial<Record<NotificationKind, Message>> = {
  event_date_proposal_created: [
    "{actor} proposed {day} at {time} for “{resource}”.",
    "{actor} ha proposto {day} alle {time} per l’evento “{resource}”.",
  ],
  event_location_proposal_created: [
    "{actor} proposed “{label}” for “{resource}”.",
    "{actor} ha proposto “{label}” per l’evento “{resource}”.",
  ],
  table_game_proposal_created: [
    "{actor} proposed “{label}” for table {table} at “{resource}”.",
    "{actor} ha proposto “{label}” per il tavolo {table} dell’evento “{resource}”.",
  ],
};

function stamp(value: string, locale: Locale, timeZone = "UTC") {
  const parsed = new Date(value.length === 16 ? `${value}:00Z` : value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(
        parsed,
      );
}

export function detailedNotificationDescription(
  kind: NotificationKind,
  locale: Locale,
  base: Record<"actor" | "resource" | "table" | "label" | "day" | "time", string>,
  details?: NotificationCopyDetails,
) {
  const language = locale === "it" ? 1 : 0;
  const labels: Record<string, Message> = {
    ASSISTED: ["Assisted", "Assistita"],
    MANUAL: ["Manual", "Manuale"],
    MORE_PLAYERS: ["More players", "Più giocatori"],
    BEST: ["BGG Best", "Best BGG"],
  };
  const planningChange =
    kind === "event_planning_mode_changed" || kind === "event_player_preference_changed";
  const tableChange = kind === "event_table_added" || kind === "event_table_removed";
  const unset = locale === "it" ? "nessun orario impostato" : "no time set";
  const timeChange =
    kind === "event_booking_deadline_changed" || kind === "table_start_time_changed";
  const list = (items: readonly string[] = [], tableNames = false) =>
    new Intl.ListFormat(locale).format(
      items.map((item) => {
        if (tableNames && /^#\d+$/.test(item))
          return locale === "it" ? `Tavolo ${item}` : `Table ${item}`;
        if (kind.startsWith("event_date_") || timeChange)
          return stamp(item, locale, details?.timeZone);
        return planningChange && Object.hasOwn(labels, item) ? labels[item][language] : item;
      }),
    );
  const values = {
    ...base,
    before: list(details?.previous, tableChange) || (timeChange ? unset : ""),
    after: list(details?.current, tableChange) || (timeChange ? unset : ""),
    group: details?.groupName ?? "",
    tableName: details?.tableName ?? "",
    schedule: details?.schedule
      ? stamp(details.schedule.at, locale, details.schedule.timeZone)
      : "",
    venue: details?.schedule?.venue
      ? locale === "it"
        ? `, presso ${details.schedule.venue}`
        : `, at ${details.schedule.venue}`
      : "",
    seated: list(details?.seatedTables, true),
    demonstrated: list(details?.demonstratedTables, true),
  };
  const interpolate = (template: string) =>
    template.replace(/\{(\w+)\}/g, (_match, key: keyof typeof values) => values[key]);

  if (kind === "group_review_rejected" && details)
    return interpolate(
      locale === "it"
        ? "La richiesta di approvazione del gruppo “{resource}” è stata rifiutata. Apri i dettagli per vedere la motivazione."
        : "Approval of the group “{resource}” was rejected. Open the group details to see why.",
    );
  if (kind === "event_confirmed" && details) {
    const parts = [
      locale === "it"
        ? "L’evento “{resource}” è stato confermato."
        : "The event “{resource}” was confirmed.",
    ];
    if (values.seated)
      parts.push(locale === "it" ? "Hai un posto a {seated}." : "You have a seat at {seated}.");
    if (values.demonstrated)
      parts.push(
        locale === "it"
          ? "Sei dimostratore a {demonstrated}."
          : "You are demonstrating at {demonstrated}.",
      );
    if (details.lacksSeat)
      parts.push(
        locale === "it" ? "Non hai un posto confermato." : "You do not have a confirmed seat.",
      );
    if (parts.length === 1 && values.schedule) {
      parts[0] =
        locale === "it"
          ? "L’evento “{resource}” è stato confermato per il {schedule}{venue}."
          : "The event “{resource}” was confirmed for {schedule}{venue}.";
    }
    return interpolate(parts.join(" "));
  }
  if (kind === "event_results_available" && values.tableName)
    return interpolate(
      locale === "it"
        ? "Sono disponibili i risultati di {tableName} per l’evento “{resource}”."
        : "Results for {tableName} at “{resource}” are available.",
    );
  if (kind === "event_table_removed" && details?.inviteRevoked)
    return interpolate(
      locale === "it"
        ? "{before} è stato rimosso dall’evento “{resource}”. Il tuo invito non è più valido."
        : "{before} at “{resource}” was removed. Your invitation is no longer valid.",
    );

  const edited = details && (values.before || values.after) ? editDescriptions[kind] : undefined;
  const proposed = base.day || base.label ? proposalDescriptions[kind] : undefined;
  const template = edited ?? proposed ?? descriptions[kind];
  if (!template) return undefined;
  let description = interpolate(template[language]);
  if (kind === "group_deleted" && details?.futureEvents)
    description +=
      locale === "it"
        ? " Sono stati annullati anche gli eventi futuri del gruppo."
        : " The group’s upcoming events were also cancelled.";
  if (details?.voteRequired)
    description += locale === "it" ? " Aggiorna il tuo voto." : " Update your vote.";
  return description;
}
