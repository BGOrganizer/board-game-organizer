import { useLocalSearchParams } from "expo-router";
import { Groups } from "@/components/groups/Groups";
export default function Screen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const section = tab === "public" || tab === "private" ? tab : undefined;
  return <Groups key={section} initialSection={section} />;
}
