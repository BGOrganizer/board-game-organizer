import { Inngest } from "inngest";

export const inngest = new Inngest({ id: "bgo-events", env: process.env.INNGEST_ENV });

export function eventReminderServiceConfigured(): boolean {
  return Boolean(
    process.env.INNGEST_SIGNING_KEY?.trim() &&
      process.env.INNGEST_ENV?.trim() &&
      process.env.MONGODB_DB_NAME?.trim(),
  );
}
