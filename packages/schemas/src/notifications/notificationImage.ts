import { z } from "zod";

const remoteImageUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return !url.username && !url.password;
    } catch {
      return false;
    }
  });

export const notificationImageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("person"),
    name: z.string().max(512),
    url: remoteImageUrl.optional(),
  }),
  z.object({ type: z.literal("game"), url: remoteImageUrl }),
  z.object({
    type: z.literal("artwork"),
    variant: z.enum(["groups", "events", "tables"]),
    seed: z.uuid(),
    logo: z
      .string()
      .max(128_000)
      .regex(/^data:image\/webp;base64,[A-Za-z\d+/=]+$/)
      .optional(),
  }),
]);

export type NotificationImage = z.infer<typeof notificationImageSchema>;
