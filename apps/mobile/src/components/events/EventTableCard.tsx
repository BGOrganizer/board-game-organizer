import { notificationItemId, type PlannedTableResponse } from "@board-game-organizer/schemas";
import { type ClientRecord, useNotificationAttentionContext } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { useRouter } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { Typography } from "heroui-native/text";
import { CalendarDays, Dices, UsersRound } from "lucide-react-native";
import { memo } from "react";
import { View } from "react-native";
import { AnimatedDicebearArtwork } from "@/components/common/ui/AnimatedDicebearArtwork";
import { LinkedListCard } from "@/components/common/ui/LinkedListCard";
import { ListCardBody } from "@/components/common/ui/ListCardBody";
import { useTableTitle } from "@/lib/events/useTableTitle";
import { useT } from "@/lib/i18n";
import { EventTableCardIndicators } from "./EventTableCardIndicators";

type Props = {
  table: ClientRecord<PlannedTableResponse>;
  context?: "personal" | "event";
};

export const EventTableCard = memo(function EventTableCard(props: Props) {
  const attention = useNotificationAttentionContext();
  const tableCount = attention?.get({ kind: "table", id: props.table.id })?.count;
  const addedCount =
    props.context === "event"
      ? attention?.get({
          kind: "item",
          id: notificationItemId(props.table.eventId, "table", props.table.id),
        })?.count
      : undefined;
  const count = tableCount || addedCount;
  return <EventTableCardContent {...props} notificationCount={count} />;
});

const EventTableCardContent = memo(function EventTableCardContent({
  table,
  context = "personal",
  notificationCount: count,
}: Props & { notificationCount?: number }) {
  const t = useT();
  const title = useTableTitle()(table);
  const { i18n } = useLingui();
  const router = useRouter();
  const muted = useThemeColor("muted");
  return (
    <LinkedListCard
      heading={
        <ListCardBody
          title={title}
          unread={Boolean(count)}
          titleIcon={<Dices size={16} color={muted} accessible={false} />}
        />
      }
      label={`${t("Open table")}: ${title}`}
      notificationCount={count}
      pending={table.pending}
      onPress={() =>
        router.push({
          pathname: "/event/table",
          params: {
            eventId: table.eventId,
            tableId: table.id,
            ...(context === "event" ? { fromEvent: table.eventId } : {}),
          },
        })
      }
      artworkLayout="cover"
      artwork={<AnimatedDicebearArtwork seed={table.id} variant="tables" presentation="cover" />}
      leadingActions={<EventTableCardIndicators table={table} />}
    >
      <Typography className="text-sm text-foreground">
        {i18n._({
          id: "table.card.participants",
          message:
            "{count, plural, one {#/{capacity} participant} other {#/{capacity} participants}}",
          values: { count: table.seatedCount, capacity: i18n.number(table.maxPlayers) },
        })}
      </Typography>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 6,
          rowGap: 4,
        }}
      >
        {table.groupId ? (
          <>
            <View
              accessible
              accessibilityLabel={`${t("Group")}: ${table.groupName || t("Loading…")}`}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 4,
                maxWidth: "100%",
                flexShrink: 1,
              }}
            >
              <UsersRound size={16} color={muted} accessible={false} />
              {table.groupName ? (
                <Typography className="text-sm text-muted" style={{ flexShrink: 1 }}>
                  {table.groupName}
                </Typography>
              ) : (
                <Skeleton style={{ width: 112, height: 16, borderRadius: 4 }} />
              )}
            </View>
            <Typography accessible={false} className="text-sm text-muted">
              ·
            </Typography>
          </>
        ) : null}
        <View
          accessible
          accessibilityLabel={`${t("Event")}: ${table.eventName}`}
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 4,
            maxWidth: "100%",
            flexShrink: 1,
          }}
        >
          <CalendarDays size={16} color={muted} accessible={false} />
          <Typography className="text-sm text-muted" style={{ flexShrink: 1 }}>
            {table.eventName}
          </Typography>
        </View>
      </View>
    </LinkedListCard>
  );
});
