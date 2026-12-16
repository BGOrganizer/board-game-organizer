import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { plannedEvent, seat } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";
import { messages as en } from "../../../../../../messages/en.js";
import { messages as itMessages } from "../../../../../../messages/it.js";
import { EventCard } from "../EventCard";
import { EventDetailsCard } from "../EventDetailsCard";

afterEach(() => vi.unstubAllGlobals());
async function close() {
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
it("opens the unified Event with normal-flow horizontal artwork, never an implicit organizer seat", () => {
  renderWithI18n(<EventCard event={plannedEvent} />);
  const link = screen.getByRole("link", { name: "Open event: Friday games" });
  expect(link.getAttribute("href")).toBe(`/events/${plannedEvent.id}`);
  expect(
    screen.getByText("1 Table").parentElement?.querySelector("svg.lucide-dices"),
  ).not.toBeNull();
  const image = link.closest(".card")?.querySelector("img");
  for (const token of ["h-full", "w-full", "rounded-xl", "object-contain"])
    expect(image?.classList.contains(token)).toBe(true);
  expect(image?.closest(".size-24")?.className).toContain("relative");
  for (const name of ["Accepted participant", "Confirmed player", "Admin"])
    expect(screen.queryByRole("button", { name })).toBeNull();
  expect(screen.queryByText("June 3, 2030")).toBeNull();
});
it.each([0, 1, 2])("localizes %s Table(s) and keeps Group · count on the second row", (count) => {
  const i18n = setupI18n({ locale: "it", messages: { it: itMessages, en } });
  renderWithI18n(
    <I18nProvider i18n={i18n}>
      <EventCard
        context="group"
        event={{ ...plannedEvent, groupId: "group", groupName: "Club", tableCount: count }}
      />
    </I18nProvider>,
  );
  const group = screen.getByText("Club"),
    tables = screen.getByText(`${count} ${count === 1 ? "Tavolo" : "Tavoli"}`);
  expect(group.parentElement?.querySelector("svg.lucide-users-round")).not.toBeNull();
  expect(group.parentElement?.nextElementSibling?.textContent).toBe("·");
  expect(group.compareDocumentPosition(tables) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toContain("?fromGroup=group");
});
it("keeps all own states cumulative, compact, informational and outside navigation", async () => {
  const fetcher = vi.fn(),
    navigate = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  renderWithI18n(
    <EventCard
      event={{
        ...plannedEvent,
        canManage: true,
        managementRole: "admin",
        myDemonstrator: true,
        myRegistrations: [
          { ...seat("owner"), position: "WAITING" },
          { ...seat("owner"), tableId: "other", kind: "INVITATION", status: "PENDING" },
        ],
      }}
    />,
  );
  screen.getByRole("link").addEventListener("click", navigate);
  for (const name of ["Roles and participation", "Planning", "Private event", "Settings"]) {
    const button = screen.getByRole("button", { name });
    expect(button.closest("a")).toBeNull();
    expect(button.parentElement?.className).toContain("justify-end");
    expect(button.querySelector(".size-7.bg-default")).not.toBeNull();
    expect(button.querySelector("svg.size-4")).not.toBeNull();
    expect(button.className).toContain("min-h-11 min-w-11");
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    if (name === "Roles and participation") {
      const intro = within(dialog).getByText("Your roles in this event:");
      expect(intro.nextElementSibling).toBe(within(dialog).getByRole("list"));
      for (const role of [
        "Admin",
        "Demonstrator",
        "Participant on the waiting list",
        "Participant with pending invitation",
      ])
        expect(within(dialog).getByText(role)).not.toBeNull();
    }
    await close();
  }
  expect(
    screen
      .getByRole("button", { name: "Roles and participation" })
      .querySelector(".lucide-id-card"),
  ).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Confirmed player" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});
it.each(["moderator", undefined] as const)(
  "does not invent a known management role (%s)",
  async (managementRole) => {
    renderWithI18n(<EventCard event={{ ...plannedEvent, canManage: true, managementRole }} />);
    fireEvent.click(screen.getByRole("button", { name: "Roles and participation" }));
    const dialog = await screen.findByRole("dialog");
    expect(Boolean(within(dialog).queryByText("Your roles in this event:"))).toBe(
      Boolean(managementRole),
    );
    expect(Boolean(within(dialog).queryByText("Moderator"))).toBe(Boolean(managementRole));
    expect(within(dialog).queryByText("Admin")).toBeNull();
    expect(within(dialog).queryByText("Management")).toBeNull();
  },
);
it("never makes a historical author an accepted participant or current manager", () => {
  renderWithI18n(
    <EventCard
      event={{
        ...plannedEvent,
        role: "admin",
        canManage: false,
        managementRole: "admin",
        myRegistrations: [],
      }}
    />,
  );
  for (const name of ["Admin", "Management", "Accepted participant"])
    expect(screen.queryByRole("button", { name })).toBeNull();
});
it("suppresses stale private roles while retaining four ordinary information controls", () => {
  renderWithI18n(
    <EventCard
      event={{
        ...plannedEvent,
        readOnly: true,
        canManage: true,
        managementRole: "admin",
        myDemonstrator: true,
        myRegistrations: [
          seat("owner"),
          { ...seat("owner"), kind: "INVITATION", status: "PENDING" },
        ],
      }}
    />,
  );
  expect(screen.getAllByRole("button")).toHaveLength(4);
  for (const name of ["Planning", "Private event", "Roles and participation", "Settings"])
    expect(screen.getByRole("button", { name })).not.toBeNull();
});
it("does not relabel historical pending SELF requests as invitations or change their consent", async () => {
  const registrations = [
    { ...seat("owner"), position: "SEATED" as const },
    { ...seat("owner"), tableId: "second", kind: "SELF" as const, status: "PENDING" as const },
  ];
  renderWithI18n(<EventCard event={{ ...plannedEvent, myRegistrations: registrations }} />);
  fireEvent.click(screen.getByRole("button", { name: "Roles and participation" }));
  expect(await screen.findByText("Accepted participant")).not.toBeNull();
  expect(screen.queryByRole("button", { name: /Participant with pending invitation/ })).toBeNull();
  expect(registrations[1].status).toBe("PENDING");
  expect(registrations[1].kind).toBe("SELF");
});
it("retains an invitation at the public cutoff without offering a stale reply", async () => {
  renderWithI18n(
    <EventCard
      event={{
        ...plannedEvent,
        groupType: "PUBLIC",
        bookingClosesAt: "2000-01-01T00:00:00Z",
        myRegistrations: [{ ...seat("owner"), kind: "INVITATION", status: "PENDING" }],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Roles and participation" }));
  expect(await screen.findByText("Participant with pending invitation")).not.toBeNull();
  expect(screen.queryByText("Open details to accept or decline your invitation.")).toBeNull();
});
it("keeps Group identity loading instead of inventing a name", () => {
  renderWithI18n(<EventCard event={{ ...plannedEvent, groupId: "group", groupName: null }} />);
  expect(screen.getByLabelText("Loading…")).not.toBeNull();
  expect(screen.getByText("1 Table")).not.toBeNull();
});
it.each([
  ["PLANNING", EventCard],
  ["CONFIRMED", EventCard],
  ["TERMINATED", EventCard],
  ["CONFIRMED", EventDetailsCard],
  ["TERMINATED", EventDetailsCard],
] as const)("keeps the %s schedule inside the status popover of %s", async (status, Card) => {
  const planning = status === "PLANNING",
    label = planning ? "Planning" : status === "CONFIRMED" ? "Confirmed" : "Terminated";
  renderWithI18n(
    <Card
      event={{
        ...plannedEvent,
        status,
        participantCount: 3,
        locations: [
          ...plannedEvent.locations,
          {
            ...plannedEvent.locations[0],
            id: "second",
            name: "Second venue",
            address: "Second address",
          },
        ],
        dates: [...plannedEvent.dates, { id: "second", day: "2030-06-04", startTime: "21:30" }],
        confirmed: planning
          ? undefined
          : {
              dateId: "second",
              locationId: plannedEvent.locations[0].id,
              at: plannedEvent.createdAt,
            },
      }}
    />,
  );
  const button = screen.getByRole("button", { name: label });
  expect(
    button.querySelector(
      planning
        ? ".lucide-calendar-clock"
        : status === "CONFIRMED"
          ? ".lucide-calendar-check"
          : ".lucide-flag",
    ),
  ).not.toBeNull();
  expect(button.className).toContain(
    planning ? "text-warning" : status === "CONFIRMED" ? "text-muted" : "text-accent",
  );
  fireEvent.click(button);
  const state = await screen.findByRole("dialog");
  expect(within(state).queryByText("Players: 3")).toBeNull();
  expect(state.querySelectorAll("time")).toHaveLength(planning ? 0 : 2);
  expect(Boolean(within(state).queryByText("Via Roma 1"))).toBe(!planning);
  expect(within(state).queryByText("Second address")).toBeNull();
  expect(within(state).queryByText("June 3, 2030")).toBeNull();
  if (!planning) {
    expect(within(state).getByText("Date and time:")).toHaveClass("font-bold");
    expect(within(state).getByText("Location:")).toHaveClass("font-bold");
    expect(within(state).getByText("June 4, 2030")).not.toBeNull();
    expect(state.querySelector('time[datetime="2030-06-04T21:30Z"]')).not.toBeNull();
  }
  await close();
  expect(screen.queryByRole("button", { name: /^Dates and times:/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Locations:/ })).toBeNull();
});
it("shows absent finalized schedule options without using an unselected alternative", async () => {
  renderWithI18n(<EventCard event={{ ...plannedEvent, status: "CONFIRMED" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Confirmed" }));
  expect(await screen.findByText("No date selected")).not.toBeNull();
  expect(screen.getByText("No location selected")).not.toBeNull();
});
it("retains known draft information while hiding unverified roles and locking its controls", () => {
  renderWithI18n(
    <EventCard
      event={{
        ...plannedEvent,
        canManage: true,
        managementRole: "admin",
        myDemonstrator: true,
        optimistic: { draftId: "draft", phase: "saving" },
      }}
    />,
  );
  const card = screen.getByRole("link", { name: `Open event: ${plannedEvent.name}` });
  expect(card).toHaveAttribute("aria-disabled", "true");
  expect(card).not.toHaveAttribute("href");
  expect(card.closest(".opacity-55")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Admin" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Demonstrator" })).toBeNull();
  const planning = screen.getByLabelText("Planning");
  expect(planning.closest("[inert]")).not.toBeNull();
  expect(screen.getByText("1 Table")).toBeTruthy();
  expect(screen.queryByRole("status", { name: "Saving" })).toBeNull();
});
