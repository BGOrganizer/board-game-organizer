import { BottomSheet } from "heroui-native/bottom-sheet";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const snapPoints = ["80%"];

export function EventWallSheet({
  children,
  onClose,
  canClose = true,
  overlayTestID,
}: {
  children: ReactNode;
  onClose: () => void;
  canClose?: boolean;
  overlayTestID?: string;
}) {
  const insets = useSafeAreaInsets();

  return (
    <BottomSheet isOpen onOpenChange={onClose}>
      <BottomSheet.Portal disableFullWindowOverlay unstable_accessibilityContainerViewIsModal>
        <BottomSheet.Overlay testID={overlayTestID} isCloseOnPress={canClose} />
        {/* Size the sheet's host to the unobstructed viewport. Its inputs use HeroUI directly
            so Gorhom doesn't apply a second keyboard displacement. */}
        <KeyboardAvoidingView
          behavior="padding"
          pointerEvents="box-none"
          style={{ flex: 1 }}
          testID="event-wall-sheet-viewport"
        >
          <View pointerEvents="box-none" style={{ flex: 1 }}>
            <BottomSheet.Content
              snapPoints={snapPoints}
              enableDynamicSizing={false}
              enablePanDownToClose={canClose}
              enableOverDrag={false}
              overDragResistanceFactor={0}
              topInset={insets.top}
              contentContainerProps={{
                testID: "event-wall-sheet-content",
                // Gorhom positions its content absolutely and adds space for overdrag.
                // With overdrag disabled, pin the content to the actual bottom of the sheet.
                style: {
                  bottom: 0,
                  minHeight: 0,
                  paddingHorizontal: 16,
                  paddingTop: 0,
                  paddingBottom: Math.max(12, insets.bottom),
                  gap: 8,
                },
              }}
            >
              {children}
            </BottomSheet.Content>
          </View>
        </KeyboardAvoidingView>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
