import type { NotificationAttentionTarget } from "@board-game-organizer/schemas";
import type { ClientGroupRecord } from "@board-game-organizer/shared";
import { useNotificationAttentionContext } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { type Href, useRouter } from "expo-router";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Typography } from "heroui-native/text";
import { CalendarDays, RefreshCw, UsersRound } from "lucide-react-native";
import { memo } from "react";
import { View } from "react-native";
import { ClientRecordBadge, useClientRecordStatus } from "@/components/common/ui/ClientRecordBadge";
import { LinkedListCard } from "@/components/common/ui/LinkedListCard";
import { ListCardBody } from "@/components/common/ui/ListCardBody";
import { useT } from "@/lib/i18n";
import { GroupArtwork } from "./GroupArtwork";
import { GroupCardIndicators } from "./GroupCardIndicators";

type Props = {
  group: ClientGroupRecord;
  attentionTarget?: NotificationAttentionTarget;
  href?: Href;
  onVerify?: () => void;
  checking?: boolean;
};

export const GroupCard = memo(function GroupCard(props: Props) {
  const attention = useNotificationAttentionContext();
  const count = props.group.optimistic
    ? undefined
    : attention?.get(props.attentionTarget ?? { kind: "group", id: props.group.id })?.count;
  return <GroupCardContent {...props} notificationCount={count} />;
});

const GroupCardContent = memo(function GroupCardContent({
  group,
  href,
  onVerify,
  checking = false,
  notificationCount: count,
}: Props & { notificationCount?: number }) {
  const t = useT(),
    router = useRouter(),
    muted = useThemeColor("muted");
  const { i18n } = useLingui();
  const local = group.optimistic,
    status = useClientRecordStatus(local?.phase);
  const events = group.canViewEvents && group.eventCount !== null;
  return (
    <LinkedListCard
      heading={
        <ListCardBody
          title={group.name}
          titleIcon={<UsersRound size={16} color={muted} accessible={false} />}
          unread={Boolean(count)}
          titleAccessory={<ClientRecordBadge phase={local?.phase} iconOnly />}
        />
      }
      label={`${status || t("Open group")}: ${group.name}`}
      notificationCount={count}
      artworkLayout="cover"
      artwork={<GroupArtwork group={group} status="none" presentation="cover" />}
      leadingActions={<GroupCardIndicators group={group} />}
      controlsDisabled={local?.phase === "saving"}
      disabled={Boolean(local && local.phase !== "failed")}
      onPress={() =>
        local
          ? router.push({ pathname: "/group/wizard", params: { draftId: local.draftId } })
          : router.push(href ?? { pathname: "/group/[groupId]", params: { groupId: group.id } })
      }
      actions={
        local?.phase === "verifying" && onVerify ? (
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            accessibilityLabel={t("Check saved changes")}
            isDisabled={checking}
            onPress={onVerify}
          >
            <RefreshCw size={18} color={muted} />
          </Button>
        ) : undefined
      }
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 6,
          rowGap: 4,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 4,
            maxWidth: "100%",
            flexShrink: 1,
          }}
        >
          <UsersRound size={16} color={muted} accessible={false} />
          <Typography className="text-sm text-muted" style={{ flexShrink: 1 }}>
            {i18n._({
              id: "group.card.members",
              message: "{count, plural, one {# Member} other {# Members}}",
              values: { count: group.memberCount },
            })}
          </Typography>
        </View>
        {events ? (
          <>
            <Typography accessible={false} className="text-sm text-muted">
              ·
            </Typography>
            <View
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
                {i18n._({
                  id: "group.card.events",
                  message: "{count, plural, one {# Event} other {# Events}}",
                  values: { count: group.eventCount },
                })}
              </Typography>
            </View>
          </>
        ) : null}
      </View>
    </LinkedListCard>
  );
});
