import { Card } from "heroui-native/card";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useT } from "@/lib/i18n";
import { ListCard } from "./ListCard";
import { ListCardCoverContent } from "./ListCardCoverContent";

/** Stretched navigation and informational controls stay siblings. */
export function LinkedListCard({
  label,
  onPress,
  disabled,
  pending,
  controlsDisabled = false,
  notificationCount,
  actions,
  leadingActions,
  artwork,
  heading,
  children,
  artworkLayout = "thumbnail",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  pending?: boolean;
  controlsDisabled?: boolean;
  notificationCount?: number;
  actions?: ReactNode;
  leadingActions?: ReactNode;
  artwork: ReactNode;
  heading?: ReactNode;
  children: ReactNode;
  artworkLayout?: "thumbnail" | "cover";
}) {
  const t = useT();
  const lockNavigation = Boolean(pending || disabled);
  const lockControls = Boolean(pending || controlsDisabled);
  const cover = artworkLayout === "cover";
  const controls =
    leadingActions || actions ? (
      <>
        {leadingActions}
        {actions}
      </>
    ) : null;
  const navigation = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={notificationCount ? { text: t("Unread updates") } : undefined}
      accessibilityState={{ disabled: lockNavigation }}
      disabled={lockNavigation}
      onPress={onPress}
      style={[StyleSheet.absoluteFill, cover && { zIndex: 1 }]}
    />
  );
  return (
    <ListCard style={[cover && { overflow: "hidden" }, pending && { opacity: 0.55 }]}>
      {cover ? (
        <ListCardCoverContent
          artwork={artwork}
          heading={heading}
          navigation={navigation}
          controls={controls}
          controlsDisabled={lockControls}
        >
          {children}
        </ListCardCoverContent>
      ) : (
        <>
          {navigation}
          <Card.Body
            pointerEvents="box-none"
            style={{ flexDirection: "row", alignItems: "flex-start", gap: 16, padding: 16 }}
          >
            <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, gap: 8 }}>
              <View pointerEvents="none">{children}</View>
              {controls ? (
                <View
                  pointerEvents={lockControls ? "none" : "box-none"}
                  accessibilityElementsHidden={lockControls}
                  importantForAccessibility={lockControls ? "no-hide-descendants" : "auto"}
                  style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}
                >
                  {controls}
                </View>
              ) : null}
            </View>
            <View pointerEvents="none" style={{ flexShrink: 0 }}>
              {artwork}
            </View>
          </Card.Body>
        </>
      )}
    </ListCard>
  );
}
