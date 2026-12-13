"use client";

import type { NotificationAttentionTarget } from "@board-game-organizer/schemas";
import type { ClientGroupRecord } from "@board-game-organizer/shared";
import { useNotificationAttentionContext } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react/macro";
import { CalendarDays, UsersRound } from "lucide-react";
import { ClientRecordBadge } from "@/components/common/ui/ClientRecordBadge";
import {
  type CardNavigation,
  LinkedListCardLayout,
} from "@/components/common/ui/LinkedListCardLayout";
import { ListCardBody } from "@/components/common/ui/ListCardBody";
import { GroupArtwork } from "./GroupArtwork";
import { GroupCardIndicators } from "./GroupCardIndicators";

export function GroupCardView({
  group,
  href = `/groups/${group.id}`,
  attentionTarget,
  renderNavigation,
}: {
  group: ClientGroupRecord;
  href?: string;
  attentionTarget?: NotificationAttentionTarget;
  renderNavigation: CardNavigation;
}) {
  const { t, i18n } = useLingui();
  const attention = useNotificationAttentionContext();
  const local = group.optimistic;
  const failed = local?.phase === "failed";
  const awaiting = group.pending || Boolean(local && local.phase !== "failed");
  const count = local
    ? undefined
    : attention?.get(attentionTarget ?? { kind: "group", id: group.id })?.count;
  const target = local
    ? local.phase === "failed"
      ? `/groups/new?draftId=${encodeURIComponent(local.draftId)}`
      : "/groups"
    : href;
  const events = group.canViewEvents && group.eventCount !== null;
  return (
    <LinkedListCardLayout
      renderNavigation={renderNavigation}
      heading={
        <ListCardBody
          title={group.name}
          titleIcon={<UsersRound className="size-4 shrink-0 text-muted" aria-hidden />}
          titleAccessory={failed ? <ClientRecordBadge phase="failed" iconOnly /> : undefined}
          unread={Boolean(count)}
        />
      }
      href={target}
      notificationCount={count}
      artworkLayout="cover"
      artwork={<GroupArtwork group={group} status="none" presentation="cover" />}
      leadingActions={<GroupCardIndicators group={group} />}
      label={`${failed ? t`Not saved. Edit draft` : t`Open group`}: ${group.name}`}
      pending={awaiting}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted">
        <span className="inline-flex min-w-0 max-w-full items-start gap-1">
          <UsersRound className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            {i18n._({
              id: "group.card.members",
              message: "{count, plural, one {# Member} other {# Members}}",
              values: { count: group.memberCount },
            })}
          </span>
        </span>
        {events ? (
          <>
            <span aria-hidden>·</span>
            <span className="inline-flex min-w-0 max-w-full items-start gap-1">
              <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                {i18n._({
                  id: "group.card.events",
                  message: "{count, plural, one {# Event} other {# Events}}",
                  values: { count: group.eventCount },
                })}
              </span>
            </span>
          </>
        ) : null}
      </div>
    </LinkedListCardLayout>
  );
}
