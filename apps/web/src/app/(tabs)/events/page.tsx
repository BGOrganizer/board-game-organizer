import { Events } from "@/components/events/Events";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const { section } = await searchParams;
  return (
    <Events
      key={section}
      initialSection={section === "available" || section === "terminated" ? section : "mine"}
    />
  );
}
