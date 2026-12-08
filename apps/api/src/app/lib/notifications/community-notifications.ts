import type { CommunityNotificationKind, NotificationKind } from "@board-game-organizer/schemas";

const titles: Record<CommunityNotificationKind, readonly [string, string]> = {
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
  event_cancelled: ["Event cancelled", "Evento annullato"],
  event_booking_requested: ["Table booking requested", "Richiesta di prenotazione del tavolo"],
  event_booking_confirmed: ["Table booking confirmed", "Prenotazione del tavolo confermata"],
  event_booking_removed: ["Table booking cancelled", "Prenotazione del tavolo annullata"],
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
};

export function communityNotificationCopy(
  kind: NotificationKind,
  locale: "en" | "it",
  actor: string,
  resource?: string,
) {
  if (!Object.hasOwn(titles, kind)) return undefined;
  const communityKind = kind as CommunityNotificationKind;
  const language = locale === "it" ? 1 : 0;
  const description = descriptions[communityKind]?.[language];
  return {
    title: titles[communityKind][language],
    description: description
      ? description.replace(/\{(actor|resource)\}/g, (_placeholder, key) =>
          key === "actor" ? actor : (resource ?? ""),
        )
      : `${actor}: ${resource ?? ""}`,
    href: kind.startsWith("organization_") || kind.startsWith("group_") ? "/groups" : "/events",
  };
}
