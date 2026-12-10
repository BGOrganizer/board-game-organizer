# Notifications

The global bell and Notifications page show the same recipient-owned inbox on Web and Mobile.
Push delivery follows the device or browser settings. The catalog covers the types emitted by the
current features. Message placeholders stand for the actor, resource or option displayed in the
app. A link can open the first unread item within the destination tab when the item is still visible.
Actions through MCP use the same domain writes and produce the same inbox notices as Web and
Mobile. MCP can also read and update the signed-in user’s Event reminder preference. Each recipient gets the applicable message and destination.

## Contacts

| Kind | Title (IT / EN) | Message (IT / EN) | Lucide icon | Global bell destination | Additional unread indicators |
| --- | --- | --- | --- | --- | --- |
| `follow` | Nuovo follower<br>New follower | {actor} ha iniziato a seguirti.<br>{actor} started following you. | `UserRoundPlus` | Contacts → Connections | Contacts tab, Connections tab and new follower’s row. |
| `friend_request` | Nuova richiesta di amicizia<br>New friend request | {actor} ti ha inviato una richiesta di amicizia.<br>{actor} sent you a friend request. | `UserRoundPlus` | Contacts → Requests | Contacts tab, Requests tab and requester’s row. |
| `friend_request_accepted` | Richiesta di amicizia accettata<br>Friend request accepted | {actor} ha accettato la tua richiesta di amicizia.<br>{actor} accepted your friend request. | `UserRoundCheck` | Contacts → Connections | Contacts tab, Connections tab and new friend’s row. |
| `friend_invitation_accepted` | Invito di amicizia accettato<br>Friend invitation accepted | {actor} ha accettato il tuo invito di amicizia.<br>{actor} accepted your friend invitation. | `UserRoundCheck` | Contacts → Connections | Contacts tab, Connections tab and new friend’s row. |

A follow notifies the followed user. A friend request notifies its recipient. Acceptance notifies
the original requester. Claiming a friendship link notifies the sender when it creates a friendship.
Claiming a Table invitation can also create a friendship and notify its sender.
Explicit inbox reads clear the indicators.

## Groups and moderation

| Kind | Title (IT / EN) | Message (IT / EN) | Lucide icon | Global bell destination | Additional unread indicators |
| --- | --- | --- | --- | --- | --- |
| `group_invitation` | Nuovo invito a un gruppo<br>New group invitation | {actor} ti ha invitato al gruppo “{group}”.<br>{actor} invited you to the group “{group}”. | `UsersRound` | Group → Details | Groups tab, authorized list and Group card, Details tab and invitation card. |
| `group_membership_requested` | Richiesta di iscrizione al gruppo<br>Group membership requested | {actor} ha richiesto l'iscrizione al gruppo “{group}”.<br>{actor} requested to join the group “{group}”. | `UserRoundPlus` | Group → Members | Groups tab, authorized list and Group card, Group bell, Members tab and requester row. |
| `group_membership_accepted` | Iscrizione al gruppo accettata<br>Group membership accepted | {actor} ha accettato l'iscrizione al gruppo “{group}”.<br>{actor} accepted the request to join “{group}”. | `UserRoundCheck` | Group → Details | Groups tab, authorized list and Group card, Details tab and Group bell. |
| `group_membership_rejected` | Iscrizione al gruppo rifiutata<br>Group membership rejected | {actor} ha rifiutato l'iscrizione al gruppo “{group}”.<br>{actor} rejected the request to join “{group}”. | `UserRoundX` | Groups | Global bell and Notifications page only. |
| `group_review_requested` | Gruppo da verificare<br>Group review requested | {actor} ha richiesto la verifica del gruppo “{group}”.<br>{actor} requested a review of the group “{group}”. | `UsersRound` | Moderation → Group review | Moderation icon and Group card in the review queue. |
| `group_review_approved` | Verifica del gruppo accettata<br>Group review approved | La verifica del gruppo “{group}” è stata accettata.<br>The review of the group “{group}” was approved. | `ShieldCheck` | Group → Details | Groups tab, authorized list and Group card, Details tab and Group bell. |
| `group_review_rejected` | Verifica del gruppo rifiutata<br>Group review rejected | La verifica del gruppo “{group}” è stata rifiutata.<br>The review of the group “{group}” was rejected. | `ShieldX` | Group → Details | Groups tab, authorized list and Group card, Details tab and Group bell. |
| `group_banned` | Esclusione dal gruppo<br>Group exclusion | Sei stato bannato dal gruppo “{group}” a tempo indeterminato. / Sei stato bannato dal gruppo “{group}” fino al {date} UTC.<br>You were banned from the group “{group}” indefinitely. / You were banned from the group “{group}” until {date} UTC. | `CalendarX` | Groups | Groups tab and Group card, if still visible. |

Group invitations notify their invitees. Membership requests notify Group managers. For membership
decisions, managers receive responses to invitations and the affected user receives decisions on
their request. Promotions and demotions notify managers and the affected user. Leaving notifies
the managers and removal notifies the affected member. New public Group reviews notify platform
reviewers and the review outcome goes to Group managers. Exclusions notify the affected user.
The Group bell can read membership requests, accepted memberships, review outcomes and other
entries it shows. Answering the invitation or completing a membership or moderation review
acknowledges the matching notice for the actor.

| Kind | Title (IT / EN) | Icon | Recipient and routing |
| --- | --- | --- | --- |
| `group_moderator_promoted`, `group_member_demoted` | Promozione a moderatore / Retrocessione a membro<br>Promoted to moderator / Changed to member | `ShieldCheck`, `UserRoundCheck` | The affected member. Group → Members, with a dot on the member's row. |
| `group_member_left`, `group_membership_withdrawn` | Abbandono di un membro / Richiesta di iscrizione ritirata<br>Member left the group / Group request withdrawn | `UserRoundX` | Managers. Group → Members. The Group bell carries the notice. |
| `group_invitation_accepted`, `group_invitation_declined` | Invito al gruppo accettato / rifiutato<br>Group invitation accepted / declined | `UsersRound`, `UserRoundX` | Managers. Group → Members, with a member-row dot for acceptance. |
| `group_member_removed`, `group_invitation_revoked`, `group_deleted` | Rimozione dal gruppo / Invito al gruppo revocato / Gruppo eliminato<br>Removed from group / Group invitation revoked / Group deleted | `UserRoundX`, `CalendarX`, `UsersRound` | The affected person or members of the deleted Group. Groups → Private or Public. The tab can remain marked when the card is inaccessible. |
| `group_changes_rejected` | Modifiche al gruppo rifiutate<br>Group edits rejected | `ShieldX` | Managers. Group → Details. The first approval rejection uses `group_review_rejected` and also links to the reason in Details. |

## Events

| Kind | Title (IT / EN) | Message (IT / EN) | Lucide icon | Global bell destination | Additional unread indicators |
| --- | --- | --- | --- | --- | --- |
| `event_agreement_ready` | Accordo Raggiunto<br>Agreement reached | È stato raggiunto l'accordo per l'evento “{event}”.<br>An agreement was reached for the event “{event}”. | `CalendarCheck` | Event → Details | Event indicators in Scheduled. |
| `event_agreement_blocked` | Evento da verificare<br>Event needs review | Controlla la pianificazione dell'evento “{event}”.<br>Review the planning for the event “{event}”. | `CalendarClock` | Event → Details | Event indicators in Scheduled. |
| `event_confirmed` | Evento confermato<br>Event confirmed | L'evento “{event}” è stato confermato.<br>The event “{event}” was confirmed. | `CalendarCheck` | Event → Details | Event indicators in Scheduled. |
| `event_replanning` | Evento in pianificazione<br>Event in planning | L'evento “{event}” è stato riportato in fase di pianificazione.<br>The event “{event}” was moved back to planning. | `CalendarClock` | Event → Details | Event indicators in Scheduled. |
| `event_terminated` | Evento terminato<br>Event finished | L'evento “{event}” è terminato.<br>The event “{event}” has ended. | `Trophy` | Event → Details | Event indicators in Finished. |
| `event_date_added` | Data dell'evento aggiunta<br>Event date added | È stata aggiunta una data per l'evento “{event}”.<br>A date was added for the event “{event}”. | `CalendarPlus` | Event → Details | Event indicators, Details tab and date or place row. |
| `event_date_removed` | Data dell'evento rimossa<br>Event date removed | È stata rimossa una data per l'evento “{event}”.<br>A date was removed from the event “{event}”. | `CalendarX` | Event → Details | Event indicators and Details tab. |
| `event_date_updated` | Data dell'evento modificata<br>Event date updated | È stata modificata una data per l'evento “{event}”.<br>A date was changed for the event “{event}”. | `CalendarClock` | Event → Details | Event indicators, Details tab and date or place row. |
| `event_location_added` | Luogo dell'evento aggiunto<br>Event place added | È stato aggiunto un luogo per l'evento “{event}”.<br>A place was added for the event “{event}”. | `MapPin` | Event → Details | Event indicators, Details tab and date or place row. |
| `event_location_removed` | Luogo dell'evento rimosso<br>Event place removed | È stato rimosso un luogo per l'evento “{event}”.<br>A place was removed from the event “{event}”. | `MapPin` | Event → Details | Event indicators and Details tab. |
| `event_location_updated` | Luogo dell'evento modificato<br>Event place updated | È stato modificato un luogo per l'evento “{event}”.<br>A place was changed for the event “{event}”. | `MapPin` | Event → Details | Event indicators, Details tab and date or place row. |
| `event_planning_mode_changed` | Modalità di pianificazione dell'evento modificata<br>Event planning mode changed | È stata modificata la modalità dell'evento “{event}”.<br>The planning mode of “{event}” was changed. | `Settings2` | Event → Details | Event indicators. |
| `event_player_preference_changed` | Preferenza giocatori dell'evento modificata<br>Event player preference changed | È stata modificata la priorità dell'evento “{event}”.<br>The player preference of “{event}” was changed. | `Settings2` | Event → Details | Event indicators. |
| `event_date_proposals_enabled` | Proposte di date per l'evento abilitate<br>Event date proposals enabled | È stata abilitata la possibilità di proporre date e orari per l'evento “{event}”.<br>Participants can now propose dates and times for the event “{event}”. | `CalendarPlus` | Event → Details | Event indicators. |
| `event_date_proposals_disabled` | Proposte di date per l'evento disabilitate<br>Event date proposals disabled | È stata disabilitata la possibilità di proporre date e orari per l'evento “{event}”.<br>Date and time proposals were disabled for the event “{event}”. | `CalendarX` | Event → Details | Event indicators. |
| `event_location_proposals_enabled` | Proposte di luoghi per l'evento abilitate<br>Event place proposals enabled | È stata abilitata la possibilità di proporre luoghi per l'evento “{event}”.<br>Participants can now propose places for the event “{event}”. | `MapPin` | Event → Details | Event indicators. |
| `event_location_proposals_disabled` | Proposte di luoghi per l'evento disabilitate<br>Event place proposals disabled | È stata disabilitata la possibilità di proporre luoghi per l'evento “{event}”.<br>Place proposals were disabled for the event “{event}”. | `MapPin` | Event → Details | Event indicators. |
| `event_table_added` | Tavolo dell'evento aggiunto<br>Event table added | È stato aggiunto un tavolo per l'evento “{event}”.<br>A table was added to the event “{event}”. | `Dice5` | Event → Tables | Event indicators, Tables tab and new Table card. |
| `event_table_removed` | Tavolo dell'evento rimosso<br>Event table removed | È stato rimosso un tavolo per l'evento “{event}”.<br>A table was removed from the event “{event}”. | `Dice5` | Event → Tables | Event indicators and Tables tab. |

Event indicators are the Events tab, the eligible Event list, the Event card and the Event bell.
The table specifies the additional detail-tab or item dots. Event list eligibility still applies
in Finished and in a Group’s Events list. Agreement notifications go to Event managers when
the planning situation changes. Confirmation, reopening, finalization and edits also notify
registered players, including the waitlist, and demonstrators. The actor is excluded. Read these
notices from the global inbox or the Event bell.

Group publication creates `event_group_published` for accepted members. A subsequent Table invitation
clears that Event’s publication indicator for the same recipient. Event cancellation
creates `event_cancelled` and links to Scheduled. A change to the booking cutoff includes the
new time and previous time when available. `event_participation_removed` and
`event_booking_access_lost` describe administrative or access-related removals for the affected
user and link to an accessible Event or Scheduled. Confirmation includes the recipient's
confirmed Table names or demonstration assignments. `event_reminder` appears in the global
inbox for opted-in users about 24 hours before the first confirmed assignment and opens
Event → Details. Open **Event reminders** in the Notifications toolbar to opt in or out.

## Tables

| Kind | Title (IT / EN) | Message (IT / EN) | Lucide icon | Global bell destination | Additional unread indicators |
| --- | --- | --- | --- | --- | --- |
| `table_game_added` | Gioco aggiunto al tavolo<br>Table game added | È stato aggiunto un gioco per il tavolo #{table} relativo all'evento “{event}”.<br>A game was added to table #{table} for the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell, Details tab and top-right dot on the added game cover. |
| `table_game_removed` | Gioco rimosso dal tavolo<br>Table game removed | È stato rimosso un gioco per il tavolo #{table} relativo all'evento “{event}”.<br>A game was removed from table #{table} for the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_game_updated` | Gioco del tavolo modificato<br>Table game changed | È stato modificato un gioco per il tavolo #{table} relativo all'evento “{event}”.<br>A game was changed for table #{table} of the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_game_proposals_enabled` | Proposte di giochi abilitate<br>Table game proposals enabled | È stata abilitata la possibilità di proporre giochi per il tavolo #{table} relativo all'evento “{event}”.<br>Game proposals were enabled for table #{table} of the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_game_proposals_disabled` | Proposte di giochi disabilitate<br>Table game proposals disabled | È stata disabilitata la possibilità di proporre giochi per il tavolo #{table} relativo all'evento “{event}”.<br>Game proposals were disabled for table #{table} of the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_ranking_enabled` | Ranking del tavolo abilitato<br>Table ranking enabled | È stato abilitato il ranking per il tavolo #{table} relativo all'evento “{event}”.<br>Ranking was enabled for table #{table} of the event “{event}”. | `Trophy` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_ranking_disabled` | Ranking del tavolo disabilitato<br>Table ranking disabled | È stato disabilitato il ranking per il tavolo #{table} relativo all'evento “{event}”.<br>Ranking was disabled for table #{table} of the event “{event}”. | `Trophy` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_player_count_changed` | Numero di giocatori modificato<br>Table player count changed | È stato modificato il numero di giocatori per il tavolo #{table} relativo all'evento “{event}”.<br>The player count changed for table #{table} of the event “{event}”. | `UsersRound` | Table → Details | Table indicators, Event bell and Details tab. |
| `table_invitation` | Invito a un tavolo<br>Table invitation | Sei stato invitato al tavolo #{table} relativo all'evento “{event}”.<br>You were invited to table #{table} for the event “{event}”. | `CalendarPlus` | Table → Participants | Table indicators and Participants tab. The link can target the corresponding invitation. |
| `table_invitation_accepted` | Invito al tavolo accettato<br>Table invitation accepted | L'utente {actor} ha accettato l'invito al tavolo #{table} relativo all'evento “{event}”.<br>{actor} accepted the invitation to table #{table} for the event “{event}”. | `UserRoundCheck` | Table → Participants | Table indicators, Participants tab and participant row. Acceptance and booking share a single row dot. |
| `table_invitation_declined` | Invito al tavolo rifiutato<br>Table invitation declined | L'utente {actor} ha rifiutato l'invito al tavolo #{table} relativo all'evento “{event}”.<br>{actor} declined the invitation to table #{table} for the event “{event}”. | `UserRoundX` | Table → Participants | Table indicators and Participants tab. |
| `event_booking_confirmed` | Prenotazione effettuata per un tavolo<br>Table booked | L'utente {actor} si è prenotato per il tavolo #{table} relativo all'evento “{event}”.<br>{actor} booked table #{table} for the event “{event}”. | `CalendarCheck` | Table → Participants | Table indicators, Participants tab and participant row. Acceptance and booking share a single row dot. |
| `event_booking_removed` | Prenotazione annullata per un tavolo<br>Table booking cancelled | L'utente {actor} ha ritirato la prenotazione per il tavolo #{table} relativo all'evento “{event}”.<br>{actor} withdrew their booking for table #{table} of the event “{event}”. | `CalendarX` | Table → Participants for a withdrawal or a Table-scoped removal. Event detail for an Event-scoped removal. | Table indicators and Participants tab for a withdrawal. Administrative removals use the affected resource. |

Table indicators are the Events tab, the eligible Scheduled list, the Event card, the Event’s
Tables tab, the Table card and the Table bell. Table edits and voluntary booking activity notify
Event managers, registered players including the waitlist, and the registered demonstrator,
excluding the actor. Invitations notify the invitee and invitation responses notify the sender.
Accepting an invitation also generates a booking notice for the usual audience. The Event bell
can read Table edits and game proposals. Table invitations and booking activity are read through
the global inbox or Table bell. Withdrawal leaves no participant-row dot. Administrative removals
use `table_booking_removed` or `event_participation_removed` depending on scope. The destination
falls back to the Event Tables tab or the Scheduled list if access was lost.
Answering an invitation acknowledges the matching notice.

Table notices also cover administrative booking removals, invitation revocation, actual changes
between a seat and the waiting list, demonstrator assignment/removal and specific Table time
changes. New option notices list the affected choices, with a vote instruction for recipients
who must vote again. Final results use `event_results_available` and open Table → Results for
one Table or Event → Tables for multiple Tables. The history card, Table bell and Results tab
can show the same unread result when applicable.

## Proposals

| Kind | Title (IT / EN) | Message (IT / EN) | Lucide icon | Global bell destination | Additional unread indicators |
| --- | --- | --- | --- | --- | --- |
| `event_date_proposal_created` | Nuova data e ora proposta<br>New date and time proposed | È stata proposta una nuova data e ora per l'evento “{event}”.<br>A new date and time was proposed for the event “{event}”. | `CalendarPlus` | Event → Details | Event indicators and Details tab. Dot on the proposed or accepted option. |
| `event_date_proposal_accepted` | Proposta di data e ora accettata<br>Date and time proposal accepted | È stata accettata la proposta di data {date} e ora {time} per l'evento “{event}”.<br>The proposal for {date} at {time} was accepted for the event “{event}”. | `CalendarCheck` | Event → Details | Event indicators and Details tab. Dot on the proposed or accepted option. |
| `event_date_proposal_rejected` | Proposta di data e ora rifiutata<br>Date and time proposal rejected | È stata rifiutata la proposta di data {date} e ora {time} per l'evento “{event}”.<br>The proposal for {date} at {time} was rejected for the event “{event}”. | `CalendarX` | Event → Details | Event indicators and Details tab. |
| `event_location_proposal_created` | Nuovo luogo proposto<br>New place proposed | È stato proposto un nuovo luogo per l'evento “{event}”.<br>A new place was proposed for the event “{event}”. | `MapPin` | Event → Details | Event indicators and Details tab. Dot on the proposed or accepted option. |
| `event_location_proposal_accepted` | Proposta di luogo accettata<br>Place proposal accepted | È stata accettata la proposta del luogo “{place}” per l'evento “{event}”.<br>The proposal for “{place}” was accepted for the event “{event}”. | `MapPin` | Event → Details | Event indicators and Details tab. Dot on the proposed or accepted option. |
| `event_location_proposal_rejected` | Proposta di luogo rifiutata<br>Place proposal rejected | È stata rifiutata la proposta del luogo “{place}” per l'evento “{event}”.<br>The proposal for “{place}” was rejected for the event “{event}”. | `MapPin` | Event → Details | Event indicators and Details tab. |
| `table_game_proposal_created` | Nuovo gioco proposto<br>New game proposed | È stato proposto un nuovo gioco per il tavolo #{table} relativo all'evento “{event}”.<br>A new game was proposed for table #{table} of the event “{event}”. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. Dot at the top-right of the game cover. |
| `table_game_proposal_accepted` | Proposta di gioco accettata<br>Game proposal accepted | È stata accettata la proposta del gioco “{game}” per il tavolo #{table} relativo all'evento “{event}”.<br>The proposal to play “{game}” at table #{table} of the event “{event}” was accepted. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. Dot at the top-right of the game cover. |
| `table_game_proposal_rejected` | Proposta di gioco rifiutata<br>Game proposal rejected | È stata rifiutata la proposta del gioco “{game}” per il tavolo #{table} relativo all'evento “{event}”.<br>The proposal to play “{game}” at table #{table} of the event “{event}” was rejected. | `Dice5` | Table → Details | Table indicators, Event bell and Details tab. |

New proposals notify the current Event managers. Review outcomes notify the proposers and name
the game, place or proposed local date and time. Game notices identify the Event and Table number.
The pending proposal and accepted ballot option get their own dot. Rejections mark the enclosing
views. Any applicable bell, the global inbox or its read-all action can read the same notice.
Other eligible recipients receive the ordinary option-added notice when acceptance adds an option.

## Reading and history

Opening a linked screen or detail bell, scrolling and voting leave the current notice unread.
Use **Mark as read**, **Mark all as read**, or the applicable action in a resource bell to clear its
indicators. Where a notice covers several items, reading one item clears its dot while remaining
items stay unread. Resource reads respect the authorized scope and the captured cutoff. Invitation
responses and applicable membership or moderation decisions can acknowledge their matching notice.
An explicit read leaves the invitation available to answer.

The inbox retains generic proposal history under `event_proposal_created`,
`event_proposal_accepted` and `event_proposal_rejected`. It filters `group_membership_updated`,
`group_reviewed`, `group_ban_revoked` and `event_updated` before paging and counting. Historical
records remain stored. Supersession marks older duplicates as read and keeps the latest relevant
notice in the resource bell. Older clients can receive compatible kinds for new notices with the
same localized copy. If an API rejects the newer notification format, an updated client can retry
using an older format.

## Images

The inbox and resource bells use one image per notice. A social notice uses the authorized
person's avatar. Group, Event and Table notices use their artwork, including an authorized Group
logo when available. Game proposals, their outcomes and games added use the BGG cover alone.
Text, the kind icon and the authorized destination remain available when an image is unavailable.
Push artwork is optional and served through a time-limited, recipient-authorized image URL.
Web renders it where the browser supports notification images. Android uses the notification
attachment. iOS uses the native notification service extension and needs a compatible binary.

See the [attention contract](groups-events-tables.md#notification-attention), [destination
resolver](../packages/shared/src/notifications/notificationDestination.ts), [social and invitation
copy](../apps/api/src/app/lib/notifications/notification-copy.ts), [Group, Event and Table
copy](../apps/api/src/app/lib/notifications/community-notifications.ts), and the icon maps for
[Web](../apps/web/src/components/notifications/NotificationKindIcon.tsx) and
[Mobile](../apps/mobile/src/components/notifications/NotificationKindIcon.tsx).
