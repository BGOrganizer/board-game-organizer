import type { ClientRecordState } from "@board-game-organizer/shared";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { EventCard } from "@/components/events/EventCard";
import { GroupCard } from "@/components/groups/GroupCard";
import { groupRecord, plannedEvent } from "@/test-fixtures/eventRecords";
import { renderWithI18n } from "@/test-utils";

it.each(["group", "event"] as const)(
  "retains %s facts and the footer through save, verification, failure and success",
  (kind) => {
    const card = (phase?: ClientRecordState["phase"]) => {
      const optimistic = phase ? { draftId: "draft", phase } : undefined;
      return kind === "group" ? (
        <GroupCard group={{ ...groupRecord, optimistic }} />
      ) : (
        <EventCard event={{ ...plannedEvent, optimistic }} />
      );
    };
    const view = renderWithI18n(card());
    const footer = view.container.querySelector('[data-slot="card-controls"]');
    const footerClasses = footer?.className;
    expect(footer).not.toBeNull();
    const fact = kind === "group" ? "1 Member" : "1 Table";
    const info = kind === "group" ? "Private" : "Planning";
    const infoNode = screen.getByLabelText(info);
    const infoParent = infoNode.parentElement;
    for (const phase of ["saving", "verifying", "failed"] as const) {
      view.rerender(card(phase));
      const pending = phase !== "failed";
      expect(view.container.querySelector('[data-slot="card-controls"]')).toBe(footer);
      expect(footer?.className).toBe(footerClasses);
      expect(screen.getByLabelText(info)).toBe(infoNode);
      expect(infoNode.parentElement).toBe(infoParent);
      expect(screen.getByText(fact)).toBeTruthy();
      if (pending) expect(screen.queryByRole("status")).toBeNull();
      else expect(screen.getByRole("status", { name: "Not saved" })).toBeVisible();
      // Draft projections must not turn a proposed creator into verified authority.
      expect(screen.queryByRole("button", { name: "Admin" })).toBeNull();
      expect(footer?.hasAttribute("inert")).toBe(pending);
      const navigation = screen.getByRole("link");
      expect(navigation.getAttribute("aria-disabled")).toBe(String(pending));
      expect(Boolean(navigation.closest(".opacity-55"))).toBe(pending);
      expect(navigation.hasAttribute("href")).toBe(!pending);
      if (pending) {
        fireEvent.click(infoNode);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.queryByRole("button", { name: "Check saved changes" })).toBeNull();
      }
    }
    view.rerender(card());
    expect(view.container.querySelector('[data-slot="card-controls"]')).toBe(footer);
    expect(footer?.hasAttribute("inert")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(fact)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("aria-disabled")).toBe("false");
  },
);
