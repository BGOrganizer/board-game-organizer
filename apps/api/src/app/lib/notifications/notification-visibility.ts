import { RETIRED_NOTIFICATION_KINDS } from "@board-game-organizer/schemas";
import type { Document } from "mongodb";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Retire presentation only. Table changes and unrelated historical notices keep their identity. */
export function notificationVisibilityFilter(): Document {
  return {
    kind: { $nin: [...RETIRED_NOTIFICATION_KINDS] },
    $or: [
      { kind: { $ne: "event_updated" } },
      { "copy.formatVersion": 2 },
      { href: { $regex: `^/events/${uuid}/tables/${uuid}$`, $options: "i" } },
      {
        attentionItems: {
          $elemMatch: {
            id: {
              $regex: `^\\[\\s*"table"\\s*,\\s*"${uuid}"\\s*,\\s*"(?:game|games|overview|invitation)"\\s*,`,
              $options: "i",
            },
          },
        },
      },
    ],
  };
}
