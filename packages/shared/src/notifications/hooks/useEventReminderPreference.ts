"use client";

import type { NotificationPreferences } from "@board-game-organizer/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type CommunityApiOptions, communityRequest } from "../../community/communityApi";

export function notificationPreferencesKey(
  options: Pick<CommunityApiOptions, "apiUrl" | "userId">,
) {
  return ["notification-preferences", options.apiUrl, options.userId] as const;
}

export function useEventReminderPreference(options: CommunityApiOptions) {
  const client = useQueryClient();
  const key = notificationPreferencesKey(options);
  const preference = useQuery({
    queryKey: key,
    enabled: Boolean(options.userId) && options.enabled !== false,
    queryFn: ({ signal }) =>
      communityRequest<NotificationPreferences>(
        options,
        "notifications/preferences",
        "GET",
        undefined,
        signal,
      ),
    retry: false,
  });
  const update = useMutation({
    mutationFn: (eventReminders: boolean) =>
      communityRequest<NotificationPreferences>(options, "notifications/preferences", "PATCH", {
        eventReminders,
      }),
    onSuccess: (saved) => client.setQueryData(key, saved),
  });
  return { preference, update };
}
