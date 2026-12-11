import type { PlannedTableResponse, TableLeaderboardPlayer } from "@board-game-organizer/schemas";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { plannedTable } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { messages as italian } from "../../../../../../messages/it.js";
import { EventTableResultRow } from "../EventTableResultRow";

const finalTable = {
  ...plannedTable,
  eventStatus: "TERMINATED",
  groupId: "group",
  confirmed: { gameId: 1, playerIds: ["player", "other", "nd"], startsAt: plannedTable.createdAt },
  results: {
    entries: [
      { userId: "player", score: "8", rank: 1 },
      { userId: "other", score: "4", rank: 2 },
      { userId: "nd", score: null, rank: null },
    ],
    lowerWins: false,
    tieBreaks: [],
    finalizedAt: plannedTable.createdAt,
  },
  ratingChanges: [{ userId: "player", score: 1234.5, delta: 34.5, provisional: true }],
  groupRatingChanges: [{ userId: "player", score: 678.25, delta: -21.75, provisional: false }],
} satisfies PlannedTableResponse;
const current: TableLeaderboardPlayer = {
  userId: "player",
  name: "Player",
  avatarUrl: null,
  score: 9999,
  provisional: false,
  gamesPlayed: 5,
  gamesWon: 1,
  nd: 0,
};
function row(
  table: PlannedTableResponse = finalTable,
  live?: TableLeaderboardPlayer,
  userId = "player",
) {
  const result = table.results?.entries.find((entry) => entry.userId === userId);
  return (
    <ol>
      <EventTableResultRow
        table={table}
        player={{
          userId,
          key: userId,
          name: "Player",
          avatarUrl: null,
          email: null,
          profileLoaded: true,
          rank: result?.rank,
          score: result?.score,
        }}
        name="@player"
        current={live}
      />
    </ol>
  );
}

function open() {
  const button = screen.getByRole("button", { name: /Rating details.*@player/ });
  fireEvent.click(button);
  return within(screen.getByRole("group", { name: /Rating details.*@player/ }));
}

it("expands both historical scopes with direction and ignores incoming current ratings", () => {
  renderWithI18n(row(finalTable, current));
  expect(screen.queryByText("1,234.5")).toBeNull();
  const details = open();
  expect(details.getByText("Global").querySelector(".lucide-globe")).toBeTruthy();
  expect(details.getByText("Group").querySelector(".lucide-users-round")).toBeTruthy();
  for (const value of ["1,200", "1,234.5", "+34.5", "700", "678.25", "-21.75"])
    expect(details.getByText(value)).toBeVisible();
  expect(details.getByRole("img", { name: "Provisional rating" })).toBeVisible();
  expect(details.queryByText("9,999")).toBeNull();
});

it.each([{ groupId: null }, { groupId: "group", sharedResultsOnly: true }])(
  "exposes only GLOBAL for personal/shared-final access %j",
  (privacy) => {
    renderWithI18n(row({ ...finalTable, ...privacy }));
    const details = open();
    expect(details.getByText("Global")).toBeVisible();
    expect(details.queryByText("Group")).toBeNull();
    expect(details.queryByText("678.25")).toBeNull();
  },
);

it.each<[string, Partial<PlannedTableResponse>]>([
  ["disabled", { rankingEnabled: false }],
  [
    "all ND",
    {
      results: { ...finalTable.results, entries: [{ userId: "player", score: null, rank: null }] },
    },
  ],
  [
    "one finisher",
    { results: { ...finalTable.results, entries: [{ userId: "player", score: "8", rank: 1 }] } },
  ],
])("retains the not-updated state for %s", (_state, patch) => {
  renderWithI18n(row({ ...finalTable, ...patch }));
  const details = open();
  expect(details.getAllByText("Ranking not updated")).toHaveLength(2);
  expect(details.queryByText("Rating before")).toBeNull();
  expect(details.queryByText("Rating change")).toBeNull();
});

it.each<[string, Partial<PlannedTableResponse>]>([
  ["missing deltas", { ratingChanges: [] }],
  ["missing results", { results: undefined }],
  ["unknown rating policy", { rankingEnabled: undefined }],
])("retains unavailable historical state for %s", (_state, patch) => {
  renderWithI18n(row({ ...finalTable, groupId: null, ...patch }));
  const details = open();
  expect(details.getByText("Historical ranking unavailable")).toBeVisible();
  expect(details.queryByText("Ranking not updated")).toBeNull();
});

it("preserves a rated ND player's immutable zero delta without inventing a score", () => {
  renderWithI18n(
    row(
      {
        ...finalTable,
        ratingChanges: [{ userId: "nd", score: 500, delta: 0, provisional: false }],
      },
      undefined,
      "nd",
    ),
  );
  expect(screen.getByRole("button", { name: /Score.*ND/ })).toBeVisible();
  const details = open();
  expect(details.getAllByText("500")).toHaveLength(2);
  expect(details.getByText("0").querySelector(".lucide-minus")).toBeTruthy();
  expect(details.queryByRole("img", { name: "Provisional rating" })).toBeNull();
});

it("shows current ratings with ND and no position, historical values or delta, even with a score draft", () => {
  renderWithI18n(
    row(
      { ...finalTable, eventStatus: "CONFIRMED" },
      {
        ...current,
        globalRating: { score: 600, provisional: false },
        groupRating: { score: 400, provisional: true },
      },
    ),
  );
  expect(screen.getByRole("button", { name: /Score.*ND/ })).toBeVisible();
  expect(screen.queryByRole("img", { name: /Position/ })).toBeNull();
  expect(screen.queryByText("Winner")).toBeNull();
  const details = open();
  expect(details.getByText("600")).toBeVisible();
  expect(details.getByText("400")).toBeVisible();
  expect(details.getByRole("img", { name: "Provisional rating" })).toBeVisible();
  for (const text of ["Rating before", "Rating after", "Rating change", "→"])
    expect(details.queryByText(text)).toBeNull();
});

it("keeps unavailable current state distinct from missing history", () => {
  renderWithI18n(row({ ...finalTable, eventStatus: "CONFIRMED", groupId: null }));
  const details = open();
  expect(details.getByText("Ranking unavailable")).toBeVisible();
  expect(details.queryByText("Historical ranking unavailable")).toBeNull();
});

it("reuses Italian scope labels and locale-aware historical number formatting", () => {
  const i18n = setupI18n({ locale: "it", messages: { it: italian } });
  render(<I18nProvider i18n={i18n}>{row()}</I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Dettagli del rating.*@player/ }));
  const details = within(screen.getByRole("group", { name: /Dettagli del rating.*@player/ }));
  expect(details.getByText("Gruppo")).toBeVisible();
  expect(details.getByText("Globale")).toBeVisible();
  expect(
    details.getByText(new Intl.NumberFormat("it", { maximumFractionDigits: 2 }).format(1234.5)),
  ).toBeVisible();
  expect(details.getByText("+34,5")).toBeVisible();
});
