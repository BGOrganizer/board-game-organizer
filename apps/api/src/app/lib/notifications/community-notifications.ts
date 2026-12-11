import type {
  CommunityNotificationKind,
  Notification,
  NotificationKind,
} from "@board-game-organizer/schemas";
import { detailedNotificationDescription, detailedTitles } from "./notification-details-copy";

const titles: Record<CommunityNotificationKind, readonly [string, string]> = {
  ...detailedTitles,
  group_membership_accepted: ["Group membership accepted", "Iscrizione al gruppo accettata"],
  group_membership_rejected: ["Group membership rejected", "Iscrizione al gruppo rifiutata"],
  group_membership_changed: ["Group membership updated", "Iscrizione al gruppo aggiornata"],
  group_review_approved: ["Group review approved", "Verifica del gruppo accettata"],
  group_review_rejected: ["Group review rejected", "Verifica del gruppo rifiutata"],
  event_date_added: ["Event date added", "Data dell'evento aggiunta"],
  event_date_removed: ["Event date removed", "Data dell'evento rimossa"],
  event_date_updated: ["Event date updated", "Data dell'evento modificata"],
  event_location_added: ["Event place added", "Luogo dell'evento aggiunto"],
  event_location_removed: ["Event place removed", "Luogo dell'evento rimosso"],
  event_location_updated: ["Event place updated", "Luogo dell'evento modificato"],
  event_planning_mode_changed: [
    "Event planning mode changed",
    "Modalità di pianificazione dell'evento modificata",
  ],
  event_player_preference_changed: [
    "Event player preference changed",
    "Preferenza giocatori dell'evento modificata",
  ],
  event_date_proposals_enabled: [
    "Event date proposals enabled",
    "Proposte di date per l'evento abilitate",
  ],
  event_date_proposals_disabled: [
    "Event date proposals disabled",
    "Proposte di date per l'evento disabilitate",
  ],
  event_location_proposals_enabled: [
    "Event place proposals enabled",
    "Proposte di luoghi per l'evento abilitate",
  ],
  event_location_proposals_disabled: [
    "Event place proposals disabled",
    "Proposte di luoghi per l'evento disabilitate",
  ],
  event_table_added: ["Event table added", "Tavolo dell'evento aggiunto"],
  event_table_removed: ["Event table removed", "Tavolo dell'evento rimosso"],
  group_membership_requested: ["Group membership requested", "Richiesta di iscrizione al gruppo"],
  group_membership_updated: ["Group membership updated", "Iscrizione al gruppo aggiornata"],
  group_review_requested: ["Group review requested", "Gruppo da verificare"],
  group_reviewed: ["Group review completed", "Verifica del gruppo completata"],
  group_banned: ["Group exclusion", "Esclusione dal gruppo"],
  group_ban_revoked: ["Group exclusion revoked", "Esclusione dal gruppo revocata"],
  table_invitation: ["Table invitation", "Invito a un tavolo"],
  table_invitation_accepted: ["Table invitation accepted", "Invito al tavolo accettato"],
  table_invitation_declined: ["Table invitation declined", "Invito al tavolo rifiutato"],
  table_game_added: ["Table game added", "Gioco aggiunto al tavolo"],
  table_game_removed: ["Table game removed", "Gioco rimosso dal tavolo"],
  table_game_updated: ["Table game changed", "Gioco del tavolo modificato"],
  table_game_proposals_enabled: ["Table game proposals enabled", "Proposte di giochi abilitate"],
  table_game_proposals_disabled: [
    "Table game proposals disabled",
    "Proposte di giochi disabilitate",
  ],
  table_ranking_enabled: ["Table ranking enabled", "Ranking del tavolo abilitato"],
  table_ranking_disabled: ["Table ranking disabled", "Ranking del tavolo disabilitato"],
  table_player_count_changed: ["Table player count changed", "Numero di giocatori modificato"],
  event_agreement_ready: ["Agreement reached", "Accordo Raggiunto"],
  event_agreement_blocked: ["Event needs review", "Evento da verificare"],
  event_confirmed: ["Event confirmed", "Evento confermato"],
  event_replanning: ["Event in planning", "Evento in pianificazione"],
  event_terminated: ["Event finished", "Evento terminato"],
  organization_invitation: ["Organization invitation", "Invito all'organizzazione"],
  organization_join_requested: [
    "Organization membership requested",
    "Richiesta di adesione all'organizzazione",
  ],
  organization_membership_changed: [
    "Organization membership updated",
    "Adesione all'organizzazione aggiornata",
  ],
  organization_review_requested: ["Organization review requested", "Organizzazione da verificare"],
  organization_reviewed: [
    "Organization review completed",
    "Verifica dell'organizzazione completata",
  ],
  event_published: ["Event published", "Evento pubblicato"],
  event_updated: ["Event updated", "Evento aggiornato"],
  event_proposal_created: ["New participant proposal", "Nuova proposta di un partecipante"],
  event_proposal_accepted: ["Participant proposal accepted", "Proposta del partecipante accettata"],
  event_proposal_rejected: ["Participant proposal rejected", "Proposta del partecipante rifiutata"],
  event_date_proposal_created: ["New date and time proposed", "Nuova data e ora proposta"],
  event_date_proposal_accepted: [
    "Date and time proposal accepted",
    "Proposta di data e ora accettata",
  ],
  event_date_proposal_rejected: [
    "Date and time proposal rejected",
    "Proposta di data e ora rifiutata",
  ],
  event_location_proposal_created: ["New place proposed", "Nuovo luogo proposto"],
  event_location_proposal_accepted: ["Place proposal accepted", "Proposta di luogo accettata"],
  event_location_proposal_rejected: ["Place proposal rejected", "Proposta di luogo rifiutata"],
  table_game_proposal_created: ["New game proposed", "Nuovo gioco proposto"],
  table_game_proposal_accepted: ["Game proposal accepted", "Proposta di gioco accettata"],
  table_game_proposal_rejected: ["Game proposal rejected", "Proposta di gioco rifiutata"],
  event_cancelled: ["Event cancelled", "Evento annullato"],
  event_booking_requested: ["Table booking requested", "Richiesta di prenotazione del tavolo"],
  event_booking_confirmed: ["Table booked", "Prenotazione effettuata per un tavolo"],
  event_booking_removed: ["Table booking cancelled", "Prenotazione annullata per un tavolo"],
  event_table_cancelled: [
    "Table cancelled: minimum players not reached",
    "Tavolo annullato: partecipanti insufficienti",
  ],
  event_table_created: ["Table confirmed", "Tavolo confermato"],
  event_demonstrator: [
    "Demonstrator assignment updated",
    "Assegnazione del dimostratore aggiornata",
  ],
};

const descriptions: Partial<Record<CommunityNotificationKind, readonly [string, string]>> = {
  group_membership_requested: [
    "{actor} requested to join the group “{resource}”.",
    "{actor} ha richiesto l'iscrizione al gruppo “{resource}”.",
  ],
  group_membership_accepted: [
    "{actor} accepted the request to join “{resource}”.",
    "{actor} ha accettato l'iscrizione al gruppo “{resource}”.",
  ],
  group_membership_rejected: [
    "{actor} rejected the request to join “{resource}”.",
    "{actor} ha rifiutato l'iscrizione al gruppo “{resource}”.",
  ],
  group_review_requested: [
    "{actor} requested a review of the group “{resource}”.",
    "{actor} ha richiesto la verifica del gruppo “{resource}”.",
  ],
  group_review_approved: [
    "The review of the group “{resource}” was approved.",
    "La verifica del gruppo “{resource}” è stata accettata.",
  ],
  group_review_rejected: [
    "The review of the group “{resource}” was rejected.",
    "La verifica del gruppo “{resource}” è stata rifiutata.",
  ],
  event_agreement_ready: [
    "An agreement was reached for the event “{resource}”.",
    "È stato raggiunto l'accordo per l'evento “{resource}”.",
  ],
  event_agreement_blocked: [
    "Review the planning for the event “{resource}”.",
    "Controlla la pianificazione dell'evento “{resource}”.",
  ],
  event_confirmed: [
    "The event “{resource}” was confirmed.",
    "L'evento “{resource}” è stato confermato.",
  ],
  event_replanning: [
    "The event “{resource}” was moved back to planning.",
    "L'evento “{resource}” è stato riportato in fase di pianificazione.",
  ],
  event_terminated: ["The event “{resource}” has ended.", "L'evento “{resource}” è terminato."],
  event_date_added: [
    "A date was added for the event “{resource}”.",
    "È stata aggiunta una data per l'evento “{resource}”.",
  ],
  event_date_removed: [
    "A date was removed from the event “{resource}”.",
    "È stata rimossa una data per l'evento “{resource}”.",
  ],
  event_date_updated: [
    "A date was changed for the event “{resource}”.",
    "È stata modificata una data per l'evento “{resource}”.",
  ],
  event_location_added: [
    "A place was added for the event “{resource}”.",
    "È stato aggiunto un luogo per l'evento “{resource}”.",
  ],
  event_location_removed: [
    "A place was removed from the event “{resource}”.",
    "È stato rimosso un luogo per l'evento “{resource}”.",
  ],
  event_location_updated: [
    "A place was changed for the event “{resource}”.",
    "È stato modificato un luogo per l'evento “{resource}”.",
  ],
  event_planning_mode_changed: [
    "The planning mode of “{resource}” was changed.",
    "È stata modificata la modalità dell'evento “{resource}”.",
  ],
  event_player_preference_changed: [
    "The player preference of “{resource}” was changed.",
    "È stata modificata la priorità dell'evento “{resource}”.",
  ],
  event_date_proposals_enabled: [
    "Participants can now propose dates and times for the event “{resource}”.",
    "È stata abilitata la possibilità di proporre date e orari per l'evento “{resource}”.",
  ],
  event_date_proposals_disabled: [
    "Date and time proposals were disabled for the event “{resource}”.",
    "È stata disabilitata la possibilità di proporre date e orari per l'evento “{resource}”.",
  ],
  event_location_proposals_enabled: [
    "Participants can now propose places for the event “{resource}”.",
    "È stata abilitata la possibilità di proporre luoghi per l'evento “{resource}”.",
  ],
  event_location_proposals_disabled: [
    "Place proposals were disabled for the event “{resource}”.",
    "È stata disabilitata la possibilità di proporre luoghi per l'evento “{resource}”.",
  ],
  event_table_added: [
    "A table was added to the event “{resource}”.",
    "È stato aggiunto un tavolo per l'evento “{resource}”.",
  ],
  event_table_removed: [
    "A table was removed from the event “{resource}”.",
    "È stato rimosso un tavolo per l'evento “{resource}”.",
  ],
  event_date_proposal_created: [
    "A new date and time was proposed for the event “{resource}”.",
    "È stata proposta una nuova data e ora per l'evento “{resource}”.",
  ],
  event_date_proposal_accepted: [
    "The proposal for {day} at {time} was accepted for the event “{resource}”.",
    "È stata accettata la proposta di data {day} e ora {time} per l'evento “{resource}”.",
  ],
  event_date_proposal_rejected: [
    "The proposal for {day} at {time} was rejected for the event “{resource}”.",
    "È stata rifiutata la proposta di data {day} e ora {time} per l'evento “{resource}”.",
  ],
  event_location_proposal_created: [
    "A new place was proposed for the event “{resource}”.",
    "È stato proposto un nuovo luogo per l'evento “{resource}”.",
  ],
  event_location_proposal_accepted: [
    "The proposal for “{label}” was accepted for the event “{resource}”.",
    "È stata accettata la proposta del luogo “{label}” per l'evento “{resource}”.",
  ],
  event_location_proposal_rejected: [
    "The proposal for “{label}” was rejected for the event “{resource}”.",
    "È stata rifiutata la proposta del luogo “{label}” per l'evento “{resource}”.",
  ],
};

const tableDescriptions: Partial<Record<CommunityNotificationKind, readonly [string, string]>> = {
  table_game_proposal_created: [
    "A new game was proposed for table {table} of the event “{resource}”.",
    "È stato proposto un nuovo gioco per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_proposal_accepted: [
    "The proposal to play “{label}” at table {table} of the event “{resource}” was accepted.",
    "È stata accettata la proposta del gioco “{label}” per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_proposal_rejected: [
    "The proposal to play “{label}” at table {table} of the event “{resource}” was rejected.",
    "È stata rifiutata la proposta del gioco “{label}” per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_added: [
    "A game was added to table {table} for the event “{resource}”.",
    "È stato aggiunto un gioco per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_removed: [
    "A game was removed from table {table} for the event “{resource}”.",
    "È stato rimosso un gioco per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_updated: [
    "A game was changed for table {table} of the event “{resource}”.",
    "È stato modificato un gioco per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_proposals_enabled: [
    "Game proposals were enabled for table {table} of the event “{resource}”.",
    "È stata abilitata la possibilità di proporre giochi per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_game_proposals_disabled: [
    "Game proposals were disabled for table {table} of the event “{resource}”.",
    "È stata disabilitata la possibilità di proporre giochi per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_ranking_enabled: [
    "Ranking was enabled for table {table} of the event “{resource}”.",
    "È stato abilitato il ranking per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_ranking_disabled: [
    "Ranking was disabled for table {table} of the event “{resource}”.",
    "È stato disabilitato il ranking per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_player_count_changed: [
    "The player count changed for table {table} of the event “{resource}”.",
    "È stato modificato il numero di giocatori per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_invitation: [
    "You were invited to table {table} for the event “{resource}”.",
    "Sei stato invitato al tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_invitation_accepted: [
    "{actor} accepted the invitation to table {table} for the event “{resource}”.",
    "L'utente {actor} ha accettato l'invito al tavolo {table} relativo all'evento “{resource}”.",
  ],
  table_invitation_declined: [
    "{actor} declined the invitation to table {table} for the event “{resource}”.",
    "L'utente {actor} ha rifiutato l'invito al tavolo {table} relativo all'evento “{resource}”.",
  ],
  event_booking_confirmed: [
    "{actor} booked table {table} for the event “{resource}”.",
    "L'utente {actor} si è prenotato per il tavolo {table} relativo all'evento “{resource}”.",
  ],
  event_booking_removed: [
    "{actor} withdrew their booking for table {table} of the event “{resource}”.",
    "L'utente {actor} ha ritirato la prenotazione per il tavolo {table} relativo all'evento “{resource}”.",
  ],
};

export function communityNotificationCopy(
  kind: NotificationKind,
  locale: "en" | "it",
  actor: string,
  resource?: string,
  tableNumber?: number,
  proposal?: NonNullable<Notification["copy"]>["proposal"],
  details?: NonNullable<Notification["copy"]>["details"],
) {
  if (!Object.hasOwn(titles, kind)) return undefined;
  const communityKind = kind as CommunityNotificationKind;
  const language = locale === "it" ? 1 : 0;
  const description =
    (tableNumber === undefined && !kind.startsWith("table_game_proposal_")
      ? undefined
      : tableDescriptions[communityKind]?.[language]) ?? descriptions[communityKind]?.[language];
  const wallTime =
    proposal && "day" in proposal ? Date.parse(`${proposal.day}T${proposal.startTime}:00Z`) : NaN;
  const values = {
    actor,
    resource: resource ?? "",
    table:
      tableNumber === undefined
        ? locale === "it"
          ? "indicato"
          : "in question"
        : `#${tableNumber}`,
    label: proposal && "label" in proposal ? proposal.label : "",
    day: Number.isFinite(wallTime)
      ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(wallTime)
      : "",
    time: Number.isFinite(wallTime)
      ? new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "UTC" }).format(wallTime)
      : "",
  };
  return {
    title:
      kind === "group_review_rejected" && details
        ? locale === "it"
          ? "Approvazione del gruppo rifiutata"
          : "Group approval rejected"
        : kind === "event_group_published" && details?.groupName
          ? locale === "it"
            ? `Nuovo evento in ${details.groupName}`
            : `New event in ${details.groupName}`
          : titles[communityKind][language],
    description:
      detailedNotificationDescription(kind, locale, values, details) ??
      (description
        ? description.replace(
            /\{(actor|resource|table|label|day|time)\}/g,
            (_placeholder, key) => values[key as keyof typeof values],
          )
        : `${actor}: ${resource ?? ""}`),
    href:
      kind.startsWith("organization_") || kind.startsWith("group_")
        ? "/groups"
        : kind === "friend_invitation_accepted"
          ? "/contacts"
          : "/events",
  };
}
