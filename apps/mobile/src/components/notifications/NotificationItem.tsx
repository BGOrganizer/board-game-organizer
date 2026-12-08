import { useNotificationAttentionContext } from "@board-game-organizer/shared";
import { useLocalSearchParams } from "expo-router";
import { type ReactNode, useContext, useRef } from "react";
import { View } from "react-native";
import { NotificationUnreadDot } from "@/components/common/ui/NotificationUnreadDot";
import { ScrollTargetContext } from "@/components/common/ui/ScrollTargetContext";
import { useListActivity } from "@/lib/listActivity";

export function NotificationItem({
  itemId,
  children,
  indicator = true,
}: {
  itemId?: string;
  children?: ReactNode;
  indicator?: boolean;
}) {
  const isActive = useListActivity();
  const attention = useNotificationAttentionContext(),
    scroll = useContext(ScrollTargetContext);
  const { attention: requested } = useLocalSearchParams<{ attention?: string }>();
  const ref = useRef<View>(null),
    positioned = useRef<string | null>(null);
  const target = itemId ? { kind: "item" as const, id: itemId } : undefined;
  const count = target ? attention?.get(target)?.count : undefined;
  if (!target) return <>{children}</>;
  if (!children && (!indicator || !count) && requested !== itemId) return null;
  return (
    <View
      ref={ref}
      style={{
        width: children ? "100%" : undefined,
        flexShrink: 0,
        flexDirection: "row",
        gap: 8,
        alignItems: "center",
      }}
      onLayout={() => {
        if (
          !isActive() ||
          requested !== itemId ||
          positioned.current === requested ||
          !scroll?.current
        )
          return;
        ref.current?.measureLayout(scroll.current.getInnerViewNode(), (_x, y) => {
          if (!isActive()) return;
          positioned.current = target.id;
          scroll.current?.scrollTo({ y: Math.max(0, y - 16), animated: false });
        });
      }}
    >
      {children ? <View style={{ flex: 1, minWidth: 0 }}>{children}</View> : null}
      <NotificationUnreadDot active={indicator && Boolean(count)} />
    </View>
  );
}
