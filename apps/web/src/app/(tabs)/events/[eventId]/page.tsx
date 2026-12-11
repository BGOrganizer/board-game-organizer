import { EventDetail } from "@/components/events/EventDetail";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams?: Promise<{
    fromGroup?: string | string[];
    tab?: string | string[];
    attention?: string | string[];
  }>;
}) {
  const [{ eventId }, search] = await Promise.all([params, searchParams]);
  const initialTab = search?.tab === "tables" ? "tables" : "details";
  const attention = typeof search?.attention === "string" ? search.attention : "";
  return (
    <EventDetail
      key={`${eventId}:${initialTab}:${attention}`}
      initialTab={initialTab}
      eventId={eventId}
      fromGroup={typeof search?.fromGroup === "string" ? search.fromGroup : undefined}
    />
  );
}
