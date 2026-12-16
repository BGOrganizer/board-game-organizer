# Groups, Events and Tables

This contract describes Groups, Events and Tables across Web, native mobile and their shared API.
Group type stays fixed while event visibility controls access to enrollment. PUBLIC Events permit
voluntary enrollment without Group membership. Approved private result sharing grants access to the
Event, Table and result only. See [Community visibility](community.md) and
[verification and acceptance](verification-and-acceptance.md).

## Navigation and API compatibility

- Web and native navigation: History / Events / Groups / Community / Contacts. Contacts retain their own social
  workflows. Profile and BGO moderation remain separate destinations.
- Group and Event readers accept current record shapes. The separate Match/Organization routes
  respond with `410 LEGACY_DOMAIN_RETIRED` to authenticated write requests and `401` without auth.
  Compatibility page URLs redirect to their current sections without resolving retired IDs.
- Event confirmation requires an authorized manager action and observes the server's exact cutoff.

## Groups

- One immutable creator/administrator; no transfer, additional administrators, archiving or type
  conversion. PRIVATE/PUBLIC is fixed at creation.
- Creator alone may promote/demote accepted members to/from Group moderator, with explicit
  confirmation and the captured membership version. Missing historical membership roles mean
  ordinary members. Group moderators are neither Clerk roles nor global BGO review staff.
  Moderators can edit Group information, manage invitations/requests and exclusions, and fully
  administer its Events/Tables within existing state, cutoff, consent and result guards. Only the
  creator can delete the Group. A moderator cannot remove/ban the creator or another moderator,
  nor promote/demote anybody; creator may remove/ban moderators subject to the same frozen-duty
  protections. Creator identity never transfers on moderator edits.
- Current accepted Group authority governs grouped Event/Table management, not historical Event
  authorship. Demotion, departure or exclusion revokes delegated management even on Events created
  by that user; the creator retains management. Promotion/demotion and Event writers share the
  Group transaction lock. Leaving/removal/ban clears moderator status; reinvitation never restores
  it. Management alone creates no seat, vote, participation statistic or rating.
- Member management uses one accent icon action, opening a bottom sheet with icon-bearing Ban,
  Remove and Make moderator/Demote rows as authorized. Each action requires its own confirmation;
  cancellation performs no mutation. Role changes use ordinary action-specific optimistic feedback
  and selective rollback. Managers receive Group administration/request notices without inventing
  member attention or broadening global moderation.
- Main Groups has Private / Public / Search top tabs (Italian: Privati / Pubblici / Ricerca).
  Private/Public offer Admin, Moderator, Member and Pending filters before pagination. Pending covers
  invitations and requests to approved public Groups. Private Groups are invitation-only. Departed
  members and active exclusions do not qualify. Pending membership grants no member-only capabilities.
  Name and creation-date ordering are available in both tabs, with newest first by default.
  Search discovers approved public Groups by name or approved venue address from one character.
  Friends starts selected. It matches a confirmed BGO friend who administers the Group or holds an
  accepted membership, including moderators. Both chips work without search text. Near me requests
  the user's location on tap and matches approved venues within 25 km by default. Apply all active
  criteria before pagination. Public discovery accepts an optional integer `radiusKm` from 1 to
  100 only with both coordinates. Omitting the radius preserves the 25 km default.
  Existing notification/detail invitation consent stays available. Query keys and provisional creation
  rows retain the same type split. Startup warms the exact default Private member page without adding
  a splash-gating dataset or changing the five-second total limit.
- Only that creator may permanently delete the Group, after an explicit destructive confirmation
  acknowledging deletion of its Events. The versioned DELETE runs one transaction under the same
  Group lock used by membership and Event writers. All unified Events, including CONFIRMED and
  TERMINATED Events, Tables, removed Tables, registrations, votes, results, Group memberships,
  exclusions, claimed logos, Group rating snapshots and related inbox history are removed atomically.
  There is no archived Group or retained Event/results history. Personal GLOBAL skill snapshots
  remain unchanged: deleting Group-owned records does not reset personal skill or rerate other
  Groups. Rating-event history for the deleted Tables is removed in both scopes. Unrelated Groups,
  standalone Events, Contacts, users, favorites, catalog and legacy documents remain untouched.
  Failure or a stale Group version rolls back the entire cascade; a large cascade exceeding
  MongoDB transaction limits fails visibly, never as a partially completed deletion.
- PRIVATE requires a name; logo and verified venue are optional. It is never discoverable.
  PUBLIC requires name, owned logo and verified venue, with freshly authorized BGO moderation
  before public operation. Clerk Organizations have no BGO domain authority.
- Group creation begins with Group visibility help and two side-by-side HeroUI radio Cards:
  Private/lock on the left and Public/globe on the right, with a secondary selected surface and
  accent border. Name, logo, existing venue/friend selectors and save FAB follow. Visibility remains
  immutable after creation. Each actual draft visibility change clears selected friends and discards
  stale picker returns. Public creation keeps the friend action visible but disabled; this is not a
  change to existing authorized post-creation Group invitations.
- Logo selection uses a horizontal HeroUI Card: contained preview/placeholder at left, Upload/Change
  logo and Remove actions at right, with permanent JPEG/PNG/WebP and 5 MB help below the actions.
  Logo has no field-help popover. Removal clears local selection even for Public drafts, but existing
  mandatory logo/verified-venue validation still blocks submission until valid. Upload cancellation,
  permission checks, failure feedback, owner-scoped assets and existing pickers remain unchanged.
- Venue/favorite verification prefers an exact normalized address/coordinate provider match. If that
  point drifts, exactly one provider result with the same full normalized address may supply canonical
  address, coordinates and derived timezone; client coordinates/timezone never become authoritative.
  Missing or ambiguous address matches remain rejected, without a distance/nearby-match tolerance.
  Favorites retain an opaque selection key while storing canonical location fields, so both the
  original selection and verified point support owner-scoped status/removal. Existing rows stay readable.
- Invitations are friend-only and require individual acceptance. Public membership requests require
  creator/moderator approval. Invitations use the inviting manager's own eligible friends.
  Pending invitees/requesters can read permitted group information and
  accepted members, but not group events, rankings or group-scoped social actions. Approved PUBLIC
  Groups also expose the accepted roster before a membership request, without social state/actions;
  private, unapproved and actively excluded access remains protected. Request and pending-request
  explanation/cancellation appear centered after Overview information, with cancellation beneath
  its explanation. Administrator request-response dialogs use explicit Approve/Reject icons.
  Global Contacts remain independent. Invitation pickers source-page eligible friends only, excluding accepted or
  pending memberships, global blocks and active Group bans before pagination/search. Received
  invitations use a centered Accept/Decline card after Group information; accepted non-admin
  members leave through the danger header action with explicit confirmation, never above tabs.
- Ban/exclusion may target a nonmember, permanently or until a server-validated future instant.
  Revocation/expiry never restores membership, invitations or bookings. It is not global blocking.
- Exclusion cancels affected PLANNING registrations and duties, but never reopens or rewrites a
  CONFIRMED Event. In both PRIVATE and PUBLIC Groups, previously authorized frozen players and
  demonstrators retain narrow read-only access to their own confirmed/terminated Event/Table
  snapshots. PRIVATE visibility requires the server-captured accepted-membership access checkpoint;
  effective PUBLIC visibility requires confirmation no later than the ban checkpoint. A ban cannot
  create access to a later or previously unauthorized snapshot. This exception grants no Group,
  member-roster, Group-ranking or management access. Expiry/revocation alone restores none of those
  capabilities. Reopening explicitly reapplies active bans, cancels affected registrations/queues
  and duties, and recalculates agreement atomically. TERMINATED history/results remain immutable;
  explicit whole-Group deletion above is the only Group-level deletion exception.
- Group game search and member rankings are paginated at source; the ranking selector and rows use
  the same horizontal page insets as other Group destinations on both clients. The searchable game
  selector keeps its list and scrollbar inside the bounded popover, including with a native keyboard.
  Ranking identities use @username first and the current Group role below, with the same avatar
  role badge/explanation as Members. Roles come from the creator or same-Group ACCEPTED membership,
  never historical statistics or an incomplete roster cache; former/pending members receive no role
  badge. Older cached responses without role metadata remain unbadged until refreshed. Only enabled
  physical tables with at least two scoring finishers contribute games, wins, withdrawals and rating statistics.
  Group Rankings share the sorting controls and OpenSkill rank display described in
  [Community](community.md#global-rankings), using the Group's authorized standings and GROUP rating.

## Events and Tables

- An event may be standalone or belong to a group. Current creator/admin and accepted Group
  moderators create and manage grouped events. Standalone administration remains creator-only.
  Standalone invitations are friend-only. PRIVATE Event participation requires accepted Group
  membership; approved PUBLIC Events also permit explicit outsider SELF enrollment.
  Successful grouped creation returns to that Group's Events tab; standalone creation returns to
  main Events' Scheduled tab and edits retain their Event detail destination. Creation selects an optional Group
  inline through the platform HeroUI Select, with searchable source-paged Group items and explicit
  No group; no separate Group search screen. Launching from a Group presets and locks that selection;
  existing Event Group identity remains immutable.
- Main Events has Scheduled / Available / Terminated top tabs (Italian: Schedulati / Disponibili / Terminati).
  Scheduled includes PLANNING/CONFIRMED Events with own accepted/pending registrations at nonremoved
  Tables (including queues and invitations), actual demonstrator duty, frozen participation or current
  management: standalone creator, Group creator, or accepted Group moderator. Management never grants a seat.
  Available contains other enrollable PLANNING Group Events without own registration, duty or management.
  PRIVATE Events require accepted Group membership; approved PUBLIC Events in PUBLIC Groups also allow
  nonmembers, without joining the Group. Exact/expired public enrollment cutoffs, visibility, bans and
  reciprocal blocks remain authoritative. Standalone Events are invitation-only and never discoverable.
  Terminated contains TERMINATED Events with actual frozen player participation, demonstrator duty on an
  included Table, or current management. Queue-only, excluded and unaccepted invitations do not qualify.
  Losing management removes an Event unless actual player/demonstrator history independently qualifies.
- Main Tables is displayed as History (Italian: Storico), retaining existing /tables links. It contains
  only physically confirmed Tables in TERMINATED Events where the actor is a frozen player, demonstrator
  or current authorized manager. Excluded Tables never enter History, even for managers; they remain in
  their parent Event. Loss of management preserves only actual player/demonstrator history. Legacy explicit
  mine/waiting API sections retain their existing behavior and distinct caches.
- Main Event, Group and History lists use section Cards with help that explains what each list
  contains. Scheduled Events offer Admin, Moderator, Participant and Pending filters. Participants
  include accepted players in the waiting list and demonstrators. Pending covers invitations awaiting
  a response. Terminated Events offer Admin, Moderator and Participant, with participation derived from
  confirmed tables. Available Events have no role filters. Main Events support name or play-date
  ordering before pagination. Use the confirmed date or the earliest proposed start in planning.
  Scheduled and Available default to earliest first, Terminated to latest first.
  History has no status-filter chips. It uses header search and sorts by game name, locked start
  or number of seated players before cursor pagination. The default is latest game first. Name filters have an
  accessible label, a clear action, no character minimum and a 300 ms debounce. Escaped name
  filtering and section eligibility run before source pagination. Group-context Events have
  Confirmed / Planning / Terminated chips, initially all enabled. The main Event sections, owned
  Groups, History and Group-context Events replace their section chrome with the filter field when focused.
  Chips are visible in that mode. Back clears the text and restores the default chip selection.
  The order selector stays below the field or chips and keeps its selection when search closes.
  Group Events support name and game date. Event-detail Tables filter by the displayed localized title
  and sort the event's bounded list by name or seated players. Pending invitations and the waiting
  list are excluded from the seated-player count.
  Group Search starts with its section guide and the results for Friends. The focused search field
  takes over the native header or sits below the fixed web navigation. The guide and top tabs are
  hidden while the search filters are visible. Back closes the search, hides the chips and restores
  the initial Friends results. Returning from a Group detail preserves query and filters. Empty
  results use the centered list state.
  Friends comes before Near me. While Near me is active, the distance button appears after it and
  opens an anchored menu on web and mobile with presets of 5, 10, 25, 50 and 100 km. The choice
  persists in the current search session when toggling Near me off and on.
  Current lifecycle comes from
  persisted Event state, never guessed from dates. Legacy API period parameters remain supported.
  Retained Query pages remain authoritative while local presentation reveals bounded pages progressively.
  Main Event/Group tab strips and Group detail contents retain compact platform-owned spacing and a single
  virtualized scroll owner. Notification section ownership follows the same authorized source lists.
- PLANNING / CONFIRMED / TERMINATED. There is no persisted server draft or event cancellation.
  The organizer plays only through explicit table registration, never an automatic seat.
- PUBLIC Group Events have exactly one date/time and one verified location. Standalone and
  PRIVATE Group Events may propose up to 20 distinct date/time options and 20 verified locations;
  accepted players vote independently on those option IDs. Different times on the same day are
  distinct choices. Both clients retain combined date/time add rows beneath flexible options until
  the limit. PUBLIC Group Events use a date-only field (tomorrow for a new draft), followed by
  side-by-side start/end time-only controls on that same day, then a combined registration deadline
  on an earlier day and the verified Location. New public drafts have no preset venue. Native
  Android time pickers reject out-of-range selections rather than clamping them. A restored draft
  with only the event day keeps that day visible and requires an explicit start time to proceed.
- Creation/edit has four stages: Event, Dates / Locations, Tables, Review. Public/Private radio
  cards always remain visible; Public is available only in an approved PUBLIC Group. Changing Group
  resets visibility to PRIVATE and never publishes implicitly. Switching to a PUBLIC Group requires
  confirmation before retaining only the first date/location and disabling participant proposals.
  Name and Group occupy separate full-width rows beneath the cards. Existing Event Group and visibility are immutable,
  enforced by both clients and API. Standalone Events remain PRIVATE with their sole creator/admin.
- Table editors are independently expandable HeroUI accordion items with stable draft identities,
  a Table icon and name or localized numbered fallback. Add Table follows the last item and opens
  it; invalid Tables open on validation. Expansion survives picker selection/cancellation and Back.
  Ranking and optional game-proposal switches follow the games. Nested game/demonstrator lists use
  distinct semantic surfaces. Review uses textual-month dates in the selected locale; PUBLIC Group
  schedules appear on one date · start · end line. The organizer has no automatic playing seat.
  Nothing is written before final confirmation.
- Native location picking shows map → name → favorites → address search in the normal form.
  Focusing the address opens search within a viewport below the system bars. Results scroll inside
  that viewport and the focused address field uses the header placement. Back and one-tap selection
  restore the same map and form with stable camera and draft values. The form shows licensed
  MapTiler/OSM credits and uses verified addresses, canonical favorites and 300-ms search with a
  four-character minimum. An eligible query shows a loading state during the debounce and request.
  The picker ignores responses from abandoned queries.
- Date options may store their own `startTime`; historical options without it inherit the Event's
  common clock. Times are local to the venue selected by agreement. The API derives IANA zones from
  verified coordinates and rejects clocks invalid at any proposed venue, never guessing a zone from
  the device. Confirmation freezes the chosen clock in the chosen venue's zone. Clock edits require
  fresh option IDs; unchanged explicit private clocks retain their votes when venue-zone metadata
  changes. Old implicit clocks retain their existing conservative identity checks. Historical
  records and immutable snapshots are not rewritten.
- Each Table has candidate games, a minimum of at least two players not exceeding its maximum,
  and optional ratings. No independent Match is generated. Creation/review Table cards show a
  dice icon, only the first game and `+n` additional games (no suffix for a single game). The shared
  Rating badge is primary/accent when enabled and secondary/neutral when disabled, retaining its
  state icon and accessible label on both clients.
- Event detail has Details / Participants / Tables top tabs. Details owns schedule/location voting
  and the edit FAB; header lifecycle actions retain existing guards. Tables remain source-paged and
  virtualized. Participants source-page distinct users across nonremoved Tables: ACCEPTED registrations
  include queues, and genuine frozen rosters retain historical attendees. Pending/declined/cancelled
  registrations, administration and demonstration alone never create a participant. A user with any
  seated/frozen Table is not labeled waiting solely because another Table queues them. Public read-only
  detail permission never grants this privileged Event roster endpoint. Rows disclose no email or ballots.
- Current managers use the same platform action sheet for Event participants, with removal only:
  no Group-ban action or shortcut. Remove from event requires explicit API/actor/Event-version-pinned
  confirmation while PLANNING, including after a PUBLIC Group participation cutoff. A manager's own
  voluntary departure remains cutoff-restricted. One Group/Event-locked transaction cancels the
  target's PENDING/ACCEPTED registrations, advances the Event version once and recomputes agreement.
  It does not change Group membership, invent consent or promise a later join after cutoff. Group
  exclusions remain exclusively in their authorized Group context, with creator/peer protections. TERMINATED history remains immutable. Menu/tab visibility never
  triggers Group-member dwell or notification acknowledgments. Negative optimistic intent uses owned
  caches only; later epochs/registrations survive, and uncertain outcomes require verification.
- Web and native use HeroUI Card compositions for lists and parent links. Group, Event and Table
  lists share a normal-flow horizontal composition: a contained 96px picture beside text, with
  compact informational controls on the same HeroUI Card surface. Original colored SVG skies and
  uploaded logos remain intact; no separate accent backplate, image cropping or palette override is
  introduced. Generated artwork retains motion clearance and logos retain aspect ratio.
  Background/detail and small picker artwork remain separate presentations.
  Navigation and informational controls remain independent siblings.
  Details start with one HeroUI background-image Card followed immediately by existing top tabs.
  Original background artwork remains fully opaque, without a whole-image dimming scrim. Full
  multiline titles and their identity icon sit at upper left on a semitransparent stock HeroUI dark
  background band with its matching foreground, without text shadows or a fuzzy gradient. Compact
  controls stay in one bottom-right row inside the Card; only that row scrolls horizontally when
  necessary, never wrapping or shrinking touch targets. Titles and controls remain in natural flow
  so long titles cannot overlap or push controls outside the Card. Native confirmation dialogs use
  normal-flow content with intrinsic height, no inner scroll container or percentage height cap,
  and no swipe-to-move gesture. Portal-level keyboard avoidance and first-error focus remain;
  dialog inputs never scroll an underlying screen or sheet. Actual artwork/bitmap corners are rounded;
  uploaded logos retain their original proportions. Platform-owned `RecordIdentityCard` frames reuse the same
  role/state help as list cards. Table headers and lists expose the same participation, state, Rating,
  date/location and game controls; Table role disclosure includes current administration/moderation inherited from Event/Group authority. Event headers disclose independent accepted,
  pending and authorized waiting-list facts within one neutral role control; Group headers keep role, visibility and public review.
  Stable-ID artwork, uploaded logos, reduced motion and semantic tokens remain; no dependency is added.
  Event Details retains voting-legend help and its precise overview read control. When opened from
  the main Events list (or an unmarked direct link), its separate Group section links the approved
  Group artwork/name; entry from that same Group omits it. Table identity retains Settings/player-limit
  help, Rating and minimum/maximum counts; its Details tab retains the separate parent Event link for
  personal/direct entry, omitted when opened from that Event. Parent-ID URL hints remain presentation
  context only. Group context, Back, FAB/header actions and route parameters are unchanged.
  Voting help still explains accepted-only voting, pending reserved places and explicit Table consent.
- User-item badges share a fixed 22px round HeroUI Chip and 13px glyph on both clients. Current
  integrations are either actions or titled explanation popovers; the reusable noninteractive mode
  is available but unused by screens. A multimeaning plus uses the primary glyph's foreground and
  stays absolutely positioned inside the same 22px face. Role/relationship badges sit at the avatar's
  lower-right corner. Authorized local seat-lock toggles sit upper-right and retain Save/Discard.
  Interactive targets remain 44px; only dual-badge rows reserve the additional space needed for
  disjoint targets, reusing existing row padding and preserving avatar dimensions.
- Detail identity cards and tab bars scroll with the active Group/Event/Table content. Native
  variable lists own their header through FlatList/SectionList; static tabs use one scrolling owner.
  Web detail lists use document scrolling and measured row windowing where required. Source paging,
  cached-page presentation limits, draft state, keyboard handling and notification deep links remain
  authoritative; no same-axis ScrollView wraps a virtualized list and no new sticky header is added.
- Group detail labels are Details / Members / Events / Ranking; Table detail starts with Details.
  Existing internal tab keys and all permission/state guards remain unchanged. Group member,
  Event participant and Table participant rows prefer one `@username`; missing handles retain a
  known fallback rather than inventing usernames or fetching another profile. A one-line primary
  subtitle and compact avatar badge summarize real facts; a plus opens every applicable role/status
  without concatenating or wrapping the subtitle. Group labels distinguish accepted membership,
  pending request and pending invitation. Event labels distinguish accepted participation, pending
  invitation, waiting and demonstration from current administration/moderation. Table labels are
  confirmed player, pending invitation, waiting player and demonstrator, never manager authority.
  Primary priority is Table demonstrator/invitation/waiting/confirmed; Event admin/moderator/
  demonstrator/invitation/waiting/accepted; Group admin/moderator/request-or-invitation/accepted.
  Card toolbars remain cumulative. Current Group authority, not historical authorship, supplies
  management metadata; absent metadata never invents authority. Existing cached self identity
  supplies only that actor's missing handle; no new profile request or persisted copy is introduced.
  Event participants source-union accepted/frozen attendance, pending invitations and assigned
  demonstrators before deduplication/paging. Duty and management never imply attendance or a seat.
  Current-manager `review` and ordinary `member` queries have distinct owner-scoped keys. Ordinary
  viewers see only their own pending invitation identities; authority loss revokes privileged RAM/
  encrypted-disk pages without removing unrelated or ordinary authorized data.
- Main Tables and parent Event lists use one platform-owned horizontal HeroUI Table Card. Its
  stable-ID approved BGO Tables artwork occupies a contained normal-flow left frame; see
  [resource illustrations](branding.md#resource-illustrations). The right side
  shows Table name/Dices, localized **accepted seats / maximum capacity**, then Group/people (when
  present), a dot divider and Event/calendar. Both contexts retain those parent identities; only the
  existing Back hint changes. Pending reservations and accepted/pending waiting places do not inflate
  the accepted-seat numerator. Confirmed/terminated counts retain their immutable frozen roster.
  A bottom-right informational toolbar uses 16px icons in 28px semantic frames with at least 44px
  touch targets. Every control stays on one row. It may extend across the artwork; only when the
  whole Card is still too narrow does that row scroll horizontally, never wrap, shrink targets or
  clip actions. Demonstrator duty and actual seat/invitation/queue states coexist; pending queues
  retain both invitation and waiting information. Table controls contain no admin/moderator badge.
  Missing position never fabricates an accepted seat; historical SELF requests are not invitations. Status and enabled/disabled Rating always have
  their own icons and explanations. Status help retains minimum/maximum, accepted-registration total,
  pending total (Unconfirmed players / Giocatori non confermati), queue count, assigned demonstrator
  and all joint winner names when terminated, with counter/duty icons. Status popovers use a
  viewport-bounded width and height; their content fits naturally before scrolling is needed.
  Separate date/time, location and game icons expose read-only local-data popovers. Location rows
  pair a left MapPin icon with only the formatted verified address, not a repeated venue name or
  IANA continent/city zone.
  The authoritative zone remains available for date formatting and is not changed or removed from data.
  Planning shows
  all approved options; confirmed/terminated Tables show only chosen facts, including their own
  frozen start rather than the parent Event's earlier start. Excluded Tables invent no chosen game
  or date. The additive authorized schedule projection includes complete bounded date/venue options
  and the Event zone; shared-results allowlists never inherit planning options or Group authority.
  Older caches without complete options show partial skeletons until normal reconciliation, with
  no per-card detail request, provider lookup, vote, consent or notification acknowledgment.
  These fields reuse API/user-owned canonical Query/MMKV policy and its existing retention/budget;
  there is no screen-local persisted copy. External cards navigate only; invitation decisions remain
  in details. One Table list / Lista Tavoli heading and count legend remain outside the cards.
  Saved/edit/review artwork and draft game previews keep their existing behavior. Event status help
  keeps its planning and confirmation explanations. Confirmed and terminated status popovers show the
  chosen date, time and venue from authorized data on both list and detail cards.
  Group/Event/Table titles retain shared typography and leading identity icons. Group list
  invitation/request indicators retain their explanatory actions. Admins, moderators and accepted members
  use a neutral ID-card trigger. Its Role heading introduces the role with its corresponding colored icon.
  Pending applicants, invitees and discovery-only viewers never receive an accepted role. Compact picker/detail overlays remain unchanged.
  Generated Group Landscape artwork uses the Group ID, never its mutable name. Uploaded logos remain
  untouched; unsaved Table artwork retains its existing local key until a server ID exists.
- Main and Group-context Event lists share the horizontal Card frame: stable-ID Constellation artwork
  sits beside content in normal flow; the right side shows Event name/calendar and Group/people (when present),
  a dot divider and localized `n Table/Tables`. The count is the existing source-authorized `tableCount`,
  not a client scan or a new counting rule. Whole-card navigation, Group Back hints, unread markers,
  failed-draft reopening and uncertain-save verification controls remain unchanged.
  The bottom-right toolbar matches Table controls: 16px glyphs, 28px semantic frames and at least
  44px native/mobile-web touch targets and one horizontally scrollable row when needed. Current administrator or moderator
  management, accepted participation, pending participation and demonstrator duty are independent
  indicators. One neutral IdCard role popover lists every applicable current role, accepted consent,
  pending invitation, waiting position and demonstrator duty, with the corresponding role icon before
  each description; Event roles may span different Tables. The Event and Table popovers introduce
  the roles held in the current Event or Table before listing them. The neutral trigger keeps its existing geometry.
  Table seat/queue positions remain mutually exclusive. Current managementRole distinguishes admin and
  moderator without granting capabilities or seats. Unknown cached roles/positions are never invented.
  Planning status uses warning and authoritative readiness: minimum players, pending reservations and
  date/location/game agreement categories, with a combined-constraints explanation when appropriate.
  At least one valid Table can make an Event ready; excluded sibling Tables do not block that readiness.
  Ready Events still require explicit manager confirmation. Confirmed personal participation is success;
  Confirmed Event summaries list Tables where the viewer has a frozen seat or is the assigned
  demonstrator, one name per row, and disclose other own exclusions. Actual exclusion takes
  precedence over duty/management: a physically excluded Table is danger, an included Table excluding the
  actor is danger-soft. Current management/duty without a player seat uses accent with an explanation;
  genuine nonparticipants use muted. Terminated status retains Flag with accent and winner-only Table
  content. Each included Table in a terminated Event's status popover shows its name and winners on
  the same row, with a warning-colored Trophy and comma-separated real @usernames. A terminated Table's
  status popover shows a short completion description, a bold Winner or Winners heading with a
  warning Trophy, and each winner on a separate row. Missing
  mirror identities are disclosed, never fabricated from display names. The Results tab keeps its
  position badge, ordering and scores without repeating the position below the username.
  The Event status popover groups date/time and venue under separate labels. Confirmed Table list
  and detail cards offer the selected game in the dice popover. The Table schedule in Details
  shows the confirmed date and time. The associated Event status popover shows the venue.
  Proposed date, location and game sections appear only in planning, even when proposal records
  remain stored after confirmation or termination.
  Games reuse existing approved metadata, never pending proposals, mutations or per-card detail requests.
  Summary data is projected by the authorized API for lists and details; restricted personal/shared-result
  responses retain only their permitted Tables. Popovers retain bounded presentation and platform-owned
  overflow. Opening any informational control never votes, grants consent or acknowledges notifications.
- Group lists use the same horizontal frame: complete Landscape/logo at left, Group name/people
  at right, then localized member total/people · authorized Event total/calendar. `memberCount` already
  equals the sole administrator plus accepted memberships, including moderators exactly once; no
  client-side scan or extra admin/moderator increment is allowed. Unavailable Event counts remain
  undisclosed, never invented as zero. Current admin/moderator/member/invitation/request controls
  retain explicit consent and source-complete request attention. Public/Private has its own icon/help;
  only PUBLIC Groups show approval/review status. Rejected changes use a danger-soft exclamation icon
  and explain that the approved version stays visible. A rejected first approval uses a solid danger
  X and explains that the Group has not been published. Both popovers display the reason when present.
  Local drafts do not fabricate server roles.
- Event Details, Participants and Tables use the same section Card as leaderboards. Their help
  explains registration and roster eligibility during planning, and confirmed seats after
  confirmation. Details also explains the active planning mode, player-count priority and enabled
  date/time and location voting and proposal options. Table Details uses the same Card for game
  voting and enabled proposals, while Table Participants explains registration and the waiting list.
- Group Details, Members and Events use the same help Card. Details includes the venue help when a
  verified venue is present, while Members and Events explain the actions relevant to the group.
- Parent Group references follow the schedule and locations in Event Details and reuse the actual `GroupCard`; parent Event references in
  personal-entry Table Overview reuse the actual `EventCard` after the games and proposals. They consume existing owner-scoped
  detail/cache reads, not per-card network readers. Missing fields keep known identity with partial
  skeletons and explicit retry; authorization loss never retains forbidden metadata. Matching Group/
  Event entry context still omits the redundant parent section; Back, shared-results guards and
  notification ownership remain unchanged. Title/type/count/player-limit explanations remain in
  the corresponding read-only status/visibility help, without adding votes, mutations or reads.
- From the main Events list, creation preloads only the source-filtered first page of creator Groups
  into the same scoped Query cache as the picker. The selector also loads before opening in an
  unlocked wizard, uses compact artwork and a bounded scroll viewport, and paginates/searches at source.
  Opening the native selector dismisses/blurs the active input before displaying options.
  Focusing the Group search docks its field and list below the app header. Back clears the query
  and restores the anchored selector with the existing Event draft and Group selection.
  Locked contextual selection starts no other-Group request; errors and explicit no-Group selection remain.
- Editors keep unsaved values locally. Creation/edits happen only on final confirmation. Wizard
  Table previews reuse the horizontal Table-list artwork/body/control composition, not the detail
  background Card. They expose known draft limits, games, Rating and demonstrator information only;
  no navigation, persisted status or attendance is fabricated. Proposal review actions are circular,
  accent, and visually match the vote buttons while retaining native 44px touch envelopes and all
  existing management, verification and pending-action guards. Table edits are partial upserts; explicit `removedTableIds` remove tables. Unloaded pages are never implicitly
  deleted. Versions are pinned; stale drafts require reopening rather than overwriting newer data.
- The creator/admin may delete a PLANNING Event or remove one of its Tables through the far-right
  app-header trash action on both clients, after explicit destructive confirmation. Both DELETE
  bodies contain the current **Event** version. The same Group/Event transaction locks, creator
  authorization, state and version guards as planning edits apply; the participation cutoff does
  not disable authorized Planning management. CONFIRMED/TERMINATED records cannot be deleted directly.
  An unavailable delete/confirm action, or finalization waiting for complete results, itself opens
  its localized reasons, without a separate `?` control or mutation. It retains the available action's
  primary/danger-soft semantic colors and icon at reduced opacity, and stays interactive for help.
  Transient busy/verification and authoritative capability guards remain intact. An available action
  retains its normal version-pinned confirmation flow. A Table removal retains at least one Table, marks the selected Table
  removed, cancels its active registrations and advances the Event version atomically. Deleting
  the Event removes its Tables, registrations, votes and linked inbox history; unrelated records
  and the existing explicit whole-Group cascade remain unchanged. This is product-record deletion,
  not database/collection reset. Confirmation is version-pinned; a newer version requires reopening.
  User confirmation closes/navigates immediately, projects only owned cached rows, and rolls back
  selectively on definite failure. Unknown outcomes cannot be blindly reposted.
- Game pickers exclude games already selected for the current Table. Source-paged picker rows already
  carry catalog metadata (including known durations for collection results), so selection updates
  the local draft and returns immediately without a separate game-detail request. Missing/invalid
  duration uses the automatic BGO 120-minute fallback, never a manual-duration input or invented BGG
  provenance. Valid saved historical durations remain authoritative; final API validation is mandatory.
- Accepting a Table invitation opens the existing availability sheet on both clients, without
  changing participation. Accepting explicitly accepts the current Event and Table configuration.
  An unchanged singleton is read-only and requires no ballot. A singleton that a manager replaces
  during planning with accepted registrations present requires an explicit YES/IF_NEEDED during
  acceptance. Multiple selectable options require a ballot for each option and at least one positive
  choice per category. PUBLIC Group Events keep their date and venue fixed once registrations exist.
  A replaced single game can still require a vote. A review with no voting categories still requires
  the explicit Accept action.
  Final confirmation PATCHes the existing registration with its version and `participation`
  (current Event version, game votes and PRIVATE availability). Consent and choices commit in one
  transaction; invalid/stale choices or a storage failure leave the invitation pending. Cancellation
  writes nothing, failure preserves the draft, and decline remains a direct versioned action.
- A current administrator/moderator of a PRIVATE Group can also generate a single-use Table link
  while its PRIVATE Event is PLANNING. The first row of Invite players generates and shares/copies
  it with the Contacts interaction on both clients, even when the table is full or the candidate
  list is empty. Links expire after seven days and reserve no seat before acceptance.
  Existing accounts and new sign-ups return to the invitation review. Production Android App Links open
  `/invite/[token]` on the stable Production API domain in the installed Production app; the API-hosted
  web page also offers Open in app through `bgo` / `bgo-dev`, retaining a browser fallback.
  New Development share links can use `/development/invite/[token]` on the same stable public
  domain with a separate native filter, preserving changing Preview API endpoints and cross-PR OTA
  compatibility. Canonical links remain on their creating API; an optional stable link is advertised
  only after public association and managed-publication readiness are verified without credentials.
  Its browser fallback requires fresh public publication proof and is restricted to the same token
  on the exact published non-CI Development alias; [operational gates](deployment-operations.md)
  define proof validation and alias retention. Before public deployment,
  generation keeps the original Preview link; existing Preview links retain the explicit app action.
  A fresh APK and public association deployment are required for automatic routing. iOS uses the
  explicit app action; universal-link entitlements require Apple team/domain association configuration.
  Native sign-in and required profile completion preserve only the validated invitation token,
  never an arbitrary return URL or API override. The native review uses the same restricted data,
  explicit consent and preference validation as web, then opens the complete Table from the receipt.
  Native choices are grouped by date, location and game, with the existing single-button vote dialog.
  Table/Event/Group identities retain their icons; both clients disable final acceptance until the
  required categories are valid. Authentication or
  opening the link alone never accepts a contextual invitation. One explicit final acceptance covers
  friendship with the inviter, accepted Group membership and accepted Table participation; required
  multi-option preferences follow the ordinary Table consent rules. The authenticated token review
  discloses only inviter identity, Group name, current settings and the recipient's own choices.
  The transaction rechecks sender authority, Planning state, blocks, exclusions and versions, then
  creates all effects and consumes the token together. Existing friendship epochs, accepted roles
  and registrations remain intact; full Tables put the recipient in the accepted waiting list.
  A same-recipient retry returns the stored receipt without repeating effects. Another recipient,
  an expired pending link or lost authority cannot claim it. Ordinary friend links keep their
  explicit-click sign-up return intent and friendship-only behavior.
- Each invitation has its own accept/decline response. Creation/request time, then server sequence
  and stable ID determine priority, not acceptance time. Pending invitations reserve seat/queue
  priority but **cannot vote, count toward minimums, agreement or the frozen roster**. Voting never
  accepts an invitation. Accepted waiting players may vote. The organizer-only Table invitation
  candidate endpoint excludes every PENDING/ACCEPTED registration on that same Table, seated or queued,
  before search/cursor/limit paging. Declined/cancelled registrations and participation at other Tables
  do not exclude a candidate. Both clients filter current owned invitation intent on the first render,
  including newly opened search pages; positive receipts remove acknowledged invitees from cached
  candidate pages before intent retires. Reopening never paints an already-invited person while
  waiting for an eligibility refetch. Definite failures restore eligibility selectively. Admin removal
  immediately makes the already-known recipient available as local release intent outside source pages,
  including cold searches. Reinvitation selected during removal waits for its exact successful
  cancellation receipt and never dispatches after rejection or an unverified receipt. Candidate pages
  carry their Event epoch: only complete matching post-receipt exclusions retire release hints across
  searches; stale/partial pages do not. Eligibility remains advisory and server-validated. PUBLIC other-Table overlaps remain visible with
  `invitationBlockReason: TABLE_TIME_CONFLICT`; clear candidates return null. Both clients disable
  invitation/selection while a separate accessible question-mark popover explains pending/accepted
  participation or demonstrator duties. No other Table identity is disclosed. This snapshot is
  advisory: the POST revalidates atomically and may still reject a concurrent change. Existing
  approved Group membership, exclusions and standalone reciprocal friendship/block rules remain
  authoritative. Group candidate responses expose no email/presence.
- Accepted members and authenticated outsiders at approved PUBLIC Events can explicitly enroll
  directly; SELF registration is ACCEPTED even when queued, without any Group membership write or
  extra booking-approval workflow. Every voluntary join
  opens a platform HeroUI review sheet. Joining explicitly accepts the current Event and Table
  configuration. A singleton is read-only unless a manager replaced it during planning with
  accepted registrations present. Multiple PRIVATE dates/locations, multiple Table games and
  replaced singleton choices requiring a vote expose their corresponding tabs. PUBLIC Group Events
  prefer Games initially; other Events prefer Dates without another ACCEPTED Table, otherwise Games.
  If that category has no vote, use the first available voting tab; with none, show only settings.
  Known settings remain visible while missing Table metadata loads, but submission requires complete
  authorized metadata. The default never overrides a later manual selection of an available tab;
  if its category becomes singleton, fall back to an available category. Pending/declined/cancelled
  registrations do not qualify as prior participation. Stored PRIVATE preferences are prefilled and
  editable only for the current voting categories. Joining or accepting an invitation requires an
  explicit YES/IF_NEEDED for every changed singleton and at least one positive vote per
  multiple-option dimension. Final confirmation pins the Event version and saves registration,
  this Table's game ballots and complete PRIVATE Event preferences in one transaction. Missing/stale/
  incomplete/foreign choices fail before writes. Invitation consent stays separate; pending invitations
  never receive manufactured votes. Opening, editing and canceling the sheet write nothing. Owned
  participation/preference caches reconcile from acknowledgment without replacing newer Event votes.
  The caller's cached, API/actor-scoped profile supplies their name during local intent and raw-receipt
  handoff while authorized roster metadata loads; missing self identity uses localized You, never a
  Clerk ID. This cache subscription starts no additional profile request and grants no participation
  or position. Other actors' cached profiles cannot supply self identity.
- During planning, managers of a standalone or PRIVATE Group Event can enroll a named guest without
  a user account. Add a guest opens a Web drawer or Mobile bottom sheet with a required handle and an
  optional email. A successful add returns to the Table and the next invitation visit starts with an
  empty form. On mobile, the focused field stays above the keyboard and the sheet restores its
  position on blur. A guest occupies the ordinary seat or queue and may change position through the
  same manager controls. Guests do not receive invitations or choose their own availability. A
  manager may provide their date, place and game preferences after enrollment. A confirmed guest's
  display name is frozen with the roster and remains part of the physical result. Ratings and
  account-level rankings use only registered scorers. Guests do not appear in the Event account
  roster, invitation candidates, profile search, or notification recipients. The optional guest
  email stays in server-only contact storage and is omitted from registration receipts and reads.
- Both clients show grouped games and places in Table details. Places start at the maximum capacity;
  occupied capacity retains an additional queue entry. A separate Waiting list section always follows
  Seats list. The Participants section Card contains their shared icon legend and help, also
  available while editing seats. While primary places remain available, Waiting list
  shows a centered non-interactive empty state; its existing queue action appears only at full capacity.
  Anonymous/unloaded primary
  reservations precede queued people too, including across render pages. Local saving intent is never
  assigned a seat or queue priority. Large rosters/placeholder ranges are source-paged and rendered
  progressively; native uses one SectionList, never nested same-direction lists. Empty places enroll the viewer; organizers first choose self-enrollment
  (when eligible) or the existing invitation picker. Avatar badges distinguish accepted, pending and
  waiting players. Pending identities remain organizer/recipient-only; other reservations are anonymous.
- Detail preference controls offer only YES/IF_NEEDED/NO for dates, locations and games. UNKNOWN remains
  an internal readable missing/historical state, never a selectable choice, displayed total or legend
  item; an uncast ballot shows a neutral choice prompt, not a fabricated YES/NO. Event date/location
  voting requires accepted participation; game voting requires acceptance at that Table. An unchanged
  singleton rejects direct votes with `FIXED_OPTION`. An accepted player can vote NO on a changed
  singleton and stay registered. A seated player's NO or missing vote blocks the relevant agreement.
  For multiple options, each edit retains at least one YES/IF_NEEDED among the current options of its
  category and Table. The API enforces that rule under the Event transaction lock. In planning, a
  category with multiple options or a changed singleton shows voter avatars grouped by preference in
  an initially collapsed accordion
  for each option with recorded votes. The vote action remains separate from the accordion
  trigger. Event date and location ballots are visible to current managers and accepted Event participants, counted once
  per Event. Game ballots are visible to current managers and accepted players of that Table.
  Accepted players in the queue are included. The compact view uses decorative avatars overlapped by
  a quarter of their width, with a dot between populated preferences. Each populated preference
  has a centered button that opens the read-only breakdown on its corresponding tab. The breakdown
  shows each voter's avatar and handle. Ballots disclose only public identity and voting-context role fields
  and are omitted from list projections and persisted native snapshots. The breakdown never writes a
  ballot or opens during enrollment.
- Guest proxy preferences remain local across tabs until the manager presses Vote. Only changed
  options are sent in one transaction. Closing the sheet discards the draft.
- All PUBLIC Group Events, including PRIVATE-visibility Events, require an end and exact booking
  cutoff. Their tables have
  fixed starts and catalog-derived duration, with an automatic 120-minute fallback when metadata
  is missing/invalid. No new manual-duration control is exposed; valid historical saved durations
  remain readable and are not recalculated.
  Table editors fix the date to the Event day and expose only a start-time field, including Event
  start and the latest start that fits the full duration by Event end. API rejects invalid intervals
  before writes. Native end/deadline/Table clocks use the installed system time picker; Android
  bounds are revalidated after selection because its native clock cannot disable individual times.
  Demonstrators use the existing grouped identity pattern. A manager may assign a current Group
  member or enter a guest name of 1–80 characters. A guest is a display label only and has no user ID,
  registration, account role or notification recipient. Registered demonstrators retain identity-based
  overlap checks. Public detail and wizard summary
  use matching grouped Start Date and Time, End Date and Time and Registration Deadline Date and
  Time information items (Italian: `Date e ora Termine iscrizioni`).
  Planning uses the longest candidate duration; confirmation snapshots the selected game duration.
  New/edited public ends must be strictly later on the start's local calendar day, enforced in UI
  bounds and by API venue-zone validation. Registration deadline must be on a local calendar day
  before the event, regardless of clock time; event-day deadlines are rejected even before its start.
  A new deadline must still be in the future. Older overnight/multiday records remain
  readable and are not migrated; an explicit planning edit must satisfy current rules. Player and
  demonstrator duties cannot overlap; half-open boundaries permit adjacent tables. Other modes do
  not restrict overlaps.
- Accepted registration supplies implicit compatibility for unchanged singletons and explicit
  preferences for replaced singletons. Pending registrations reserve capacity only. Join and
  acceptance save empty ballot maps for unchanged singletons. The API validates each changed
  singleton and every option in multiple-option ballots against the current event version.
  After a PUBLIC Group cutoff, SELF enrollment/queue entry and voluntary departure are closed for
  everyone, including managers. Authorized PLANNING management, accepted-player votes and a
  recipient's acceptance/decline of a PENDING invitation remain available. Declining an already
  accepted invitation cannot bypass departure restrictions. Confirmation/reopening remain manual;
  CONFIRMED must reopen before editing and TERMINATED remains immutable.
- Confirmation freezes selected date/location/games and accepted eligible rosters. At least one
  table must agree; others remain present but excluded. Reopening preserves votes, invitations,
  priorities, participation and excluded tables except explicit removals/exclusions; it never
  silently extends the cutoff. TERMINATED events cannot reopen.

### Event planning settings and seat order

Event-level planning settings appear below Name/Group in creation/edit step 0 and in the summary.
Historical and new Events default to Assisted and Players. Selecting BGG Best in either client also
accepts player-count reduction in Assisted planning; there is no separate reduction switch. Existing
stored settings are not rewritten until the Event is saved. Settings are editable
only while PLANNING and apply to every Table. Manual keeps the current visible allocation when selected:
the server first captures one common proposal, then persists its priority order and seat/queue
boundary transactionally. This allocation boundary is server-owned, not a Table setting override.
Explicit reorder assignments persist physical seat indices, including empty places. New registrations
fill a free place without shifting existing assignments.
Switching back to Assisted warns through a confirmation dialog before changing the draft. Manual never substitutes waiting players
for agreement and requires every accepted seated player at an included Table to agree. Departures and
removals leave the vacated place empty in Manual. Assisted may fill and compact unlocked places;
locked players retain their exact physical indices in both modes, including after departures/removals.

Assisted uses the common Event date/location and recalculates from current consent, options and roster.
Game disagreement cannot discard an accepted seated player merely because a consenting subset reaches
the minimum. Date/location insufficiency may use the earliest compatible accepted queue prefix, while
pending invitations retain their reservations. Locked seated players cannot be excluded by assistance;
a locked incompatible participant prevents an agreement rather than acquiring a fabricated ballot.

BGG quality compares the number of Best configurations, then Recommended configurations, then fewer
Not Recommended configurations; unknown data adds no recommendation. More players maximizes distinct
actual attendance, then this BGG player-count quality, then YES date/location
and game preferences, then original option order. Ideal count prioritizes BGG quality before attendance.
Only Assisted + BGG Best with reduction enabled can reduce a seated group to a BGG Best
count; it retains locked users and all remaining consent/hard game bounds. Unknown recommendations do
not authorize reduction. Joint selection remains deterministic, budgeted and exact; exhausting the
budget fails closed. PLANNING never changes to CONFIRMED automatically: a current manager explicitly
confirms against a fresh transactional recalculation. Existing cutoff, authority, duration, overlap,
excluded-Table and frozen-roster guards still apply.

The manager-only PLANNING Participants reorder action opens an owner-scoped, transient complete roster
snapshot, capped at 1,000 reservations, rendered with web pagination/native virtualization. It does not persist a second
server-data cache or a draft to MMKV. Controls move accepted players and pending invitations between
physical seats and the queue, skipping locked places in either direction. Promotion appends after
the last occupied place when capacity permits, preserving earlier holes. If only internal holes
remain, it uses the last free place; a full table still swaps with the last unlocked seated player.
Up/Down arrows move people through unlocked places and across the seat/queue boundary,
including into an empty queue; rows show their player status without a redundant position prefix
or a direct-to-queue action. Pending invitations retain their status and do not acquire consent or votes.
Accepted and pending seated users have local lock toggles; moving a locked user requires unlocking
them first. A successful seat-order receipt reconciles existing owned roster caches before closing
the editor, even if the subsequent refresh fails; a conflict retains the draft and requires a fresh review.
Locks anchor the exact physical seat during reorder, departures/removals, assistance and Best reduction.
Manual never compacts empty places. Assisted may compact only unlocked players, retaining intermediate
empty places required by an anchor. An explicit manager order survives its save and immediate reads;
a later allocation-changing mutation may recalculate Assisted, and the manager can override it again.
Physical indices and the number of actual occupants are separate: a player in place four does not
imply four occupants. Capacity shrink cannot discard a locked user or place an anchor outside capacity.
Only the first free-place row offers join/invite actions on both clients. Ordinary roster projections
preserve holes and anonymous pending occupancy without disclosing unauthorized invitation identities.

Save atomically validates current manager, Event version, a captured allocation fingerprint (including
changes caused by newly recovered catalog facts), complete reservation identities/versions,
physical assignments, lock constraints and capacity before writing. Concurrent roster changes reject the entire
request. The editor retains a failed draft and requires an explicit fresh review; reset discards only the
unsaved session. Successful save becomes the next edit baseline. Mutations use the existing fresh-token,
scoped intent/journal feedback and selective reconciliation. No invitation acceptance is inferred.

Create/edit API writes derive `allowBestReduction` from the effective `playerPreference`: BEST enables
it and MORE_PLAYERS disables it. The legacy boolean remains accepted for compatible clients but cannot
override that choice. Existing stored Events retain their recorded policy until edited. Event list/detail
settings popovers report the stored policy; restricted result-only projections do not invent missing settings.

Manual acceptance on both web and an installed native development build:
1. Create with defaults, inspect each help popover, choose Manual/BGG Best, review summary,
   save and reopen. Confirm no Table-level settings exist and confirmed Events cannot edit them.
2. With two seated accepted users, a pending reservation and accepted queue, enter reorder. Verify normal
   leave/remove/invite controls disappear; test each boundary, pending moves and locks, holes, save,
   reopen, reset and a failed save. Verify only the first free row is actionable.
3. Change the roster from another manager/session while an editor is open. Saving must fail without
   overwriting either session; explicitly review the new snapshot before retrying.
4. Exercise Manual game disagreement, Assisted date/location queue recovery and locked incompatibility.
   Verify More players/Best objectives with known poll fixtures, unknown/tied poll data, reduction off/on,
   and protected locks. Confirm only through the explicit manager action.
5. Remove/leave a preceding seat and verify compaction/promotion in both modes. Recheck public cutoffs,
   Group moderator demotion, blocks, overlapping duties and immutable final results.

These are manual acceptance instructions; unit/integration results do not claim browser/device acceptance.

### Event access and shared final results

- Missing historical visibility inherits PUBLIC only from PUBLIC Groups; otherwise PRIVATE. No
  migration rewrites historical records. PUBLIC visibility is allowed only in an approved PUBLIC
  Group. Its editor exposes a Public event switch; PRIVATE Events in that Group remain member-only
  and keep all PUBLIC Group scheduling, overlap, cutoff and demonstrator rules. Public-to-private
  edits reject active nonmember enrollments rather than silently cancelling them.
- Public outsiders may read and explicitly self-enroll, but receive no Group membership, management,
  Group-wide ranking or foreign roster-email grant. Pending invitations retain separate acceptance.
  Voluntary Group departure preserves accepted independent PUBLIC Event participation; exclusions,
  blocks and source-deletion guards remain. Only physically frozen players enter confirmed rosters.
- Private grouped Events may opt into `shareResultsWithFriends` only during finalization. Default
  false; no extra participant consent. The flag commits with all final scores/ratings/activities and
  cannot be changed or revoked afterward. PUBLIC and standalone Events cannot request this option.
- Current friends of final frozen Table players, including ND players, may read the finalized Event,
  final Tables and results. Queue-only, pending, demonstrator-only and admin-only users do not extend
  this audience. Followers alone never grant access. Current bilateral blocks, friendship, Group
  exclusions and surviving source existence are rechecked. Friendship/block mutations selectively
  revalidate cached friend-result grants; native retains central canonical-only persistence.
- Shared outsider DTOs use allowlists: no Group ID, name, type, logo, link or Group rating deltas;
  no planning alternatives, ballots, provisional results, registration/queue or private profile data.
  Only the chosen date/venue/game, frozen roster, immutable results and GLOBAL deltas remain. Group,
  participants, seat, proposal and ranking endpoints gain no new authority. Their UI exposes only
  appropriate read-only Details/Tables and Overview/Results destinations.
- Reuse existing per-player played/milestone receipts, not a new Event/admin activity. Both feeds
  authorize private result sources before the visible page/cursor limit, omit their Group identity,
  and never publish private planning/join activity. Existing network epochs remain in force.

### Game sources and player limits

Game selection has independent Collection / Participants' collections chips, never a Search chip.
Neither enabled means local catalog search (four characters); otherwise text filters only the union
of selected published collections. Participant source requires current Table management and includes
all ACCEPTED target-Table registrations, including queue; pending invitations do not qualify. Profile
block/visibility guards still apply. Deduplication and exclusions precede source pagination. Opaque
source epochs/cursors bind actor, current authority, roster and active publications; before/after
checks reject mixed snapshots. Demotion clears only role-owned picker/review data and work. Native
retains its 8/6/7 rendering budget and stable search input. Both clients reveal bounded cached
windows progressively and request further source pages on user scrolling, without a load-more
button. Focus/keyboard/layout changes do not authorize bulk reveal/fetch; duplicate end events,
stale source callbacks, retries and accessible scrolling retain their guards.

Existing bounded BGG metadata hydration supplies verified complete min/max player pairs; no bulk
provider synchronization. Selected games 2–4 and 3–6 permit a 2–6 editor envelope: minimum of known
minima, maximum of known maxima, ignoring missing/invalid pairs. No known pair means no invented
bound; Table minimum remains at least two. Whenever candidate games are added, removed or updated,
both clients immediately clamp only out-of-range unsaved counts into the new envelope and update
the +/- button limits. Counts already within bounds stay unchanged: 3–5 plus a 2–4 game becomes 3–4.
Unknown-only metadata does not reset counts; solo-only choices remain invalid rather than lowering
the Table minimum. No server write or roster change occurs until explicit final submission.
New/edited Table limits obey that envelope. Confirmation
also requires the actual selected game to support the physical roster, never dropping seated players
to fit another game. Historical shapes stay readable.

All top HeroUI tabs use relevant selected-accent Lucide icons; bottom navigation stays unchanged.
Required-field stars follow actual conditional validation. Group name inputs have the localized
Group name placeholder on both clients. Group create/edit reuse the same type Cards; both remain
visible but disabled in edit because type is immutable. Group and Event name fields expose an
input limit of 30 characters. Create/edit commands trim names and require 5–30 characters.
Tables display their immutable per-Event creation number while planning. Deleting a Table does not
renumber the remaining Tables. A confirmed Table displays its selected game's title, including in
finished results. Excluded Tables and Tables without a catalog title display their number.
Reopening an Event restores the numbered title. Historical custom Table names stay in storage.
Group and Event name fields expose an
explicit dice action using the single supplied EN/IT dictionary source and unique-names-generator;
it changes only the unsaved name in the active locale, never autosaves or regenerates during render.
Table invitations use a normalized handle as primary identity without a secondary line; Group
invitations use real name plus an optional normalized handle, without inventing missing usernames.
Native Group form keyboard avoidance contains only its scrolling form, not the save FAB; its
existing bottom/safe-area anchor stays outside that resizing layer.

Invalid submission validates before writing and reveals the first blocking field in visual order,
including nontext selectors, previous wizard steps and unmounted virtualized rows. Invalidity alone
must not make that submit control unpressable; busy/upload/permission/conflict guards remain.
API/user/source changes and manual navigation cancel stale deferred focus. Local page/list/overlay
owners accommodate the real keyboard/viewport without hiding components or duplicating avoidance.
This does not replace Clerk AuthView or promise an internal-input callback its public SDK lacks.
Native logo selection opens a square crop editor for both camera and gallery images. Cancel retains
the current logo. Gallery selection uses the system picker without broad library permission.

### Participant option proposals

Standalone and PRIVATE Group Events expose opt-in `allowParticipantDates` / `allowParticipantLocations`, and
Tables expose `allowParticipantGames`. Missing historical flags are off. New submissions require
PLANNING, an enabled category and a current ACCEPTED effective seat: anywhere in the Event for
its date/location, only the target Table for games. Pending reservations, accepted queues and
management/demonstration alone do not qualify. Current Group creators/moderators cannot submit
participant proposals even when seated; they edit/review instead (`PROPOSAL_MANAGER_CANNOT_SUBMIT`).
A demoted historical author is not a current manager. Standalone review/management belongs only
to its creator/admin; no Group moderators or automatic seats are introduced. Either-direction blocks
deny standalone participant reads and actions, including proposals. PUBLIC Group Events cannot enable
these flags, including PRIVATE-visibility Events whose PUBLIC Group scheduling remains fixed.

Authenticated `GET /events/:id/proposals` source-pages `mine` or current-manager-only `review`
scopes by category, with a Table ID required only for games. Private pending/rejected/decision
metadata never enters ordinary Event options, public detail, participant responses or Community.
Own pending date/location duplicates are rejected without exposing another author's submissions.
A participant game picker source-excludes canonical Table games and every game already suggested by
that actor (including rejected history), not other actors' unaccepted suggestions. Current private
planning/seat/category guards also protect these picker reads. Explicit
`POST` submissions carry Event version and request correlation; decisions at
`POST /events/:id/proposals/:proposalId` carry Event/request versions and accept/reject. Manager
review source-groups identical dates/locations by canonical payload and games by game/Table before
paging. Captured pending-set revisions protect collective decisions. One compact review icon opens
choice, explanation and all proposer handles; names are not repeated inside the item. Accept/Reject
commit directly from this dialog without a second prompt. One decision atomically resolves every
pending request for that choice, notifying each proposer; accepted/rejected history is not rewritten. Acceptance revalidates every pending proposer's actual seat. Changed pending sets invalidate
a captured decision, rather than silently including unseen later work. Stable batch receipts support
idempotency and lost-response readback; only current managers can read other authors' batch receipts.
`GET /events/:id/proposals/:proposalId` returns an authorized own/current-manager receipt; bounded
own correlation reads also serialize with writes so lost responses are verified, not replayed.
Group/Event locks serialize submissions, approval, confirmation, role changes and removals.
Cancelling a player's last accepted Table registration deletes their pending proposals for that
Event in the same transaction. Leaving one of several Tables deletes only their pending game
proposals for the departed Table. Game-proposal lists omit accepted decisions before paging;
individual receipts remain available under their existing authorization.

Approval rechecks current management, proposer membership/seat, target, catalog and configuration,
then reuses the canonical atomic Event edit. Existing IDs/votes remain; no consent, ballot, seat,
result or rating is synthesized. Dates/locations retain their actual 20-option limits; no new game
limit is imposed. A canonical duplicate resolves to its existing option rather than adding another.
Rejection changes only the private request. Disabling a category stops new submissions, not review
of existing pending requests during planning. Outside PLANNING decisions freeze; pending requests
are neither automatically rejected nor confirmation blockers. Removed Tables retain private request
history but cannot receive approvals; Event/Group deletion cascades requests. Notices go to current
managers/the proposer; ordinary configuration notices occur only after canonical approval.

Both clients expose private-only opt-ins in the existing Event/Table editor, and category-local
proposal controls in Event dates/locations and Table games, not another top-level tab. Opening or
cancelling a picker writes nothing. Final date/time confirmation or final game/location selection
explicitly sends one private proposal, without an intermediate editor page. Add rows reuse each
platform's admin date/time, location and game chooser labels/icons. Date/time, location and game
proposal headers are distinct; pending rows omit the Pending label, retain appropriate clock/calendar/
location artwork or the catalog game cover, and keep accepted/rejected and local mutation feedback.
Native dialog generations/owner fences reject cancelled or detached callbacks. Existing failed-draft
recovery and uncertain receipt verification remain explicit; canonical options still require approval.
Managers see the authorized review queue; other participants see only their own proposals.
Disabled categories hide their entire proposal section in Event/Table detail on both clients,
including its header and empty state. Re-enabling the category exposes its retained history again;
this presentation rule does not delete requests or change server review authorization. Fixed
five-row source pages bound presentation (five unique choices for manager review), including
inside existing native lists. Picker input identity stays stable through debounced search and cache
updates, while list budgets and stale-callback fences reset without remounting that input. Game artwork
on authorized GET DTOs is enriched only after the authorization transaction, using the existing quota/
negative-cache policy outside transaction locks; failed images retain the semantic game icon. Failed unsent
local drafts remain reviewable; a changed explicit retry gets a fresh correlation rather than replaying
an old write. Current private single/correlated receipt reads verify uncertain outcomes without POST
replay. Existing immutable results, consent, ballots and canonical gameplay statistics remain untouched.

The existing scoped optimistic journal/Event FIFO owns transient intents and selective reconciliation;
only known canonical proposal bases enter central encrypted native MMKV. Verified management loss
clears manager-only pages, observers and review writers even when ordinary membership remains; own
proposals and unrelated/foreign caches survive. Restore alone never enables a review action. Source
failures remain observable, stale confirmations remain cancelable, and no proposal UI reads Group-member
attention. Assess authenticated web/native runtime acceptance with the
[verification requirements](verification-and-acceptance.md), separately from source/unit checks.

The game picker uses header search and shows collection-source chips only while search is open.
The shared ordering row is always available with name, BGG rank, BGG rating, duration, difficulty
and publication year. Ordering applies before paging the selected collection sources or catalog.
Search Back restores the default sources and empty text while keeping the selected order.

## Location time zones

In the location picker, focusing the address opens header search with matches below the field.
Back restores the map, form and previous verified selection. Choosing a match restores the form
with the new verified address.

The API uses the offline [geo-tz](https://github.com/evansiroky/node-geo-tz) geographic lookup on
server-verified coordinates; it does not infer offsets from longitude or the device clock.
Its boundaries originate from [timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder)
and OpenStreetMap contributors; see the upstream data licensing and
[OpenStreetMap attribution](https://www.openstreetmap.org/copyright). Existing MapTiler/OSM map
attribution remains visible. No additional geolocation provider or credentials are required.
Ambiguous/unavailable results fail visibly instead of inventing a zone. Event time zones are
mandatory derived metadata; private Groups without a venue retain local-clock timed-ban entry.
Old immutable instants are never reinterpreted, and legacy planning clocks change only through an
explicit edit. The time-zone change never migrates or deletes historical documents.

## Event chat and wall

The Event header opens one chat for managers, demonstrators and participants with an accepted or
waiting-list registration. Confirmed and finished assignments also grant access while the
event and parent group remain accessible. An open invitation or visibility of a public Event alone
does not grant social access. Event lists and details return the recipient's social capabilities
with the Event. Opening an Event from a cached list shows the chat button and Wall tab at first
render for the eligible viewer, using the freshest authorized Event data. Chat unread state is
fetched and updated independently. The API checks the audience on every operation.

The Wall is available for confirmed and finished Events. Admins and moderators publish posts with
text, photos or both. On mobile, both camera and library photos can be cropped before upload.
Text-only posts also work when photo storage is unavailable. The eligible audience can comment
and toggle one reaction per post. Comments from the same user on the same post are spaced by at
least two seconds. The send action becomes available again without closing the editor or waiting
for the comments list to refresh. Managers can remove posts. Photo requests verify current
membership and post visibility.
Compact chat bubbles show the username and time. Incoming messages align left beside a 24 px
avatar. Outgoing messages align right without an avatar. Posts and comments show roles under the
author name.
The chat read marker advances only through a visible message and owns its unread dot independently
of Event notices. Reading through the known latest message clears the dot during the write. The
receipt restores the dot if the server still has unread messages. On Android and iOS, the message
field and send button sit above the open keyboard and return to the bottom of the chat when it
closes. On the web, the drawer and its backdrop follow the visible viewport. The composer stays
in the drawer footer while its message list scrolls. The mobile post and comment sheets are
anchored to the bottom of the visible screen. The post's text and actions stay accessible while
its text field grows with the draft and scrolls internally for long posts. Cropping or cancelling a
photo from either source returns to the same draft. Draft photo removal controls sit slightly inside the
top-right corner of each thumbnail. Attachments scroll independently. In the comment sheet, the list scrolls above the fixed
reply field. Pending messages, posts and comments appear immediately, dimmed until confirmation.
A pending post shows local photo previews. Its actions stay disabled during publication. A reaction
updates the selected emoji and count immediately and disables actions on that post until the server
responds. Confirming a deletion hides the post immediately. Receipts update the owned Query cache
before background revalidation, and a failure rolls back only that change.

## Notification attention

See [Notifications](notifications.md) for current types, messages, icons and inbox destinations.

Event confirmation and final results are personalized per recipient. Finalized tables share a
single results notice per Event, with item-level attention for the recipient's tables. Access
loss and deletion keep recipient-owned informational notices while links fall back to an
authorized list. Event reminders are automatic and use the first confirmed assignment for that user.

- Bell alone retains its numerical unread count and `99+`; navigation retains accessible 8px
  numberless dots. All unread dots use stock HeroUI `danger`, never accent. Card/item dots remain
  inside their own layout, after the shrinkable title/name; precise dots stay outside voting actions.
  No novelty text label, attention border or pulse. Zero/unknown attention has no dot. Rendering,
  focus, navigation, elapsed visibility and voting never acknowledge Group/Event/Table attention.
  The obsolete presentation high-water store is removed;
  source change metadata, namespaced identities and acknowledgement cutoffs remain unchanged.
  All counts come from complete recipient-scoped aggregates, not loaded inbox pages.
- Pending business decisions are separate from unread state. Pending Group and Table invitations
  remain actionable after an explicit notification read. A response reads its matching notice.
  An outgoing Group request
  retains its waiting clock. Group admins get an owner-only complete pending
  REQUEST count excluding active bans; it drives a request-review glyph beside their status and
  on Members, never a numeric unread badge. Other viewers, including unrelated moderators, receive
  no request count. This is derived read metadata, not persisted Group state or a new permission.
  Event reply attention derives from complete own Table invitations; Table reply requires its
  actual canRespond capability, PENDING INVITATION and open cutoff. There is no Event membership
  and no new organizer approval of Table SELF registrations. Details retain existing authorized,
  version-guarded decisions; card help neither navigates nor submits/reads anything.
- Canonical item identities determine attention ownership. An Event date highlights its Event
  without marking sibling Tables. Table edits and participation mark their Table, the Event card
  and its Tables tab, and Scheduled when eligible. An Event's Group receives no inherited dot.
  A notice with genuine points in multiple entities contributes once per owner. Top tabs also
  signal unread rows inside their authorized category, including
  off-page rows: Registered/Available, Private/Public/discoverable approved Groups, and a Group's
  actual Event cards. An Event notice about a newly added Table highlights
  that card in the Event's Tables tab and remains owned by the Event. Overview combines generic/direct information and its
  own precise points, never Members points. Tab scopes are count-only, not bulk-read targets; known
  read effects reconcile their active and inactive caches immediately and preserve unrelated scopes.
  Category dots survive an in-panel filter that hides an unread row. Retired/removed
  resources stay inbox history without disclosing inaccessible ancestry.
- Event edits persist separate notices for Date/Time, Place, planning mode, player preference,
  proposal settings and added or removed Tables. Item identities include resource
  kind, resource UUID, field and option: equal Group/Event/Table UUIDs cannot collide. Table edits
  persist their own kinds and exact game points. Table invitation acceptance and booking share a
  participant point. Retired generic Event updates remain stored and are excluded from readers.
  Proposal notifications distinguish games, dates and places and preserve the source identity across
  grouped pending rows. An accepted proposal uses the canonical ballot point and replaces the
  option-added notice for its authors. See the [proposal notice matrix](notifications.md#proposals).
- Group membership requests identify the requester and the Members section. Members-tab and member-row
  dots are passive and independent of request-review controls. A membership approval links to Details.
  A membership rejection stays in the global inbox. Moderation queue notices use their own header
  and card counts. An exclusion can keep the Groups tab marked when that Group disappears from the
  user's lists. Pending membership, discovery and moderation alone never grant
  member-point access. Departed/excluded members retarget to existing Group Overview, not missing rows;
  canonical item identity wins over stale historical section metadata.
- Group/Event/Table detail cards expose one compact warning-colored bell popover at the right of their title
  band, replacing the below-tab Alert. Its warning tone stays constant; an 8px danger dot remains
  inside the trigger bounds when the resource has unread changes. The Event popover includes edits
  to its Tables. Table invitations and booking activity appear in the Table popover. Opening a
  popover reads nothing. Its minimum size grows
  naturally with content; only exhausted viewport/safe-area space introduces vertical scrolling.
  Rows remain source-paged and virtualized, and reentry reveals a bounded window of cached pages.
  A danger-soft CheckCheck action, matching the Notifications page, beside the popover title explicitly reads all informational changes
  from the captured resource snapshot, including unloaded pages. Item/vote controls retain passive
  dots. Table invitations can be explicitly read without changing their guarded response state.
  The ordinary page/tab dot scopes remain independent.
- Source supersession preserves the complete inbox history while exposing older duplicates as read.
  Duplicates use recipient, actual notification kind and canonical point identity; different dates,
  options, members and owners remain independent. Generic history without proven point identity is
  retained according to source visibility. Retired kinds are excluded before paging and counting
  while their stored records are retained. Event-state notices share a family and are checked against the current
  Event status and persisted planning situation, so a superseded ready/blocked state is not shown as
  current. A newer already-read notice also supersedes older copies; deleting its inbox row does not
  resurrect them. Only superseded points are retired: other points of that row can stay unread.
- A card or notification link navigates without reading resource/item attention. Container entry,
  rendering, focus, scrolling and visibility duration read nothing. Inbox/push links locate the
  correct tab/first unread point; removed options lead to their existing section. The information popover works
  for planning and authorized information sections without requiring an impossible vote.
- A successful YES/IF_NEEDED/NO vote never acknowledges notification information, in the API or
  optimistic client projection. The explicit resource read captures informational references, exact revisions/effective change
  times and cutoff across all source pages of that resource. Later arrivals, retargeted revisions
  and unrelated items/entities survive; tab-specific reads retain their narrower selection. Multi-point union effects are
  reconciled once, never summed in a way that double-subtracts bell counts. Brief descriptions use
  persisted kinds/canonical points and current authorized labels; missing historical before/after
  values or deleted names are not reconstructed from translated prose. Successful invitation decisions
  acknowledge that resource's invitation through the captured cutoff without inventing consent.
  Known source read effects update active and inactive navigation/card/bell caches before transport;
  a known decision ACK commits them without waiting for canonical detail refresh. Failures roll back
  only their own effects; unknown outcomes require verification. Later notices and retargeted
  revisions survive old reads. Container entry waits for its scope metadata, never cancelling
  unread-member discovery through an older cached parent count.
- One notice affecting multiple points stays unread until all its points are acknowledged. Reading
  an entity's last point immediately clears its related container/navigation dot, even if another
  affected entity still has unread points. Unrelated points and the bell's single unread notice remain.
  Explicit informational Mark as read/Mark all as read skip actionable pending Table invitations.
  These actions grant no consent and change no votes. Existing explicit confirmed deletion keeps its
  separate policy; pending invitation and missing-vote states remain independently visible.
- Contacts has Connections / Requests / Search. Follows and accepted friendship notices belong to
  Connections. Incoming friend requests belong to Requests. Their dots appear beside the affected
  person and clear on explicit inbox reads. Opening the linked tab leaves the notice unread.
  Repeated existing follows emit no duplicate notice.
- Counter batches contain at most 50 unique resource targets. Cache-only navigation observers reuse
  the bell watcher: no per-card notification polling or inbox scans. No notification visibility or
  dwell timers remain. Cutoff boundary timers expire only cutoff-bound
  enrollment/departure affordances, never pending invitation responses or Planning management. Owned optimistic reads/deletions coordinate actual owner cards/tabs and bell,
  preserve disjoint writes and roll back selectively. Unknown write
  outcomes require source verification, never automatic write retries; session changes cancel old
  work. Read failures remain observable without user-action toasts. The Alert query reuses the bell
  watcher rather than polling each mounted Alert.

## Exact agreement

A/B/C is evaluated per table, against one common event date/time and location:

1. **A:** seated accepted players have full agreement; do not consult waiters.
2. **B:** seated players reach the date/location minimum but disagree on game; wait for votes or
   administrator edits. Do not replace them merely to obtain another game.
3. **C:** seated players lack date/location agreement; consider accepted waiters in priority order,
   stopping at the earliest prefix enabling full agreement in Assisted mode. Preserve higher-priority eligible
   players, capacity and pending reservations; displaced users remain waiting.

The same eligible people must support every voting dimension with YES/IF_NEEDED. Unchanged
singletons rely on the accepted registration for compatibility without a recorded preference.
Replacing the only date/time or venue in a standalone/PRIVATE Group Event opens a fresh vote for
that choice. Replacing the only game opens a fresh vote for that Table, including PUBLIC Group
Events. Public date/time, venue and table start remain fixed while registrations exist; a changed
game's duration must fit the event and remain compatible with the other bookings. Existing
registrations and unaffected ballots survive the edit. A seated player's NO or missing vote on a
changed singleton blocks agreement for the Event (date/venue) or Table (game), even in Assisted
mode. Voting NO leaves the player registered. Event planning settings determine the objective
before YES preferences; see [Event planning settings](#event-planning-settings-and-seat-order).
One person across multiple tables counts once, with original option order as the final tie-break. Only considered players' votes count. Bounded exact search fails closed
with `AGREEMENT_COMPLEXITY_LIMIT`, never with an approximate fabricated agreement. Confirmation
rechecks authoritative inputs transactionally. Administrator notifications use semantic deduplication;
there are no repeated identical notifications or player reminders to change votes.

Game rows keep BoardGameGeek information on the lower-right corner of the cover even when the
vote summary is closed. The same badge is available on the selected game's cover in final Results.

## Results, lists and transport

- Confirm/reopen-planning dialog actions have semantic icons. In confirmed Events the administrator's
  icon-only Finalize event action lives in the app header, top right. It requires saved results for
  every included frozen Table; excluded Tables never require results. Registration lives only in the
  included confirmed Table's detail header and remains administrator-only. Reopen planning stays a
  bottom-right, secondary icon-only FAB. Capabilities, busy/version guards and exact cutoffs remain.
- An included confirmed Table shows a schedule card immediately below Settings, also retained in
  terminated history. Date/time comes from its frozen confirmation snapshot, formatted readably in
  the Event venue's time zone; duration belongs only to the selected game, never the longest proposal
  or an invented zero. Missing duration stays Unknown; missing cached zone stays a partial skeleton
  until the existing Event query resolves. Only PUBLIC Tables with an assigned demonstrator show the
  usual grouped avatar/name user item. Planning and excluded Tables have no finalized schedule card.
- Table detail separates existing seats/waiting UI into Participants. Planning has Details /
  Participants; confirmed and terminated add one Results / Risultati tab, not a separate Ranking.
  The same roster reader stays mounted across Details/Participants; hidden UI never advances paging.
  Exact invitation-attention links start on Participants without accepting or reading invitations.
  Shared final access exposes Details/Results only, with no private roster or GROUP ranking scope.
  Confirmed and terminated Results share the same accordion row and identify the frozen game when known.
  Confirmed rows show avatar, one @username/known fallback and Score ND without a position badge.
  Expanding an account row shows its current game rating for GLOBAL and the authorized GROUP scope,
  with any provisional indicator and without before/after or delta. Terminated rows preserve
  immutable classified order, shared ties, bottom-right position badges, unranked ND
  and exact far-right scores. The podium uses a warning trophy, an accent medal and a default
  medal in order. Other ranked positions use #n. Each account player's row expands to show recorded
  before → after and delta, with semantic direction icons. GLOBAL uses a Globe/accent glyph. Authorized GROUP uses
  UsersRound/success and is absent for personal/shared-final access. Guest rows show physical results.
  Disabled/all-ND/fewer-than-two-finisher outcomes say Ranking not updated; genuinely missing history
  says Historical ranking unavailable. Current authenticated source paging uses genuine frozen-player
  snapshots/statistics; pending players and management-only actors never gain seats. Cache identity
  includes API/user/Event/Table/game and the canonical frozen roster; changed-game/roster responses
  cannot populate another snapshot and retry invalidates only owned Table metadata. Existing cache-
  first navigation, native 8/6/7 rendering, progressive web pages and owner/stale-callback guards remain.
- Planning Table deletion uses the trash action itself for unavailable-action explanations, including
  last-Table, unverified metadata, busy and uncertain-save blockers, without triggering a write.
  The action is absent after confirmation/termination. The last active Table cannot be deleted
  independently; whole-Event deletion retains its separate explicit confirmation and cascade scope.
- Result registration opens one Table editor titled Register result / Registra Risultato. Save result
  persists provisional `resultDraft` scores on that Table, with the complete frozen roster, exact
  decimals/ND, lower-wins and tie-break validation. Only the Event administrator can read/write these
  provisional scores; they never populate immutable `results`, ratings, statistics, activities or
  finalization notifications. Saves remain editable and survive navigation/restart. Event version
  checks serialize saves against concurrent saves, replanning and finalization; stale editors must
  reopen and explicitly review the current roster. Table reads expose their parent Event epoch;
  editors never combine a Table snapshot from one confirmation with another Event version.
  The finalization dialog captures API/user/Event identity and version when opened; changed data
  requires a new explicit review/confirmation. Duplicate submissions and uncertain-outcome replay
  remain blocked without trapping navigation. A new confirmation discards previous provisional
  scores, including those on newly excluded Tables. No server Event planning drafts are introduced.
  Table-detail registration is absent for excluded, planning and terminated Tables and non-admins;
  direct requests enforce the same authorization. Finalization reads saved scores on the server,
  not a client-supplied whole-event score bundle, and commits all included Tables atomically.
  Finalization and its confirmation share a terminal-state icon. Back belongs only to the app header
  (and native hardware Back). Score inputs use localized placeholders. Web rows open a score popover
  with a local draft. Native uses a content-sized score sheet with interactive keyboard adjustment,
  input reveal above the keyboard and position restoration on blur. The top safe-area inset bounds
  expansion.
- Finalization is one atomic operation over every included table's complete frozen roster. Exact
  signed decimal scores, ND, lower-wins and explicit tie-break ordering retain their existing
  semantics. Results/profiles and immutable GLOBAL/GROUP deltas are available on table detail.
- Each enabled physical table with at least two finishers updates GLOBAL and, when grouped, GROUP
  from that outcome's pre-rating snapshots. An all-ND/fewer-than-two-finishers table changes no
  ratings, games played, wins or withdrawals. Group initialization, provisional state and OpenSkill
  uncertainty remain as specified in the rating engine; no historical backfill occurs.
- Personal tables expose explicit invitations and relevant table participation. CONFIRMED/TERMINATED
  Tables without a frozen confirmation snapshot are excluded at source before cursors/limits and
  suppressed from old personal-list caches. Their records remain in the parent Event's paged list
  and detail; reopening planning restores ordinary planning visibility. Legacy API Past/Future
  parameters use the chosen local day; unchosen dates appear in both, while current main-list sections use state.
- Search/role/state filters run before pagination. Lists, rosters, seats, game selection and group
  ranking selection do not download all records. Native uses virtualized lists and safe-area-aware
  controls. Cached usable fields remain visible while missing detail fields load.
- DTOs: [Groups](../packages/schemas/src/groups/dto/groupRecords.ts) and
  [Events/Tables](../packages/schemas/src/events/dto/eventRecords.ts). New controllers use
  [record-http](../apps/api/src/app/lib/community/record-http.ts) and
  [record-services](../apps/api/src/app/lib/community/record-services.ts): fresh authorization,
  shared Mongo sessions, retry-safe JSON, strict cursors/query fields and notification dispatch only
  after commit. Authenticated responses are private/no-store.
- TanStack Query owns remote data with API/user/resource-scoped keys, fresh tokens per request,
  cancellation and selective rollback that preserves newer versions/profile fields. Zustand owns
  only transient unsaved selections. Platform UI/navigation/auth/permissions remain app-owned.
  Shared startup orchestration prioritizes Tables/Groups/Events/Profile with three workers; mobile
  splash waits only for these four or its original five-second budget. Other first-page reads warm
  sequentially after release: favorites, BGG account/linked collection, bell/inbox, social lists and
  suggestions, then up to two linked Events' details/Tables and two listed Groups' permitted
  members/Events. Screen query factories own the keys; inbox readiness includes its active locale
  and 20-item page, never the three-item bell or another actor/locale. Web uses the same plan without
  a splash; routing does not cancel a started queue, and a slow priority read cannot starve background
  work beyond five seconds. Logout/session changes clear private cache and stop queued reads.
  Search terms, further pages, privileged/retired endpoints, geocoding and provider syncs are not
  speculative warmup work; no full-catalog/database download or extra polling is introduced.
- EN/IT source and compiled Lingui catalogs are committed together; native runtime IDs are preserved
  explicitly without adding a mobile Babel configuration.

## Optimistic writes and reconciliation

- One user operation owns its complete optimistic package across existing API/actor-scoped caches.
  A rejected operation removes only its projections; independent pending or acknowledged operations,
  newer entity/registration/membership versions and unrelated profile fields survive. Query remains
  the server-data owner; the transient operation journal is neither a persisted cache nor Zustand data.
- Contacts lock the target user, favorites their selected/canonical identity, and Groups/Events their
  incompatible versioned writes. Explicit queues project intent immediately and serialize dependent
  dispatch; unrelated Groups, people and notification rows stay usable. Inbox mark-all conflicts with
  row writes; independent row operations reconcile the shared unread counter selectively. Both clients
  confirm single-notification deletion and expose confirmed whole-inbox deletion at the far right of
  the application header. Whole-inbox deletion clears all owned cached pages, cursors and bell counts
  immediately, including other cached locales; the API deletes only the authenticated recipient's
  notifications, including unloaded pages, never other recipients' actor history or push subscriptions.
  Rejection restores owned projections; uncertain responses require readback, not an automatic retry.
  Destructive consent does not transfer between accounts or sessions. BGG writes share the account
  lock. Navigation and local form choices do not wait for HTTP.
- After local validation, explicit actions stage intent/feedback and close their existing dialog or
  return from their editor immediately. Known recipients and enrollment intent may appear in existing
  rows, but do not create canonical invitations, consent, accepted membership, positions or permissions.
  Guaranteed seating, verified provider identity, Event confirmation and immutable results still require
  server acknowledgement. Issued invite credentials and OS permission grants cannot be predicted.
  Registration receipts expose the committed parent Event epoch without storing that transport field
  on registrations; complete capabilities/agreement still require authorized metadata reads.
- Ordinary invalidation/refetch runs in the background and cannot turn a committed write into a failed
  write. Projections and partial acknowledgements preserve the cache's original age and invalidation;
  cancelling a GET must not restore an obsolete fresh flag. Pre-acknowledgement reads are cancelled
  once at the receipt, not again when later metadata recovery finishes: post-receipt roster/list
  refreshes must survive. Table detail seeds use authoritative list snapshots and retain their
  invalidation instead of absorbing an optimistic overlay or reviving stale invitations.
  Where a receipt omits a required version or permission, only that resource remains locked during
  authoritative detail recovery; the acknowledged form can close. A failed recovery retains committed
  participation instead of restoring the pre-write state.
- The existing notification poll reconciles newly received changes into related active Contacts,
  Group and Event/Table queries inside the owning API/user scope; inactive queries are only marked
  stale. An empty inbox establishes a baseline too. Every new kind in the bounded first page counts;
  if its previous watermark fell beyond that page, refresh active affected domains conservatively
  without scanning older pages. Read/delete changes and older rows do not masquerade as remote writes.
  No independent polling is added to domain lists.
- Transport errors, timeouts and 5xx responses are not proof of rejection. Materialized owned caches
  are read back without retrying the write; failed verification keeps the affected resource locked
  until a subsequent authorized read. A cancelled SDK fetch resolving with optimistic cache data is
  not a server receipt. A write 403/404 alone does not prove lost read access; fresh read denials
  revoke private cached access and dependent writers. Logout/session changes abort operations and
  clear private data before another actor can reuse them.
- Readback is not a durable idempotency protocol and cannot rule out a remote commit still in progress.
  Event/Group creation accepts an optional creation-only UUID `clientRequestId` for correlation, never
  resource identity or an automatic retry key. Permissionless local drafts stay in MutationCache,
  outside canonical API pages; authorized receipts/reads deduplicate by resource ID/correlation.
  Definite rejection retains input for explicit recovery; uncertain creations never automatically retry.
  A strictly newer authorized canonical epoch fences an old version-guarded edit/review/finalization:
  it does not claim that write succeeded or failed. A reopened editor then uses canonical data instead
  of replaying uncertain structural Table writes. Already-open drafts remain pinned; changed frozen
  Table result drafts require explicit review at one current Event version before atomic submission.
- Parent dependencies cancel grouped creations without acquiring Group-wide locks. Creation verifies
  current creator access before dispatch. Deletion acknowledgement or a fresh parent read denial
  retires dependent pending intent and aborts queued dispatch; a write denial alone cannot revoke it.
  Known invitation receipts outside loaded roster pages remain visible until authorized paging hands
  them off; later target mutations and current complete pending reads supersede stale receipts.
- Server atomicity is separate from client rollback. Unified domain writes keep their existing
  transactions. Contact-snapshot replacement, including an empty snapshot, now holds the mirrored
  actor lock and replaces all links in one transaction; inbox mark-all-read is transactional too.
  BGG retains its existing valid staged workflow and atomic snapshot publication, not a transaction
  held open across external provider requests. No live migration, reset or backfill is performed.

### Contacts navigation and change alerts

Contacts navigation is Connections / Requests / Search. Search initially shows consented synchronized BGO
contacts, followed on mobile by local unregistered contacts. It preserves permission and synchronization
feedback, paging and sharing invites from the address book. Web uses only the synchronized BGO contacts.
Focusing the input activates header search. With at least four characters, the directory matches names,
surnames, email addresses and usernames, including a leading @. The results are paginated across all
eligible BGO users under the existing block rules. Both lists exclude friends, followers, followed
users and profiles with an incoming or outgoing pending friend request before pagination. The Search
view also applies known cached relationships while changes reconcile. Back restores the address book
and clears the query.
Each tab has a section guide card covering the connection or request legend or the combined search and
address book behavior.
Registered-user rows show the real @username below the display name in every Contacts section.
Unregistered address-book rows have no invented handle. Contacts derives attention from its loaded actor
rows without inventing a server read subsection.
Event/Group/Table change alerts wrap to the available width and grow with their loaded content; explicit
More changes paging and protected invitation reads remain unchanged.
