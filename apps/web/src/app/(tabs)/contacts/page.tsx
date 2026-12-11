import { Contacts } from "@/components/contacts/Contacts";
import { initServerI18n } from "@/lib/i18n";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>;
} = {}) {
  const [, search] = await Promise.all([initServerI18n(), searchParams]);
  const initialTab = search?.tab === "requests" ? "requests" : "connections";
  return <Contacts key={initialTab} initialTab={initialTab} />;
}
