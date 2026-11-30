"use client";

import type { TableLeaderboardPlayer } from "@board-game-organizer/schemas";
import {
  type EventTablePerson,
  type TablePlayerRatingRow,
  tablePlayerRatingRows,
} from "@board-game-organizer/shared";
import { Accordion, Card, Chip, Separator } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Clock3, Globe, Minus, TrendingDown, TrendingUp, UsersRound } from "lucide-react";
import { GuestAvatar } from "@/components/common/ui/GuestAvatar";
import { RankPositionBadge } from "@/components/common/ui/RankPositionBadge";
import { UserIdentity } from "@/components/common/ui/UserIdentity";

function ResultRating({ row, finished }: { row: TablePlayerRatingRow; finished: boolean }) {
  const { t, i18n } = useLingui();
  const group = row.scope === "GROUP";
  const ScopeIcon = group ? UsersRound : Globe;
  const number = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 2 });
  const delta = row.delta ?? 0;
  const unavailable =
    row.state === "notUpdated"
      ? t`Ranking not updated`
      : finished
        ? t`Historical ranking unavailable`
        : t`Ranking unavailable`;
  const DeltaIcon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 text-sm">
      <span className="inline-flex shrink-0 items-center gap-1">
        <ScopeIcon
          aria-hidden
          className={`size-4 ${group ? "text-success-soft-foreground" : "text-accent"}`}
        />
        {group ? t`Group` : t`Global`}
      </span>
      {row.after === undefined ? (
        <span className="ml-auto text-right text-muted">{unavailable}</span>
      ) : (
        <span className="ml-auto inline-flex max-w-full flex-wrap items-center justify-end gap-1 whitespace-nowrap tabular-nums">
          {row.before === undefined ? null : (
            <>
              <span className="text-muted">
                <span className="sr-only">{t`Rating before`}: </span>
                {number.format(row.before)}
              </span>
              <span aria-hidden className="text-muted">
                →
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-0.5 font-semibold">
            {row.state === "recorded" ? <span className="sr-only">{t`Rating after`}: </span> : null}
            {number.format(row.after)}
            {row.provisional ? (
              <Clock3
                role="img"
                aria-label={t`Provisional rating`}
                className="size-4 text-warning"
              />
            ) : null}
          </span>
          {row.delta === undefined ? null : (
            <Chip
              size="sm"
              variant="soft"
              color={delta > 0 ? "success" : delta < 0 ? "danger" : "default"}
              className="min-w-0 gap-1 px-1.5 text-sm"
            >
              <DeltaIcon aria-hidden className="size-4 shrink-0" />
              <span className="sr-only">{t`Rating change`}: </span>
              {delta > 0 ? "+" : ""}
              {number.format(delta)}
            </Chip>
          )}
        </span>
      )}
    </div>
  );
}

export function EventTableResultRow({
  table,
  player,
  name,
  current,
}: {
  table: Parameters<typeof tablePlayerRatingRows>[0];
  player: EventTablePerson;
  name: string;
  current?: TableLeaderboardPlayer;
}) {
  const { t } = useLingui();
  const finished = table.eventStatus === "TERMINATED";
  const score = (finished ? player.score : undefined) ?? t`ND`;
  const row = (
    <>
      <UserIdentity
        name={name}
        avatarUrl={player.avatarUrl}
        avatarContent={player.guestName ? <GuestAvatar name={player.guestName} /> : undefined}
        secondary={player.guestName ? t`Guest` : undefined}
        badge={finished ? <RankPositionBadge rank={player.rank ?? null} /> : undefined}
      >
        {finished && player.rank === 1 ? (
          <span className="text-xs text-warning-soft-foreground">{t`Winner`}</span>
        ) : null}
      </UserIdentity>
      <span className="grid shrink-0 justify-items-end tabular-nums" title={score}>
        <span className="text-xs font-normal text-muted">{t`Score`}</span>
        <strong className="text-base">{score}</strong>
      </span>
    </>
  );
  return (
    <li>
      <Card className="gap-0 p-0">
        {player.guestName ? (
          <div className="flex min-w-0 items-center gap-2 py-3 pr-9 pl-4">{row}</div>
        ) : (
          <Accordion hideSeparator>
            <Accordion.Item id={player.key}>
              {({ isExpanded }) => (
                <>
                  <Accordion.Heading>
                    <Accordion.Trigger className="min-h-16 gap-2 py-3 pr-3 pl-4 text-foreground">
                      <span className="sr-only">{t`Rating details`}</span>
                      {row}
                      <Accordion.Indicator
                        aria-hidden
                        className="ml-0 size-4 shrink-0 text-muted"
                      />
                    </Accordion.Trigger>
                  </Accordion.Heading>
                  <Accordion.Panel>
                    {isExpanded ? (
                      <Accordion.Body className="grid gap-1.5 pt-0 pr-3 pb-3 pl-4">
                        <Separator />
                        {tablePlayerRatingRows(table, player.userId, current)
                          .reverse()
                          .map((rating) => (
                            <ResultRating key={rating.scope} row={rating} finished={finished} />
                          ))}
                      </Accordion.Body>
                    ) : null}
                  </Accordion.Panel>
                </>
              )}
            </Accordion.Item>
          </Accordion>
        )}
      </Card>
    </li>
  );
}
