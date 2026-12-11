import type { NotificationAttentionTarget } from "@board-game-organizer/schemas";
import { useNotificationAttention, useNotificationSummary } from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { NotificationCountBadge } from "@/components/common/ui/NotificationCountBadge";
import { useCommunityApi } from "@/lib/useCommunityApi";

const moderationTarget = { kind: "moderation", id: "groups" } satisfies NotificationAttentionTarget;
const moderationTargets = [moderationTarget];

function ModerationBadge() {
  const attention = useNotificationAttention(useCommunityApi(), moderationTargets);
  return <NotificationCountBadge count={attention.get(moderationTarget)?.count} corner />;
}

type Section = "tables" | "events" | "groups" | "contacts";

export function NotificationNavigationBadge({ section }: { section: Section | "moderation" }) {
  return section === "moderation" ? <ModerationBadge /> : <SectionBadge section={section} />;
}

function SectionBadge({ section }: { section: Section }) {
  const options = useCommunityApi(),
    { i18n } = useLingui();
  const summary = useNotificationSummary({
    ...options,
    enabled: options.enabled !== false,
    locale: i18n.locale.startsWith("it") ? "it" : "en",
  });
  return <NotificationCountBadge count={summary?.[section]} corner />;
}
