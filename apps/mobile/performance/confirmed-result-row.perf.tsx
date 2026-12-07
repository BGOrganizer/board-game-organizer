import type { PlannedTableResponse, TableLeaderboardResponse } from "@board-game-organizer/schemas";
import { tableLeaderboardQuery } from "@board-game-organizer/shared";
import { measureRenders } from "@callstack/reassure-measure";
import {
  defaultScheduler,
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, screen, userEvent } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { EventTableResults } from "@/components/events/EventTableResults";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import {
  installNativePopoverMeasurements,
  pressMeasuredPopover,
} from "@/test/nativePopoverGeometry";
import { plannedTable } from "../../web/src/test-fixtures/eventRecords";
import { assertRenderMeasurement } from "./assertRenderMeasurement";
import { renderCommitBudgets } from "./renderCommitBudgets";

const access = vi.hoisted(() => ({
  apiUrl: "https://confirmed-row-perf.test",
  userId: "owner",
  enabled: false,
  getToken: async () => null,
}));
vi.mock("@/lib/useCommunityApi", () => ({ useCommunityApi: () => access }));

const fullRow =
  "Confirmed results: retain the open player's rating through an authoritative update";
const isolatedPopover =
  "EventPlayerRatingPopover: retain the current rating popover through an authoritative update";

it(fullRow, async () => {
  const table: PlannedTableResponse = {
    ...plannedTable,
    eventStatus: "CONFIRMED",
    gamesDetail: [],
    confirmed: { gameId: 1, playerIds: ["owner"], startsAt: "2030-06-03T18:00:00Z" },
  };
  const initial: TableLeaderboardResponse = {
    gameId: 1,
    scope: "GLOBAL",
    items: [
      {
        userId: "owner",
        name: "Owner Player",
        username: "owner",
        avatarUrl: null,
        score: 1250,
        provisional: true,
        gamesPlayed: 8,
        gamesWon: 3,
        nd: 1,
      },
    ],
    nextCursor: null,
  };
  const query = tableLeaderboardQuery(access, table.eventId, table.id, 1, ["owner"]);
  const client = new QueryClient();
  const publish = (page: TableLeaderboardResponse) =>
    client.setQueryData(query.queryKey, { pages: [page], pageParams: [""] });
  function Providers({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <NativeTestProviders>{children}</NativeTestProviders>
      </QueryClientProvider>
    );
  }
  await installNativePopoverMeasurements();
  notifyManager.setScheduler(queueMicrotask);
  try {
    const measured = await measureRenders(<EventTableResults table={table} />, {
      wrapper: Providers,
      beforeEach: () => {
        client.clear();
        publish(initial);
      },
      scenario: async () => {
        expect(screen.getByText("@owner")).toBeVisible();
        const popover = screen.queryByRole("button", { name: "Global ranking: @owner" });
        if (popover) await pressMeasuredPopover(popover);
        else
          await userEvent.setup().press(screen.getByRole("button", { name: "@owner, Score: ND" }));
        expect(screen.getByText("1,250")).toBeVisible();
        expect(screen.getAllByLabelText("Provisional rating").length).toBeGreaterThan(0);
        await act(() => {
          publish({
            ...initial,
            items: [{ ...initial.items[0], score: 1400, provisional: false }],
          });
        });
        expect(screen.getByText("1,400")).toBeVisible();
        expect(screen.queryByText("1,250")).toBeNull();
        expect(screen.queryAllByLabelText("Provisional rating")).toHaveLength(0);
        expect(screen.queryByText("Rating before")).toBeNull();
      },
    });
    // The historical checkout still has the original scenario key and the same ceiling.
    assertRenderMeasurement(
      measured,
      Object.hasOwn(renderCommitBudgets, fullRow) ? fullRow : isolatedPopover,
    );
  } finally {
    notifyManager.setScheduler(defaultScheduler);
    client.clear();
    vi.restoreAllMocks();
  }
});
