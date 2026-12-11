import type { NotificationKind } from "@board-game-organizer/schemas";
import { render, screen } from "@testing-library/react-native";
import { CalendarClock, UserRoundCheck } from "lucide-react-native";
import { expect, it } from "vitest";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import { NotificationKindIcon } from "../NotificationKindIcon";

it.each([
  "group_membership_accepted",
  "group_membership_rejected",
  "group_membership_changed",
  "group_review_approved",
  "group_review_rejected",
  "event_date_added",
  "event_date_removed",
  "event_date_updated",
  "event_location_added",
  "event_location_removed",
  "event_location_updated",
  "event_planning_mode_changed",
  "event_player_preference_changed",
  "event_date_proposals_enabled",
  "event_date_proposals_disabled",
  "event_location_proposals_enabled",
  "event_location_proposals_disabled",
  "event_table_added",
  "event_table_removed",
  "table_game_added",
  "table_game_removed",
  "table_game_updated",
  "table_game_proposals_enabled",
  "table_game_proposals_disabled",
  "table_ranking_enabled",
  "table_ranking_disabled",
  "table_player_count_changed",
  "table_invitation_accepted",
  "table_invitation_declined",
] as const)("renders the real native icon for additive kind %s", async (kind) => {
  await render(<NotificationKindIcon kind={kind} />, { wrapper: NativeTestProviders });
  expect(
    screen.container.queryAll(
      (node) => node.type.startsWith("RNSVG") && Number(node.props.bbWidth) === 20,
    ).length,
  ).toBeGreaterThan(0);
});

// Compare actual Lucide native geometry, without replacing an icon or theme provider.
const paths = () =>
  screen.container.queryAll((node) => node.type === "RNSVGPath").map((node) => node.props.d);
it.each([
  ["group_membership_changed", UserRoundCheck],
  ["future_additive_notice" as NotificationKind, CalendarClock],
] as const)("keeps a valid glyph for %s", async (kind, ExpectedIcon) => {
  const view = await render(<NotificationKindIcon kind={kind} size={24} />, {
    wrapper: NativeTestProviders,
  });
  const actual = paths();
  expect(actual.length).toBeGreaterThan(0);
  await view.rerender(<ExpectedIcon size={24} />);
  expect(paths()).toEqual(actual);
});
