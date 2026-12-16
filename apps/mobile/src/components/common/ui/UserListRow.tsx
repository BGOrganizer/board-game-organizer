import { Typography } from "heroui-native/text";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { GroupedRow } from "./GroupedRow";
import { UserAvatar, type UserBadge } from "./UserAvatar";

export function UserListRow({
  name,
  avatarUrl,
  avatarContent,
  secondary,
  online,
  badge,
  badgeContent,
  topBadgeContent,
  titleAccessory,
  children,
  actions,
  onPress,
  accessibilityLabel,
  isDisabled,
  pending = false,
  testID,
}: {
  name: string;
  avatarUrl?: string | null;
  avatarContent?: ReactNode;
  secondary?: string | null;
  online?: boolean;
  badge?: UserBadge;
  badgeContent?: ReactNode;
  topBadgeContent?: ReactNode;
  titleAccessory?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  isDisabled?: boolean;
  pending?: boolean;
  testID?: string;
}) {
  const Identity = onPress && !pending ? Pressable : View;
  return (
    <GroupedRow testID={testID} pending={pending}>
      <Identity
        onPress={pending ? undefined : onPress}
        disabled={isDisabled}
        accessibilityState={onPress && !pending ? { disabled: isDisabled } : undefined}
        accessibilityRole={onPress && !pending ? "button" : undefined}
        accessibilityLabel={onPress && !pending ? (accessibilityLabel ?? name) : undefined}
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
      >
        <UserAvatar
          name={name}
          avatarUrl={avatarUrl}
          avatarContent={avatarContent}
          online={online}
          badge={pending ? undefined : badge}
          badgeContent={pending ? undefined : badgeContent}
          topBadgeContent={pending ? undefined : topBadgeContent}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Typography
              className="font-medium text-foreground"
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {name}
            </Typography>
            {pending ? null : titleAccessory}
          </View>
          {secondary ? (
            <Typography className="text-sm text-muted" numberOfLines={1}>
              {secondary}
            </Typography>
          ) : null}
          {children}
        </View>
      </Identity>
      {actions && !pending ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            gap: 4,
            maxWidth: 148,
          }}
        >
          {actions}
        </View>
      ) : null}
    </GroupedRow>
  );
}
