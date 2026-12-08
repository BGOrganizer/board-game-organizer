import { GroupDetail } from "@/components/groups/GroupDetail";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams?: Promise<{ tab?: string | string[]; attention?: string | string[] }>;
}) {
  const [{ groupId }, search] = await Promise.all([params, searchParams]);
  const tab = search?.tab;
  const initialTab = tab === "events" || tab === "members" ? tab : "info";
  const attention = typeof search?.attention === "string" ? search.attention : "";
  return (
    <GroupDetail
      key={`${groupId}:${initialTab}:${attention}`}
      groupId={groupId}
      initialTab={initialTab}
    />
  );
}
