import { useLocalSearchParams } from "expo-router";
import { EventDetail } from "@/components/events/EventDetail";
export default function Screen() {
  const p = useLocalSearchParams<{ eventId: string; fromGroup?: string; tab?: string }>();
  const initialTab =
    p.tab === "tables" || p.tab === "participants" || p.tab === "wall" ? p.tab : "details";
  return (
    <EventDetail
      key={`${p.eventId}:${initialTab}`}
      eventId={p.eventId ?? ""}
      fromGroup={p.fromGroup}
      initialTab={initialTab}
    />
  );
}
