import { Groups } from "@/components/groups/Groups";

export default function Page({ searchParams }: { searchParams?: Promise<{ tab?: string }> }) {
  if (!searchParams) return <Groups />;
  return searchParams.then(({ tab }) => (
    <Groups initialSection={tab === "private" || tab === "public" ? tab : undefined} />
  ));
}
