import {
  communityFeedbackMessages,
  type MutationFeedback,
  type MutationFeedbackAction,
} from "@board-game-organizer/shared";
import { useThemeColor } from "heroui-native/hooks";
import { Toast, useToast } from "heroui-native/toast";
import { CircleAlert, CircleCheck } from "lucide-react-native";
import { createElement, useMemo } from "react";
import { View } from "react-native";
import { useT } from "@/lib/i18n";

function FeedbackIcon({ variant }: { variant: "success" | "danger" }) {
  const color = useThemeColor(variant);
  return createElement(variant === "success" ? CircleCheck : CircleAlert, { size: 18, color });
}

export function useMutationFeedback(): MutationFeedback {
  const t = useT();
  const { toast } = useToast();

  return useMemo(() => {
    const messages: Record<MutationFeedbackAction, { success: string; error: string }> = {
      ...communityFeedbackMessages(t),
      follow: { success: t("User followed"), error: t("Could not follow user") },
      unfollow: { success: t("User unfollowed"), error: t("Could not unfollow user") },
      unfriend: { success: t("Friend removed"), error: t("Could not remove friend") },
      friend_request: {
        success: t("Friend request sent"),
        error: t("Could not send friend request"),
      },
      cancel_friend_request: {
        success: t("Friend request cancelled"),
        error: t("Could not cancel friend request"),
      },
      accept_friend_request: {
        success: t("Friend request accepted"),
        error: t("Could not accept friend request"),
      },
      reject_friend_request: {
        success: t("Friend request rejected"),
        error: t("Could not reject friend request"),
      },
      block: { success: t("User blocked"), error: t("Could not block user") },
      unblock: { success: t("User unblocked"), error: t("Could not unblock user") },
      sync_contacts: {
        success: t("Contacts synchronized"),
        error: t("Could not synchronize contacts"),
      },
      refresh_saved_changes: {
        success: t("Changes refreshed"),
        error: t("Changes were saved, but could not be refreshed. Refresh to see the latest data."),
      },
      verify_saved_changes: {
        success: t("Changes refreshed"),
        error: t(
          "Could not verify whether this action was saved. Check the current state before retrying.",
        ),
      },
      read_notification: {
        success: t("Notifications"),
        error: t("Could not mark notification as read"),
      },
      read_all_notifications: {
        success: t("Notifications"),
        error: t("Could not mark notifications as read"),
      },
      link_bgg: {
        success: t("BoardGameGeek connection requested"),
        error: t("Could not link BoardGameGeek account"),
      },
      sync_bgg: {
        success: t("BoardGameGeek synchronization requested"),
        error: t("Could not synchronize BoardGameGeek collection"),
      },
      disconnect_bgg: {
        success: t("BoardGameGeek disconnected"),
        error: t("Could not disconnect BoardGameGeek"),
      },
      send_event_chat_message: { success: t("Message added"), error: t("Could not send message") },
      publish_event_wall_post: { success: t("Post added"), error: t("Could not publish post") },
      react_to_event_wall_post: {
        success: t("Reaction updated"),
        error: t("Could not update reaction"),
      },
      delete_event_wall_post: { success: t("Post removed"), error: t("Could not delete post") },
      add_event_wall_comment: { success: t("Comment added"), error: t("Could not send comment") },
      claim_invite: {
        success: t("Invite accepted"),
        error: t("Could not claim this invite. Try again."),
      },
      create_invite: {
        success: t("Invite link created"),
        error: t("Could not create invite link"),
      },
      add_favorite_location: {
        success: t("Location added to favorites"),
        error: t("Could not add location to favorites"),
      },
      remove_favorite_location: {
        success: t("Location removed from favorites"),
        error: t("Could not remove location from favorites"),
      },
      create_match: { success: t("Match created"), error: t("Could not create match") },
      update_match: { success: t("Match updated"), error: t("Could not update match") },
      set_match_choice: { success: t("Choice saved"), error: t("Could not save choice") },
      create_match_status: { success: t("Match confirmed"), error: t("Could not confirm match") },
      replan_match: { success: t("Match back in planning"), error: t("Could not reopen match") },
      register_match_results: {
        success: t("Match registered"),
        error: t("Could not register match"),
      },
      delete_match: { success: t("Match deleted"), error: t("Could not delete match") },
      leave_match: { success: t("You left the match"), error: t("Could not leave match") },
      request_match_join: {
        success: t("Join request sent"),
        error: t("Could not request to join match"),
      },
      approve_match_join: {
        success: t("Join request approved"),
        error: t("Could not approve join request"),
      },
      remove_match_player: {
        success: t("Player removed from match"),
        error: t("Could not remove player from match"),
      },
      accept_match_invitation: {
        success: t("Match invitation accepted"),
        error: t("Could not accept match invitation"),
      },
      decline_match_invitation: {
        success: t("Match invitation declined"),
        error: t("Could not decline match invitation"),
      },
      create_group: { success: t("Group created"), error: t("Could not create group") },
      update_group: { success: t("Group updated"), error: t("Could not update group") },
      delete_group: { success: t("Group deleted"), error: t("Could not delete group") },
      leave_group: { success: t("Left group"), error: t("Could not leave group") },
      remove_group_invitation: {
        success: t("Person removed from group"),
        error: t("Could not remove person from group"),
      },
      accept_group_invitation: {
        success: t("Group invitation accepted"),
        error: t("Could not accept group invitation"),
      },
      decline_group_invitation: {
        success: t("Group invitation declined"),
        error: t("Could not decline group invitation"),
      },
      delete_notification: {
        success: t("Notification deleted"),
        error: t("Could not delete notification"),
      },
      delete_all_notifications: {
        success: t("All notifications deleted"),
        error: t("Could not delete all notifications"),
      },
    };

    const show = (message: string, variant: "success" | "danger", description?: string) =>
      toast.show({
        component: (props) =>
          createElement(
            Toast,
            { ...props, variant, className: "flex-row items-center gap-3" },
            createElement(FeedbackIcon, { variant }),
            createElement(
              View,
              { style: { flex: 1 } },
              createElement(Toast.Title, null, message),
              description && createElement(Toast.Description, null, description),
            ),
            createElement(Toast.Close, {
              accessibilityLabel: t("Dismiss notification"),
              testID: "dismiss-notification",
            }),
          ),
      });
    return {
      onOptimisticUpdate: (action) =>
        show(
          action === "sync_bgg" || action === "sync_contacts"
            ? t("Synchronization started")
            : action === "claim_invite"
              ? t("Invitation response submitted")
              : t("Change applied"),
          "success",
        ),
      onSuccess: (action) => show(messages[action].success, "success"),
      onError: (error, action, options) =>
        show(
          action === "ban_group_member" && error.message === "BAN_FROZEN_PARTICIPATION"
            ? t("This user is involved in a frozen public event and cannot be excluded.")
            : action === "link_bgg" && error.message === "BGG user not found"
              ? t("BGG user not found")
              : messages[action].error,
          "danger",
          options?.rolledBack ? t("Previous state restored.") : undefined,
        ),
    };
  }, [t, toast]);
}
