"use client";

import { useInvites } from "@board-game-organizer/shared";
import { useAuth } from "@clerk/nextjs";
import { useMutationFeedback } from "@/lib/useMutationFeedback";
import { InviteCardView } from "./InviteCardView";

/**
 * Invite-a-friend card: a single button that generates a shareable invite
 * link (no email form). The API builds the link from the origin that
 * received the request, so it always points at the API (preview or
 * production) that created it.
 */
export function InviteCard({
  apiUrl,
  protectionBypass,
}: {
  apiUrl: string;
  protectionBypass?: string | null;
}) {
  const { getToken, userId, isLoaded, isSignedIn } = useAuth();
  const mutationFeedback = useMutationFeedback();
  const create = useInvites({
    apiUrl,
    userId,
    token: null,
    getToken,
    protectionBypass,
    feedback: mutationFeedback,
  });

  if (!isLoaded || !isSignedIn) return null;
  return (
    <InviteCardView
      link={create.data?.link}
      pending={create.isPending}
      failed={create.isError}
      onCreate={() => create.mutate()}
    />
  );
}
