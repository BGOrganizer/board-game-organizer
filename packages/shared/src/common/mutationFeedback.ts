import type { CommunityFeedbackAction } from "../community/communityFeedback";

export type MutationFeedbackAction =
  | CommunityFeedbackAction
  | "follow"
  | "unfollow"
  | "unfriend"
  | "friend_request"
  | "cancel_friend_request"
  | "accept_friend_request"
  | "reject_friend_request"
  | "block"
  | "unblock"
  | "sync_contacts"
  | "disconnect_bgg"
  | "link_bgg"
  | "sync_bgg"
  | "refresh_saved_changes"
  | "verify_saved_changes"
  | "send_event_chat_message"
  | "publish_event_wall_post"
  | "react_to_event_wall_post"
  | "delete_event_wall_post"
  | "add_event_wall_comment"
  | "claim_invite"
  | "create_invite"
  | "add_favorite_location"
  | "remove_favorite_location"
  | "create_match"
  | "update_match"
  | "set_match_choice"
  | "create_match_status"
  | "replan_match"
  | "register_match_results"
  | "delete_match"
  | "leave_match"
  | "remove_match_player"
  | "request_match_join"
  | "approve_match_join"
  | "accept_match_invitation"
  | "decline_match_invitation"
  | "create_group"
  | "update_group"
  | "delete_group"
  | "leave_group"
  | "remove_group_invitation"
  | "accept_group_invitation"
  | "decline_group_invitation"
  | "read_notification"
  | "read_all_notifications"
  | "delete_notification"
  | "delete_all_notifications";

export interface MutationFeedback {
  onOptimisticUpdate?: (action: MutationFeedbackAction) => void;
  onSuccess?: (action: MutationFeedbackAction) => void;
  onError?: (
    error: Error,
    action: MutationFeedbackAction,
    options?: { rolledBack?: boolean },
  ) => void;
}
