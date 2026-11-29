import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardHeight } from "./useKeyboardHeight";
import { useOptionalHeaderHeight } from "./useOptionalHeaderHeight";

export function usePickerSearchLayout(searchFocused: boolean) {
  const keyboardHeight = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const headerHeight = useOptionalHeaderHeight();
  const searchTop = searchFocused ? Math.max(headerHeight, insets.top) + 8 : undefined;
  const listHeight = Math.min(
    320,
    Math.max(80, height - keyboardHeight - (searchTop ?? insets.top) - insets.bottom - 24),
  );

  return {
    searchTop,
    listHeight,
    popoverInsets: { top: insets.top + 8, bottom: insets.bottom + keyboardHeight + 8 },
  };
}
