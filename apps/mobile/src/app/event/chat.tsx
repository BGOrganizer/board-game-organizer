import { useLocalSearchParams } from "expo-router";
import { EventChat } from "@/components/events/EventChat";
import { useCommunityApi } from "@/lib/useCommunityApi";

export default function Screen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const options = useCommunityApi();
  return (
    <EventChat
      key={JSON.stringify([options.apiUrl, options.userId, eventId])}
      options={options}
      eventId={eventId ?? ""}
    />
  );
}
