import { Typography } from "heroui-native/text";
import type { LucideIcon } from "lucide-react-native";
import { View } from "react-native";
import { HeaderBackButton } from "@/components/common/layout/HeaderBackButton";
import { useT } from "@/lib/i18n";
import { FilterChips } from "./FilterChips";
import { SearchHelpLabel } from "./SearchHelpLabel";
import { SearchInput } from "./SearchInput";

export function ListSearch<Filter extends string>({
  query,
  onQueryChange,
  label,
  placeholder,
  mode = "search",
  showSearchGuidance = true,
  searchHelp,
  options,
  selected,
  onToggle,
  headerSearch,
  testID = "list-search-input",
}: {
  query: string;
  onQueryChange: (value: string) => void;
  label: string;
  placeholder: string;
  mode?: "search" | "filter";
  showSearchGuidance?: boolean;
  searchHelp?: string;
  options: readonly { key: Filter; label: string; icon: LucideIcon; disabled?: boolean }[];
  selected: readonly Filter[];
  onToggle: (key: Filter) => void;
  testID?: string;
  headerSearch?: { active: boolean; open: () => void; close: () => void };
}) {
  const t = useT();
  const showGuidance = mode === "search" && showSearchGuidance;
  return (
    <View style={headerSearch ? { gap: 8 } : { gap: 12, marginBottom: 8 }}>
      {showGuidance ? (
        <SearchHelpLabel
          label={label}
          help={searchHelp ?? t("Type at least 4 characters to search")}
        />
      ) : null}
      <SearchInput
        value={query}
        onChange={onQueryChange}
        label={label}
        placeholder={placeholder}
        clearLabel={mode === "filter" ? t("Clear filter") : undefined}
        testID={testID}
        maxLength={120}
        onFocus={headerSearch?.open}
        leadingAction={
          headerSearch?.active ? <HeaderBackButton onPress={headerSearch.close} /> : undefined
        }
        inputStyle={headerSearch?.active ? { flex: 1 } : undefined}
      />
      {!headerSearch || headerSearch.active ? (
        <FilterChips options={options} selected={selected} onToggle={onToggle} />
      ) : null}
      {showGuidance && !searchHelp && query.trim().length > 0 && query.trim().length < 4 ? (
        <Typography className="text-sm text-muted">
          {t("Enter at least 4 characters to search")}
        </Typography>
      ) : null}
    </View>
  );
}
