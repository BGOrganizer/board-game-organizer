"use client";

import { formatUsername, type useEventChat } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react/macro";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export function EventChatMessageBubble({
  message,
  own,
}: {
  message: ReturnType<typeof useEventChat>["messages"][number];
  own: boolean;
}) {
  const { t, i18n } = useLingui();
  const name = formatUsername(message.author.username, own ? t`You` : t`Username unavailable`);
  const date = new Date(message.createdAt);
  return (
    <div
      aria-busy={message.pending}
      className={`flex w-full items-start gap-1.5 ${own ? "justify-end" : "justify-start"} ${message.pending ? "opacity-55" : ""}`}
    >
      {!own && <UserAvatar name={name} avatarUrl={message.author.avatarUrl} size="xs" />}
      <div
        className={`min-w-0 max-w-[min(80%,42rem)] rounded-2xl px-3 py-1 [overflow-wrap:anywhere] ${own ? "rounded-tr-sm bg-accent-soft text-accent-soft-foreground" : "rounded-tl-sm bg-surface text-surface-foreground ring-1 ring-inset ring-border"}`}
      >
        <strong className="block text-sm font-semibold">{name}</strong>
        <p className="whitespace-pre-wrap text-sm">{message.text}</p>
        <time
          dateTime={message.createdAt}
          title={i18n.date(date, { dateStyle: "long", timeStyle: "short" })}
          className="block text-end text-xs text-muted"
        >
          {i18n.date(date, { hour: "2-digit", minute: "2-digit" })}
        </time>
      </div>
    </div>
  );
}
