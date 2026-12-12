"use client";

import type { useEventChat } from "@board-game-organizer/shared";
import { EventSocialIdentity } from "./EventSocialIdentity";

export function EventChatMessageBubble({
  message,
  own,
}: {
  message: ReturnType<typeof useEventChat>["messages"][number];
  own: boolean;
}) {
  return (
    <div
      aria-busy={message.pending}
      className={own ? "flex flex-col items-end gap-1" : "flex flex-col items-start gap-1"}
    >
      <EventSocialIdentity author={message.author} createdAt={message.createdAt} own={own} />
      <p
        className={`max-w-[85%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl px-3 py-2 text-sm ${own ? "bg-accent-soft text-accent-soft-foreground" : "bg-surface text-surface-foreground"}`}
      >
        {message.text}
      </p>
    </div>
  );
}
