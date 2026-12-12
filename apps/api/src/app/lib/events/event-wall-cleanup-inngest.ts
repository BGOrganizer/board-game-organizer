import { inngest } from "./event-reminder-inngest";
import { cleanExpiredEventWallPhotos } from "./event-wall-cleanup";
import { eventWallStorageConfigured } from "./event-wall-storage";

export const cleanEventWallMedia = inngest.createFunction(
  { id: "clean-expired-event-wall-photos", triggers: [{ cron: "0 */6 * * *" }] },
  async ({ step }) => {
    if (
      !process.env.INNGEST_SIGNING_KEY?.trim() ||
      !process.env.MONGODB_DB_NAME?.trim() ||
      !eventWallStorageConfigured()
    ) {
      return { disabled: true };
    }
    return step.run("delete-expired-wall-photos", () => cleanExpiredEventWallPhotos());
  },
);
