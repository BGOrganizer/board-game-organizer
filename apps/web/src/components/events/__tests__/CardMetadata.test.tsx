import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { ScheduleOptionsPopover } from "@/components/common/ui/ScheduleOptionsPopover";
import { GroupCard } from "@/components/groups/GroupCard";
import { groupRecord, plannedEvent, plannedTable } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { messages as en } from "../../../../../../messages/en.js";
import { messages as itCatalog } from "../../../../../../messages/it.js";
import { EventCard } from "../EventCard";
import { EventTableCard } from "../EventTableCard";
import { EventTableSchedulePopover } from "../EventTableSchedulePopover";

vi.mock("@/lib/useCommunityApi", () => ({ useCommunityApi: () => ({ userId: "owner" }) }));
function localized(ui: ReactElement, locale: "en" | "it") {
  return renderWithI18n(
    <I18nProvider i18n={setupI18n({ locale, messages: { en, it: itCatalog } })}>{ui}</I18nProvider>,
  );
}
it.each(["en", "it"] as const)(
  "localizes confirmed Table cards and standalone schedule popovers in %s",
  async (locale) => {
    const schedule = {
      localStartsAt: "2030-06-03T18:15",
      location: plannedEvent.locations[0],
      dateCount: 2,
      locationCount: 1,
      timeZone: "Europe/Rome",
      dates: [
        { id: "one", localStartsAt: "2030-06-03T18:15" },
        { id: "two", localStartsAt: "2030-06-04T20:45" },
      ],
      locations: plannedEvent.locations,
    };
    const table = {
      ...plannedTable,
      groupId: groupRecord.id,
      groupName: groupRecord.name,
      seatedCount: 2,
      eventStatus: "CONFIRMED" as const,
      confirmed: { gameId: 1, playerIds: ["owner", "guest"], startsAt: "2030-06-03T16:15:00Z" },
      eventSchedule: schedule,
    };
    const card = localized(<EventTableCard table={table} />, locale);
    expect(
      screen.getByText(locale === "it" ? "2/4 partecipanti" : "2/4 participants"),
    ).not.toBeNull();
    expect(
      screen.getByText(groupRecord.name).parentElement?.querySelector("svg.lucide-users-round"),
    ).not.toBeNull();
    expect(
      screen
        .getByText(plannedTable.eventName)
        .parentElement?.querySelector("svg.lucide-calendar-days"),
    ).not.toBeNull();
    const dates = `${locale === "it" ? "Date e Orari" : "Dates and times"}: Chess`;
    const locations = `${locale === "it" ? "Luoghi" : "Locations"}: Chess`;
    expect(screen.queryByRole("button", { name: dates })).toBeNull();
    expect(screen.queryByRole("button", { name: locations })).toBeNull();
    expect(
      screen.getByRole("button", {
        name: `${locale === "it" ? "Giochi da tavolo" : "Board games"}: Chess`,
      }),
    ).toBeVisible();
    card.unmount();
    localized(
      <>
        <EventTableSchedulePopover table={table} kind="dates" />
        <EventTableSchedulePopover table={table} kind="locations" />
      </>,
      locale,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: `${locale === "it" ? "Date e Orari" : "Dates and times"}: Chess`,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    for (const date of schedule.dates.slice(0, 1)) {
      expect(
        within(dialog).getByText(
          new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
            new Date(`${date.localStartsAt}Z`),
          ),
        ),
      ).not.toBeNull();
      expect(
        within(dialog).getByText(
          new Intl.DateTimeFormat(locale, {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "UTC",
          }).format(new Date(`${date.localStartsAt}Z`)),
        ),
      ).not.toBeNull();
    }
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(
      screen.getByRole("button", {
        name: `${locale === "it" ? "Luoghi" : "Locations"}: Chess`,
      }),
    );
    expect(await screen.findByText("Via Roma 1")).not.toBeNull();
    expect(screen.queryByText("Club venue")).toBeNull();
    expect(screen.queryByText("Europe/Rome")).toBeNull();
  },
);
it("shares Group/Event/Table title typography and keeps Group metadata at the same body size", () => {
  const group = {
    ...groupRecord,
    location: plannedEvent.locations[0],
    memberCount: 4,
    eventCount: 2,
  };
  renderWithI18n(
    <>
      <GroupCard group={group} />
      <EventCard event={plannedEvent} />
      <EventTableCard table={plannedTable} />
    </>,
  );
  const titles = [group.name, plannedEvent.name, "Table #1"].map(
    (name) => screen.getAllByText(name).find((e) => e.className.includes("font-semibold"))!,
  );
  expect(new Set(titles.map((title) => title.className)).size).toBe(1);
  expect(
    titles[0].parentElement?.previousElementSibling?.classList.contains("lucide-users-round"),
  ).toBe(true);
  const card = screen.getByRole("link", { name: `Open group: ${group.name}` });
  for (const label of ["4 Members", "2 Events"])
    expect(
      within(card.closest(".card") as HTMLElement)
        .getByText(label)
        .closest(".text-sm"),
    ).not.toBeNull();
});
it.each(["dates", "locations"] as const)(
  "distinguishes missing cached %s from known empty or single options",
  async (kind) => {
    const q = renderWithI18n(
      <ScheduleOptionsPopover name="Event" kind={kind} planning rows={undefined} />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: `${kind === "dates" ? "Dates and times" : "Locations"}: Event`,
      }),
    );
    expect((await screen.findByRole("dialog")).querySelectorAll(".skeleton")).toHaveLength(1);
    q.rerender(<ScheduleOptionsPopover name="Event" kind={kind} planning rows={[]} />);
    expect(
      await screen.findByText(kind === "dates" ? "No date selected" : "No location selected"),
    ).toBeTruthy();
    q.rerender(
      <ScheduleOptionsPopover
        name="Event"
        kind={kind}
        planning
        rows={
          kind === "dates"
            ? [{ id: "date", date: { startsAt: "2030-06-03T20:00Z", timeZone: "UTC" } }]
            : [{ id: "venue", location: plannedEvent.locations[0] }]
        }
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelectorAll("time")).toHaveLength(kind === "dates" ? 2 : 0);
    if (kind === "locations") expect(within(dialog).getByText("Via Roma 1")).toBeTruthy();
  },
);
