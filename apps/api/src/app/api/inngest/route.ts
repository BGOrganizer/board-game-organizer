import { serve } from "inngest/next";
import { inngest } from "@/app/lib/events/event-reminder-inngest";
import { sendEventReminders } from "@/app/lib/events/event-reminders";
import { cleanEventWallMedia } from "@/app/lib/events/event-wall-cleanup-inngest";

// Inngest validates signed execution requests; never add an unsigned execution endpoint.
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [sendEventReminders, cleanEventWallMedia],
});
