import { RETIRED_NOTIFICATION_KINDS } from "@board-game-organizer/schemas";
import type { Document } from "mongodb";

/** Retire presentation only. Stored history remains intact. */
export function notificationVisibilityFilter(): Document {
  return { kind: { $nin: [...RETIRED_NOTIFICATION_KINDS] } };
}
