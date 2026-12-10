# Notifications

The global bell and Notifications page show the same recipient-owned inbox on Web and Mobile.
Push delivery follows the device or browser settings. Opening a linked screen leaves the notice
unread. The inbox has actions to read one notice or all eligible notices.

## Contacts

| Kind | Title in English / Italian | Icon | Link and unread indicator |
| --- | --- | --- | --- |
| `follow` | New follower / Nuovo follower | `UserRoundPlus` | Contacts → Connections, next to the new follower's name. |
| `friend_request` | New friend request / Nuova richiesta di amicizia | `UserRoundPlus` | Contacts → Requests, next to the sender's name. |
| `friend_request_accepted` | Friend request accepted / Richiesta di amicizia accettata | `UserRoundCheck` | Contacts → Connections, next to the person who accepted. A claimed Table invitation can also create this friendship. |

These notices name the actor and mark the Contacts tab and the corresponding subtab.
Reading one notice or all notices clears its indicators.

## Groups and moderation

| Kind | Title in English / Italian | Icon | Link from the inbox | Unread indicators |
| --- | --- | --- | --- | --- |
| `group_invitation` | New group invitation / Nuovo invito a un gruppo | `UsersRound` | Group → Details | Groups tab, Group card, Details tab and invitation card. |
| `group_membership_requested` | Group membership requested / Richiesta di iscrizione al gruppo | `UserRoundPlus` | Group → Members | Groups tab, Group card, Group bell, Members tab and requester row. |
| `group_membership_accepted` | Group membership accepted / Iscrizione al gruppo accettata | `UserRoundCheck` | Group → Details | Groups tab, Group card, Details tab and Group bell. |
| `group_membership_rejected` | Group membership rejected / Iscrizione al gruppo rifiutata | `UserRoundX` | Groups | Global inbox only. |
| `group_review_requested` | Group review requested / Gruppo da verificare | `UsersRound` | Moderation → Group review | Moderation icon and Group card in the review queue. |
| `group_review_approved`, `group_review_rejected` | Group review approved or rejected / Verifica del gruppo accettata o rifiutata | `ShieldCheck`, `ShieldX` | Group → Details | Groups tab, Group card, Details tab and Group bell. |
| `group_banned` | Group exclusion / Esclusione dal gruppo | `CalendarX` | Groups | Groups tab and the Group card when the recipient can still see it. |

An invitation names the sender and Group. Membership requests and decisions name the actor and
Group. Review requests identify the submitter. Review outcomes identify the Group. An exclusion
includes its end date when it has one. The exact wording and icons live in the [localized
copy](../apps/api/src/app/lib/notifications/community-notifications.ts), [invitation copy](../apps/api/src/app/lib/notifications/notification-copy.ts),
[Web icon map](../apps/web/src/components/notifications/NotificationKindIcon.tsx) and
[Mobile icon map](../apps/mobile/src/components/notifications/NotificationKindIcon.tsx).

Group bells can read the membership requests, accepted memberships and review outcomes they
show. Accepting or declining an invitation reads the matching notice. Explicit inbox reads leave
the invitation available to answer. A membership or moderation decision reads the acting user's
notice about that request. Role and membership changes outside these decisions retain their
existing delivery and routing.

## Events

| Kind | Title in English / Italian | Icon | Trigger and recipients | Link from the inbox |
| --- | --- | --- | --- | --- |
| `event_agreement_ready` | Agreement reached / Accordo Raggiunto | `CalendarCheck` | Planning becomes confirmable, for Event managers. | Event detail |
| `event_agreement_blocked` | Event needs review / Evento da verificare | `CalendarClock` | A distinct state blocks agreement, for Event managers. | Event detail |
| `event_confirmed` | Event confirmed / Evento confermato | `CalendarCheck` | A manager confirms the Event. | Event detail |
| `event_replanning` | Event in planning / Evento in pianificazione | `CalendarClock` | A manager reopens planning. | Event detail |
| `event_terminated` | Event finished / Evento terminato | `Trophy` | A manager finalizes the Event. | Event detail |
| `event_date_added`, `event_date_removed`, `event_date_updated` | Date/time added, removed or changed / Data e ora aggiunte, rimosse o modificate | `CalendarPlus`, `CalendarX`, `CalendarClock` | A date or time option changes. | Event → Details |
| `event_location_added`, `event_location_removed`, `event_location_updated` | Place added, removed or changed / Luogo aggiunto, rimosso o modificato | `MapPin` | A place option changes. | Event → Details |
| `event_planning_mode_changed`, `event_player_preference_changed` | Planning mode or player preference changed / Modalità o priorità modificata | `Settings2` | A manager changes the planning mode or player preference. | Event → Details |
| `event_date_proposals_enabled`, `event_date_proposals_disabled`, `event_location_proposals_enabled`, `event_location_proposals_disabled` | Date/time or place proposals enabled or disabled / Proposte di data e ora o luogo abilitate o disabilitate | `CalendarPlus`, `CalendarX`, `MapPin` | A manager enables or disables participant proposals for that category. | Event → Details |
| `event_table_added`, `event_table_removed` | Table added or removed / Tavolo aggiunto o rimosso | `Dice5` | A manager adds or removes a Table. | Event → Tables |

Confirmation, reopening, completion and Event edits notify the Event managers, participating or
waitlisted users, and demonstrators. The actor is excluded. These notices mark Events,
the applicable Scheduled or Finished list, the visible Event card and its bell. List eligibility
still applies to a waitlisted user after the Event ends. A date/time
or place edit also marks Details and the corresponding existing option. A Table addition or
removal marks Tables, with an additional dot on a newly added card. The Event bell and global
inbox can read the notices.

## Tables

| Kind | Title in English / Italian | Icon | Link from the inbox |
| --- | --- | --- | --- |
| `table_game_added`, `table_game_removed`, `table_game_updated` | Table game added, removed or changed / Gioco aggiunto, rimosso o modificato | `Dice5` | Table → Details |
| `table_game_proposals_enabled`, `table_game_proposals_disabled` | Table game proposals enabled or disabled / Proposte di giochi abilitate o disabilitate | `Dice5` | Table → Details |
| `table_ranking_enabled`, `table_ranking_disabled` | Table ranking enabled or disabled / Ranking del tavolo abilitato o disabilitato | `Trophy` | Table → Details |
| `table_player_count_changed` | Table player count changed / Numero di giocatori modificato | `UsersRound` | Table → Details |
| `table_invitation` | Table invitation / Invito a un tavolo | `CalendarPlus` | Table → Participants, at the invitation |
| `table_invitation_accepted`, `table_invitation_declined` | Table invitation accepted or declined / Invito al tavolo accettato o rifiutato | `UserRoundCheck`, `UserRoundX` | Table → Participants |
| `event_booking_confirmed` | Table booked / Prenotazione effettuata per un tavolo | `CalendarCheck` | Table → Participants |
| `event_booking_removed` | Table booking cancelled / Prenotazione annullata per un tavolo | `CalendarX` | Table → Participants for a withdrawal. Existing administrative notices retain their destination. |

Table edit notices and booking activity go to the Event managers, the Table's registered players
including waitlisted players, and its registered demonstrator. The actor is excluded. The initial
invitation goes to its invitee and the response goes to the invitation's sender. Accepting an
invitation also creates a booking notice for the usual audience. Both use the same participant
identity for their row dot. Withdrawal leaves the participant list without a dot for the departed row.

All these notices mark Events, the eligible Scheduled list, the Event card, its Tables tab and
the affected Table card. Table edits appear in both resource bells and mark Details. Adding a game
marks the upper-right corner of its cover. Invitations and booking activity appear in the Table bell
and mark Participants. Each applicable bell can read the same source notification as the global
inbox. Reading an invitation leaves it available to accept or decline.

## Proposals

| Kind | Title in English / Italian | Icon | Link from the inbox |
| --- | --- | --- | --- |
| `event_date_proposal_created` | New date and time proposed / Nuova data e ora proposta | `CalendarPlus` | Event → Details |
| `event_date_proposal_accepted` | Date and time proposal accepted / Proposta di data e ora accettata | `CalendarCheck` | Event → Details |
| `event_date_proposal_rejected` | Date and time proposal rejected / Proposta di data e ora rifiutata | `CalendarX` | Event → Details |
| `event_location_proposal_created` | New place proposed / Nuovo luogo proposto | `MapPin` | Event → Details |
| `event_location_proposal_accepted` | Place proposal accepted / Proposta di luogo accettata | `MapPin` | Event → Details |
| `event_location_proposal_rejected` | Place proposal rejected / Proposta di luogo rifiutata | `MapPin` | Event → Details |
| `table_game_proposal_created` | New game proposed / Nuovo gioco proposto | `Dice5` | Table → Details |
| `table_game_proposal_accepted` | Game proposal accepted / Proposta di gioco accettata | `Dice5` | Table → Details |
| `table_game_proposal_rejected` | Game proposal rejected / Proposta di gioco rifiutata | `Dice5` | Table → Details |

New proposals notify the current Event managers. Review outcomes notify the proposers and name
the game, place or proposed local date and time. Game notices identify the Event and Table number.
They appear in both resource bells and mark Events, Scheduled, the Event card, its Tables tab, the
Table card and Table Details. Date and place notices appear in the Event bell and mark Events,
Scheduled, the Event card and Event Details. The pending proposal and accepted ballot option get
their own exact dot. The game dot sits at the upper-right of its cover. Rejections mark the enclosing
views. Any applicable bell, the global inbox or its read-all action can read the same notice.
Other participants still receive the ordinary option-added notice on acceptance.

The inbox retains historical generic proposal notices. It hides retired Group notices and the
generic `event_updated` kind before paging and counting. The original records remain stored. Source
supersession marks older duplicates as read and keeps the latest relevant notice in the resource
bell. Reading a notice with several items can clear one item while the others remain unread.
Current clients request the detailed notice kinds and Table anchors. Older clients receive
compatible inbox kinds with the same localized copy and retain global access to Table additions.
During rollout, an updated client retries reads using the previous notification format if the API
rejects the new format.

See the [attention contract](groups-events-tables.md#notification-attention) and the shared
[destination resolver](../packages/shared/src/notifications/notificationDestination.ts).
