"use client";

import { type EventSocialDisplayAuthor, formatUsername } from "@board-game-organizer/shared";
import { Chip } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export function EventSocialIdentity({
  author,
  createdAt,
  own,
  stackRole = false,
}: {
  author: EventSocialDisplayAuthor;
  createdAt: string;
  own?: boolean;
  stackRole?: boolean;
}) {
  const { t, i18n } = useLingui();
  const username = formatUsername(author.username, t`Username unavailable`);
  const role =
    author.role &&
    {
      admin: t`Admin`,
      moderator: t`Moderator`,
      demonstrator: t`Demonstrator`,
      participant: stackRole ? t`Participant` : null,
    }[author.role];
  const badge = role ? (
    <Chip size="sm" color="accent" variant="soft">
      {role}
    </Chip>
  ) : null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {!own ? <UserAvatar name={username} avatarUrl={author.avatarUrl} /> : null}
      <div className={stackRole ? "flex flex-col items-start gap-1" : "flex items-center gap-2"}>
        <strong className="break-all font-medium">{own ? t`You` : username}</strong>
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
