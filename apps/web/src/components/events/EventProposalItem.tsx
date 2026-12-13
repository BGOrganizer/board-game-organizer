"use client";
import type { EventProposalResponse } from "@board-game-organizer/schemas";
import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { DateTimeInfo } from "@/components/common/ui/DateTimeInfo";
import { GroupedRow } from "@/components/common/ui/GroupedRow";
import { GameListRow } from "@/components/games/GameListRow";
import { NotificationItem } from "@/components/notifications/NotificationItem";

export function EventProposalItem({
  row,
  children,
  actions,
  pending = false,
}: {
  row: EventProposalResponse;
  children?: ReactNode;
  actions?: ReactNode;
  pending?: boolean;
}) {
  const unread =
    !pending && row.status === "PENDING" && row.attentionItemId ? (
      <NotificationItem itemId={row.attentionItemId} />
    ) : null;
  return (
    <div
      data-testid={`event-proposal-${row.id}`}
      className={pending ? "opacity-55" : undefined}
      aria-disabled={pending || undefined}
    >
      {row.payload.kind === "game" ? (
        <GameListRow
          game={!pending && row.game ? { ...row.game, year: row.game.year ?? null } : undefined}
          name={row.game?.name ?? row.label}
          imageUrl={row.game?.imageUrl}
          coverAccessory={unread}
          actions={actions}
        >
          {children}
        </GameListRow>
      ) : (
        <GroupedRow>
          {row.payload.kind === "location" ? (
            <MapPin className="size-4 shrink-0 text-muted" aria-hidden />
          ) : null}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              {row.payload.kind === "date" ? (
                <DateTimeInfo
                  startsAt={`${row.payload.day}T${row.payload.startTime}:00Z`}
                  timeZone="UTC"
                  dateStyle="medium"
                />
              ) : (
                <p className="min-w-0 break-words font-medium">{row.payload.location.name}</p>
              )}
              {unread}
            </div>
            {row.payload.kind === "location" ? (
              <p className="break-words text-sm text-muted">{row.payload.location.address}</p>
            ) : null}
            {children}
          </div>
          {actions}
        </GroupedRow>
      )}
    </div>
  );
}
