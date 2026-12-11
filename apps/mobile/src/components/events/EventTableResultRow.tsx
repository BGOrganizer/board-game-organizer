import type { PlannedTableResponse, TableLeaderboardPlayer } from "@board-game-organizer/schemas";
import { type EventTablePerson, tablePlayerRatingRows } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { Accordion } from "heroui-native/accordion";
import { Card } from "heroui-native/card";
import { Chip } from "heroui-native/chip";
import { useThemeColor } from "heroui-native/hooks";
import { Separator } from "heroui-native/separator";
import { Typography } from "heroui-native/text";
import { Clock3, Globe, Minus, TrendingDown, TrendingUp, UsersRound } from "lucide-react-native";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { GuestAvatar } from "@/components/common/ui/GuestAvatar";
import { RankPositionBadge } from "@/components/common/ui/RankPositionBadge";
import { UserAvatar } from "@/components/common/ui/UserAvatar";
import { useT } from "@/lib/i18n";

export const EventTableResultRow = memo(function EventTableResultRow({
  table,
  player,
  name,
  current,
}: {
  table: PlannedTableResponse;
  player: EventTablePerson;
  name: string;
  current?: TableLeaderboardPlayer;
}) {
  const t = useT();
  const muted = useThemeColor("muted");
  const rank = player.rank == null ? t("ND") : `#${player.rank}`;
  const finished = table.eventStatus === "TERMINATED";
  const score = (finished ? player.score : undefined) ?? t("ND");
  const positionLabel = `${t("Position")}: ${rank}`;
  const scoreLabel = `${t("Score")}: ${score}`;
  const heading = (
    <>
      <UserAvatar
        name={name}
        avatarUrl={player.avatarUrl}
        avatarContent={player.guestName ? <GuestAvatar name={player.guestName} /> : undefined}
        badgeContent={
          finished ? (
            <View pointerEvents="none" style={styles.positionSlot}>
              <RankPositionBadge rank={player.rank ?? null} />
            </View>
          ) : undefined
        }
      />
      <View style={styles.identity}>
        <Typography className="font-semibold text-foreground" numberOfLines={1}>
          {name}
        </Typography>
        {finished && player.rank === 1 ? (
          <Typography className="text-xs text-warning-soft-foreground">{t("Winner")}</Typography>
        ) : null}
        {player.guestName ? (
          <Typography className="text-xs text-muted">{t("Guest")}</Typography>
        ) : null}
      </View>
      <View style={styles.score} accessible accessibilityLabel={scoreLabel}>
        <Typography className="text-xs text-muted">{t("Score")}</Typography>
        <Typography className="font-semibold text-foreground">{score}</Typography>
      </View>
    </>
  );
  return (
    <Card style={styles.card}>
      {player.guestName ? (
        <View style={styles.heading}>{heading}</View>
      ) : (
        <Accordion hideSeparator>
          <Accordion.Item value={player.userId}>
            <Accordion.Trigger
              accessibilityLabel={
                finished ? `${name}, ${positionLabel}, ${scoreLabel}` : `${name}, ${scoreLabel}`
              }
              accessibilityHint={t("Rating details")}
              testID={`table-result-rating-${player.userId}`}
              style={styles.heading}
            >
              {heading}
              <Accordion.Indicator iconProps={{ size: 16, color: muted }} />
            </Accordion.Trigger>
            <Accordion.Content
              style={styles.panel}
              testID={`table-result-ratings-${player.userId}`}
            >
              <Separator />
              <RatingBreakdown table={table} userId={player.userId} current={current} />
            </Accordion.Content>
          </Accordion.Item>
        </Accordion>
      )}
    </Card>
  );
});

function RatingBreakdown({
  table,
  userId,
  current,
}: {
  table: PlannedTableResponse;
  userId: string;
  current?: TableLeaderboardPlayer;
}) {
  const t = useT();
  const { i18n } = useLingui();
  const [accent, success, danger, muted, warning] = useThemeColor([
    "accent",
    "success-soft-foreground",
    "danger-soft-foreground",
    "muted",
    "warning-soft-foreground",
  ]);
  const format = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 2 }).format;
  return tablePlayerRatingRows(table, userId, current)
    .reverse()
    .map((row) => {
      const group = row.scope === "GROUP";
      const Scope = group ? UsersRound : Globe;
      const { before, after, delta } = row;
      const unavailable =
        row.state === "notUpdated"
          ? t("Ranking not updated")
          : table.eventStatus === "TERMINATED"
            ? t("Historical ranking unavailable")
            : t("Ranking unavailable");
      return (
        <View key={row.scope} style={styles.rating}>
          <View style={styles.scope}>
            <Scope size={16} color={group ? success : accent} accessible={false} />
            <Typography className="text-sm text-muted">
              {group ? t("Group") : t("Global")}
            </Typography>
          </View>
          {after === undefined ? (
            <Typography className="text-sm text-muted" style={styles.message}>
              {unavailable}
            </Typography>
          ) : (
            <View style={styles.values}>
              {before === undefined ? null : (
                <>
                  <Typography
                    className="text-sm text-muted"
                    accessibilityLabel={`${t("Rating before")}: ${format(before)}`}
                  >
                    {format(before)}
                  </Typography>
                  <Typography className="text-sm text-muted" accessible={false}>
                    →
                  </Typography>
                </>
              )}
              <Typography
                className="text-sm font-semibold text-foreground"
                accessibilityLabel={
                  row.state === "recorded" ? `${t("Rating after")}: ${format(after)}` : undefined
                }
              >
                {format(after)}
              </Typography>
              {row.provisional ? (
                <View
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={t("Provisional rating")}
                >
                  <Clock3 size={16} color={warning} accessible={false} />
                </View>
              ) : null}
              {delta === undefined ? null : (
                <RatingDelta
                  delta={delta}
                  format={format}
                  label={t("Rating change")}
                  colors={{ success, danger, muted }}
                />
              )}
            </View>
          )}
        </View>
      );
    });
}

function RatingDelta({
  delta,
  format,
  label,
  colors,
}: {
  delta: number;
  format: Intl.NumberFormat["format"];
  label: string;
  colors: { success: string; danger: string; muted: string };
}) {
  const positive = delta > 0;
  const negative = delta < 0;
  const Icon = positive ? TrendingUp : negative ? TrendingDown : Minus;
  const change = `${positive ? "+" : ""}${format(delta)}`;
  return (
    <View accessible accessibilityLabel={`${label}: ${change}`} pointerEvents="none">
      <Chip
        size="sm"
        variant="soft"
        color={positive ? "success" : negative ? "danger" : "default"}
        disabled
        accessible={false}
        style={styles.delta}
      >
        <Icon
          size={16}
          color={positive ? colors.success : negative ? colors.danger : colors.muted}
          accessible={false}
        />
        <Chip.Label className="text-sm">{change}</Chip.Label>
      </Chip>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 48,
    paddingVertical: 12,
    paddingStart: 16,
    paddingEnd: 12,
  },
  identity: { flex: 1, minWidth: 0, gap: 2 },
  positionSlot: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  score: { alignItems: "flex-end", maxWidth: "40%" },
  panel: { paddingStart: 16, paddingEnd: 12, paddingTop: 0, paddingBottom: 12, gap: 4 },
  rating: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 4,
    minHeight: 24,
  },
  scope: { flexDirection: "row", gap: 4, alignItems: "center" },
  message: { flexShrink: 1, textAlign: "right" },
  values: {
    flexDirection: "row",
    flexWrap: "wrap",
    maxWidth: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3,
  },
  delta: { minHeight: 18, paddingHorizontal: 4, paddingVertical: 0, gap: 3 },
});
