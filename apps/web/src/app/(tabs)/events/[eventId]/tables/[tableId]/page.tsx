import { EventTable } from "@/components/events/EventTable";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string; tableId: string }>;
  searchParams?: Promise<{
    fromEvent?: string | string[];
    tab?: string | string[];
    attention?: string | string[];
  }>;
}) {
  const [p, search] = await Promise.all([params, searchParams]);
  const tab = search?.tab === "participants" || search?.tab === "results" ? search.tab : "overview";
  const attention = typeof search?.attention === "string" ? search.attention : "";
  return (
    <EventTable
      {...p}
      key={`${p.eventId}:${p.tableId}:${tab}:${attention}`}
      context={search?.fromEvent === p.eventId ? "event" : "personal"}
    />
  );
}
