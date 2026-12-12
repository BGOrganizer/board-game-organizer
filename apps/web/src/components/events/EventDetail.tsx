"use client";
import { notificationItemId } from "@board-game-organizer/schemas";
import {
  canManageEvent,
  communityAccessDenied,
  eventItemTargets,
  useEventRecord,
  useEventRecordActions,
  useEventSocialAccess,
  useNotificationChanges,
  useRecordTables,
} from "@board-game-organizer/shared";
import { Button, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeft, CalendarCheck, Check, MessageCircle, Pencil, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { floatingActionContentStyle } from "@/components/common/layout/floatingActionStyles";
import { HeaderActions } from "@/components/common/layout/HeaderActions";
import {
  HEADER_ICON_CLASS,
  headerButtonProps,
  headerControlClassName,
} from "@/components/common/layout/headerStyles";
import { ContactConfirmDialog } from "@/components/common/ui/ContactConfirmDialog";
import { FloatingActions } from "@/components/common/ui/FloatingActions";
import { HelpPopover } from "@/components/common/ui/HelpPopover";
import { NotificationUnreadDot } from "@/components/common/ui/NotificationUnreadDot";
import { NotificationAttentionScope } from "@/components/notifications/NotificationAttentionScope";
import { NotificationChangesPopover } from "@/components/notifications/NotificationChangesPopover";
import { NotificationItem } from "@/components/notifications/NotificationItem";
import { NotificationTabBadge } from "@/components/notifications/NotificationTabBadge";
import { useCommunityApi } from "@/lib/useCommunityApi";
import { useTableTitle } from "@/lib/useTableTitle";

import { EventDeleteAction } from "./EventDeleteAction";
import { EventDetailView } from "./EventDetailView";
import { EventFinalizeAction } from "./EventFinalizeAction";
import { EventGroupLink } from "./EventGroupLink";
import { EventOverview } from "./EventOverview";
import { EventParticipants } from "./EventParticipants";
import { EventProposalSection } from "./EventProposalSection";
import { EventTables } from "./EventTables";
import { EventChatDrawer } from "./social/EventChatDrawer";
import { EventWall } from "./social/EventWall";
export function EventDetail({
  eventId,
  fromGroup,
  initialTab = "details",
}: {
  eventId: string;
  fromGroup?: string;
  initialTab?: "details" | "tables";
}) {
  const { t, i18n } = useLingui(),
    o = useCommunityApi(),
    q = useEventRecord(o, eventId),
    a = useEventRecordActions(o, eventId),
    tables = useRecordTables(o, eventId),
    [confirm, setConfirm] = useState<"confirm" | "replan" | null>(null),
    [error, setError] = useState(false),
    event = communityAccessDenied(q.error) ? undefined : q.data;
  const { getTableTitle, numberedTableTitle } = useTableTitle();
  const [requestedTab, setTab] = useState<string>(initialTab);
  const [tableSearchActive, setTableSearchActive] = useState(false);
  const transitionVersion = useRef<number | null>(null);
  const chatTrigger = useRef<HTMLButtonElement>(null);
  const chatOwner = JSON.stringify([o.apiUrl, o.userId, eventId]);
  const [openChatOwner, setOpenChatOwner] = useState<string>();
  const socialEligible =
    Boolean(event) && !event?.readOnly && !event?.personalAccessOnly && !event?.sharedResultsOnly;
  const social = useEventSocialAccess(
    { ...o, enabled: o.enabled !== false && socialEligible },
    eventId,
  );
  const firstPaintAccess = event?.socialAccess;
  const socialAccess =
    socialEligible && !communityAccessDenied(social.error)
      ? firstPaintAccess && (!social.data || q.dataUpdatedAt > social.dataUpdatedAt)
        ? { ...firstPaintAccess, unreadChat: social.data?.unreadChat === true }
        : social.data
      : undefined;
  const wallAccess =
    event?.status !== "PLANNING" && socialAccess?.canReadWall ? socialAccess : undefined;
  const chatOpen = Boolean(socialAccess?.canChat && openChatOwner === chatOwner);
  const tab =
    (event?.sharedResultsOnly || event?.personalAccessOnly) && requestedTab === "participants"
      ? "details"
      : requestedTab;
  const changes = useNotificationChanges(
    {
      ...o,
      locale: i18n.locale.startsWith("it") ? "it" : "en",
      enabled:
        o.enabled !== false &&
        Boolean(event) &&
        !event?.readOnly &&
        !event?.personalAccessOnly &&
        !event?.sharedResultsOnly,
    },
    {
      kind: "event",
      id: eventId,
      tab: "all",
    },
  );
  const confirmationBlocked =
    a.busy || q.isPlaceholderData || !event?.canConfirm || event?.agreement?.agreed !== true;
  const confirmationHint = a.busy
    ? t`An event action is in progress.`
    : q.isPlaceholderData
      ? t`Event details are still loading.`
      : t`No complete agreement yet. Check participation and votes for the date, location and game.`;
  const back = (
    <Link
      href={event && fromGroup === event.groupId ? `/groups/${event.groupId}` : "/events"}
      aria-label={t`Back`}
      className={headerControlClassName}
    >
      <ArrowLeft className={HEADER_ICON_CLASS} aria-hidden />
    </Link>
  );
  if (!event)
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <HeaderActions back={back} />
        {q.isPending ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : (
          <div role="alert">
            <p className="text-danger">{t`Could not load event`}</p>
            <Button onPress={() => void q.refetch()}>{t`Try again`}</Button>
          </div>
        )}
      </div>
    );
  const namedVotes =
    !q.isPlaceholderData &&
    !event.readOnly &&
    (event.canManage === true || event.myRegistrations.some((row) => row.status === "ACCEPTED"))
      ? event.voteVoters
      : undefined;
  const hasFloatingActions =
    (canManageEvent(event, o.userId) && event.status === "CONFIRMED" && event.canReplan) ||
    (tab === "details" && event.status === "PLANNING" && event.canEdit);
  const transition = (action: "confirm" | "replan") => {
    if (
      a.busy ||
      q.isPlaceholderData ||
      transitionVersion.current !== event.version ||
      !canManageEvent(event, o.userId) ||
      (action === "confirm" && confirmationBlocked) ||
      (action === "replan" && !event.canReplan)
    ) {
      setError(true);
      return;
    }
    setError(false);
    a.transition.mutate({ action, version: transitionVersion.current });
    setConfirm(null);
  };
  return (
    <NotificationAttentionScope
      options={o}
      targets={
        event.readOnly
          ? []
          : [
              { kind: "event", id: event.id },
              ...eventItemTargets(event),
              ...(communityAccessDenied(tables.error) ? [] : tables.items).flatMap((row) => [
                { kind: "table" as const, id: row.id },
                { kind: "item" as const, id: notificationItemId(event.id, "table", row.id) },
              ]),
            ]
      }
    >
      <div
        className="mx-auto max-w-4xl space-y-4"
        style={hasFloatingActions ? floatingActionContentStyle : undefined}
      >
        {!tableSearchActive ? (
          <HeaderActions back={back}>
            {!event.readOnly && canManageEvent(event, o.userId) && event.status === "PLANNING" ? (
              <div className="flex items-center gap-1">
                {confirmationBlocked ? (
                  <HelpPopover
                    label={t`Confirm event`}
                    title={t`Confirm event`}
                    icon={Check}
                    triggerVariant="primary"
                    triggerClassName="opacity-60"
                  >
                    <div className="space-y-2">
                      <p>{confirmationHint}</p>
                      {event.agreement?.reasons.map((reason) => {
                        const table = tables.items.find((row) => row.id === reason.tableId);
                        return (
                          <p key={reason.tableId}>
                            {table ? getTableTitle(table) : numberedTableTitle()}:{" "}
                            {reason.code === "PENDING_RESERVATIONS"
                              ? t`Pending invitations still reserve places.`
                              : reason.code === "GAME_DISAGREEMENT"
                                ? t`Seated players agree on date and location but not game. Change votes or edit the games; waiting players cannot replace them for this reason.`
                                : t`No compatible accepted players for this table.`}
                          </p>
                        );
                      })}
                    </div>
                  </HelpPopover>
                ) : (
                  <Button
                    {...headerButtonProps}
                    variant="primary"
                    aria-label={t`Confirm event`}
                    onPress={() => {
                      setError(false);
                      transitionVersion.current = event.version;
                      setConfirm("confirm");
                    }}
                  >
                    <Check className={HEADER_ICON_CLASS} aria-hidden />
                  </Button>
                )}
                <EventDeleteAction event={event} disabled={q.isPlaceholderData} />
              </div>
            ) : null}
            {!event.readOnly && canManageEvent(event, o.userId) && event.status === "CONFIRMED" ? (
              <EventFinalizeAction event={event} disabled={q.isPlaceholderData} />
            ) : null}
          </HeaderActions>
        ) : null}
        <EventDetailView
          event={event}
          selectedKey={tab}
          tableSearchActive={tableSearchActive}
          onSelectionChange={setTab}
          titleAction={
            !event.readOnly && !event.personalAccessOnly && !event.sharedResultsOnly ? (
              <span className="flex items-center gap-1">
                {socialAccess?.canChat ? (
                  <Button
                    ref={chatTrigger}
                    {...headerButtonProps}
                    variant="ghost"
                    className="relative min-h-11 min-w-11"
                    aria-label={
                      socialAccess.unreadChat ? t`Event chat, unread messages` : t`Event chat`
                    }
                    aria-haspopup="dialog"
                    aria-expanded={chatOpen}
                    onPress={() => setOpenChatOwner(chatOwner)}
                  >
                    <MessageCircle className={HEADER_ICON_CLASS} aria-hidden />
                    <span className="pointer-events-none absolute right-1 top-1">
                      <NotificationUnreadDot active={socialAccess.unreadChat} />
                    </span>
                  </Button>
                ) : null}
                <NotificationChangesPopover model={changes} />
              </span>
            ) : undefined
          }
          wall={
            wallAccess ? (
              <EventWall key={chatOwner} options={o} eventId={eventId} access={wallAccess} />
            ) : undefined
          }
          detailsBadge={
            <NotificationTabBadge
              target={{ kind: "event", id: eventId }}
              count={changes.tabCounts.details}
            />
          }
          participantsBadge={
            <NotificationTabBadge
              target={{ kind: "event", id: eventId }}
              count={changes.tabCounts.participants}
            />
          }
          tablesBadge={
            <NotificationTabBadge
              target={{ kind: "event", id: eventId }}
              count={changes.tabCounts.tables}
            />
          }
          details={
            <EventOverview
              event={event}
              namedVotes={namedVotes}
              busy={a.blocking || q.isPlaceholderData}
              onVote={(kind, optionId, vote) => a.vote.mutate({ kind, optionId, vote })}
              dateProposals={
                <EventProposalSection event={event} kind="date" disabled={q.isPlaceholderData} />
              }
              locationProposals={
                <EventProposalSection
                  event={event}
                  kind="location"
                  disabled={q.isPlaceholderData}
                />
              }
              group={
                event.groupId && fromGroup !== event.groupId ? (
                  <EventGroupLink groupId={event.groupId} name={event.groupName} />
                ) : null
              }
            />
          }
          participants={
            event.readOnly ? (
              <p className="text-muted">{t`Public event. Group membership is not required to participate.`}</p>
            ) : (
              <EventParticipants event={event} actions={a} disabled={q.isPlaceholderData} />
            )
          }
          tables={
            <EventTables
              query={tables}
              onSearchActiveChange={setTableSearchActive}
              header={
                <NotificationItem itemId={notificationItemId(event.id, "tables")} showDot={false} />
              }
            />
          }
        />
        {chatOpen ? (
          <EventChatDrawer
            key={chatOwner}
            options={o}
            eventId={eventId}
            title={event.name}
            onClose={() => {
              setOpenChatOwner(undefined);
              requestAnimationFrame(() => chatTrigger.current?.focus());
            }}
          />
        ) : null}
        {canManageEvent(event, o.userId) && event.status === "CONFIRMED" && event.canReplan ? (
          <FloatingActions
            label={t`Reopen planning`}
            variant="secondary"
            isDisabled={a.busy || q.isPlaceholderData}
            onPress={() => {
              setError(false);
              transitionVersion.current = event.version;
              setConfirm("replan");
            }}
          >
            <RotateCcw className="size-5" aria-hidden />
          </FloatingActions>
        ) : null}
        {tab === "details" && event.status === "PLANNING" && event.canEdit ? (
          <FloatingActions
            href={`/events/${event.id}/edit${fromGroup === event.groupId ? `?fromGroup=${encodeURIComponent(fromGroup)}` : ""}`}
            label={t`Edit event`}
            isDisabled={a.busy || q.isPlaceholderData}
          >
            <Pencil className="size-5" aria-hidden />
          </FloatingActions>
        ) : null}
        {confirm ? (
          <ContactConfirmDialog
            title={confirm === "confirm" ? t`Confirm event` : t`Reopen planning`}
            description={
              confirm === "confirm"
                ? t`Only agreed tables and accepted players are frozen. Other tables and invitations are retained but excluded.`
                : t`Votes, invitations and waiting priorities are retained. The booking cutoff is not extended. Confirming again discards saved provisional scores.`
            }
            busy={a.busy}
            onCancel={() => setConfirm(null)}
            actions={[
              {
                label: t`Confirm`,
                variant: "primary",
                icon:
                  confirm === "confirm" ? (
                    <CalendarCheck className="size-4" aria-hidden />
                  ) : (
                    <RotateCcw className="size-4" aria-hidden />
                  ),
                onPress: () => void transition(confirm),
              },
            ]}
          >
            {error ? (
              <p
                role="alert"
                className="text-danger"
              >{t`Could not change event state. Refresh and try again.`}</p>
            ) : null}
          </ContactConfirmDialog>
        ) : null}
      </div>
    </NotificationAttentionScope>
  );
}
