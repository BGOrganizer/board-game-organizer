"use client";

import type { EventChatMessage } from "@board-game-organizer/schemas";
import { EventSocialIdentity } from "./EventSocialIdentity";

export function EventChatMessageBubble({
  message,
  own,
}: {
  message: EventChatMessage;
  own: boolean;
}) {
  return (
    <div className={own ? "flex flex-col items-end gap-1" : "flex flex-col items-start gap-1"}>
      <EventSocialIdentity author={message.author} createdAt={message.createdAt} own={own} />
      <p
        className={`max-w-[85%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl px-3 py-2 text-sm ${own ? "bg-accent-soft text-accent-soft-foreground" : "bg-surface text-surface-foreground"}`}
      >
        {message.text}
      </p>
    </div>
  );
}
