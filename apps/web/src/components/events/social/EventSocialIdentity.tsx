"use client";

import { type EventSocialDisplayAuthor, formatUsername } from "@board-game-organizer/shared";
import { Chip } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export function EventSocialIdentity({
  author,
  createdAt,
}: {
  author: EventSocialDisplayAuthor;
  createdAt: string;
}) {
  const { t, i18n } = useLingui();
  const username = formatUsername(author.username, t`Username unavailable`);
  const role =
    author.role &&
    {
      admin: t`Admin`,
      moderator: t`Moderator`,
      demonstrator: t`Demonstrator`,
      participant: t`Participant`,
    }[author.role];
  const badge = role ? (
    <Chip size="sm" color="accent" variant="soft">
      {role}
    </Chip>
  ) : null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <UserAvatar name={username} avatarUrl={author.avatarUrl} />
      <div className="flex flex-col items-start gap-1">
        <strong className="break-all font-medium">{username}</strong>
        {badge}
      </div>
      <time dateTime={createdAt} className="text-xs text-muted">
        {new Intl.DateTimeFormat(i18n.locale, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(createdAt))}
      </time>
    </div>
  );
}
