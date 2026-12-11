"use client";

import type { EventSocialUser } from "@board-game-organizer/schemas";
import { formatUsername } from "@board-game-organizer/shared";
import { Chip } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export function EventSocialIdentity({
  author,
  createdAt,
  own,
}: {
  author: EventSocialUser;
  createdAt: string;
  own?: boolean;
}) {
  const { t, i18n } = useLingui();
  const username = formatUsername(author.username, t`Username unavailable`);
  const role = {
    admin: t`Admin`,
    moderator: t`Moderator`,
    demonstrator: t`Demonstrator`,
    participant: null,
  }[author.role];
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {!own ? <UserAvatar name={username} avatarUrl={author.avatarUrl} /> : null}
      <strong className="break-all font-medium">{own ? t`You` : username}</strong>
      {role && (
        <Chip size="sm" color="accent" variant="soft">
          {role}
        </Chip>
      )}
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
