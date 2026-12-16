import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { MessageCircle } from "lucide-react-native";
import { View } from "react-native";
import { HEADER_ICON_SIZE, headerButtonProps } from "@/components/common/layout/headerStyles";
import { NotificationUnreadDot } from "@/components/common/ui/NotificationUnreadDot";
import { useT } from "@/lib/i18n";

export function EventChatButton({ unread, onPress }: { unread: boolean; onPress: () => void }) {
  const t = useT();
  const foreground = useThemeColor("foreground");
  return (
    <Button
      {...headerButtonProps}
      testID="event-chat-button"
      variant="ghost"
      accessibilityLabel={unread ? t("Event chat, unread messages") : t("Event chat")}
      onPress={onPress}
    >
      <MessageCircle size={HEADER_ICON_SIZE} color={foreground} accessible={false} />
      {unread ? (
        <View pointerEvents="none" style={{ position: "absolute", right: 3, top: 3 }}>
          <NotificationUnreadDot active />
        </View>
      ) : null}
    </Button>
  );
}
