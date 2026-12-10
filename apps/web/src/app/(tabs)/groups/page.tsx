import { Groups } from "@/components/groups/Groups";
export default async function Page({ searchParams }: { searchParams?: Promise<{ tab?: string }> }) {
  const tab = (await searchParams)?.tab;
  return <Groups initialSection={tab === "private" || tab === "public" ? tab : undefined} />;
}
