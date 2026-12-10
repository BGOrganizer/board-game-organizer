import {
  COMMUNITY_NOTIFICATION_KINDS,
  EVENT_NAVIGATION_NOTIFICATION_KINDS,
  type Notification,
  TABLE_PROPOSAL_NOTIFICATION_KINDS,
} from "@board-game-organizer/schemas";
import { describe, expect, it } from "vitest";
import { localizedNotificationText, notificationCopy } from "../notification-copy";

const base = {
  kind: "friend_request",
  title: "Historical title",
  description: "Original body",
  copy: { actorName: "Nome storico" },
} satisfies Pick<Notification, "kind" | "title" | "description" | "copy">;

describe("notification language", () => {
  const typed = new Set<Notification["kind"]>([
    "group_membership_requested",
    "group_membership_accepted",
    "group_membership_rejected",
    "group_review_requested",
    "group_review_approved",
    "group_review_rejected",
    ...EVENT_NAVIGATION_NOTIFICATION_KINDS,
    ...TABLE_PROPOSAL_NOTIFICATION_KINDS,
  ]);
  it.each(COMMUNITY_NOTIFICATION_KINDS)(
    "keeps both translations and frozen resource identity for %s",
    (kind) => {
      for (const locale of ["en", "it"] as const) {
        const copy = notificationCopy(kind, locale, "Actor", "Original event");
        expect(copy.title.length).toBeGreaterThan(0);
        if (typed.has(kind)) {
          expect(copy.description).toContain("Original event");
          expect(copy.description).not.toBe("Actor: Original event");
        } else expect(copy.description).toBe("Actor: Original event");
        expect(copy.href).toBe(
          kind.startsWith("group_") || kind.startsWith("organization_") ? "/groups" : "/events",
        );
      }
    },
  );
  it.each([
    ["event_agreement_ready", "Accordo Raggiunto", "È stato raggiunto l'accordo"],
    ["event_agreement_blocked", "Evento da verificare", "Controlla la pianificazione"],
    ["event_replanning", "Evento in pianificazione", "è stato riportato in fase di pianificazione"],
    ["event_terminated", "Evento terminato", "è terminato"],
    ["group_review_approved", "Verifica del gruppo accettata", "è stata accettata"],
    ["group_review_rejected", "Verifica del gruppo rifiutata", "è stata rifiutata"],
  ] as const)("uses the specified title and Italian message for %s", (kind, title, text) => {
    const copy = notificationCopy(kind, "it", "Marco", "Serata $&");
    expect(copy.title).toBe(title);
    expect(copy.description).toContain(text);
    expect(copy.description).toContain("Serata $&");
  });
  it("localizes new followers without changing their Contacts destination", () => {
    expect(notificationCopy("follow", "en", "Actor")).toEqual({
      title: "New follower",
      description: "Actor started following you.",
      href: "/contacts",
    });
    expect(notificationCopy("follow", "it", "Actor")).toEqual({
      title: "Nuovo follower",
      description: "Actor ha iniziato a seguirti.",
      href: "/contacts",
    });
  });
  it("uses the reviewed choice and original event name in both device locales", () => {
    const table = {
      ...base,
      kind: "table_game_proposal_accepted" as const,
      copy: {
        ...base.copy,
        resourceName: "Serata $&",
        tableNumber: 2,
        proposal: { label: "Hegemony" },
      },
    };
    expect(localizedNotificationText(table, "it")).toEqual({
      title: "Proposta di gioco accettata",
      description:
        "È stata accettata la proposta del gioco “Hegemony” per il tavolo #2 relativo all'evento “Serata $&”.",
    });
    expect(localizedNotificationText(table, "en").description).toBe(
      "The proposal to play “Hegemony” at table #2 of the event “Serata $&” was accepted.",
    );
    expect(
      notificationCopy("event_location_proposal_rejected", "it", "Actor", "Serata", undefined, {
        label: "Ludoteca",
      }).description,
    ).toBe("È stata rifiutata la proposta del luogo “Ludoteca” per l'evento “Serata”.");
    const date = { day: "2027-01-05", startTime: "16:00" };
    expect(
      notificationCopy("event_date_proposal_rejected", "it", "Actor", "Serata", undefined, date)
        .description,
    ).toContain("5 gen 2027 e ora 16:00");
    expect(
      notificationCopy("event_date_proposal_accepted", "en", "Actor", "Serata", undefined, date)
        .description,
    ).toContain("Jan 5, 2027 at 4:00 PM");
  });
  it("handles absent resources and rejects unsupported kinds", () => {
    expect(notificationCopy("table_invitation", "it", "Actor").description).toBe("Actor: ");
    expect(() => notificationCopy("unsupported" as never, "en", "Actor")).toThrow(
      "Unsupported notification kind",
    );
    expect(() => notificationCopy("unsupported" as never, "it", "Actor")).toThrow(
      "Unsupported notification kind",
    );
  });
  it("renders the recipient/device locale, never the actor locale or changed profile name", () => {
    expect(localizedNotificationText(base, "it")).toEqual({
      title: "Nuova richiesta di amicizia",
      description: "Nome storico ti ha inviato una richiesta di amicizia.",
    });
    expect(localizedNotificationText(base, "en")).toEqual({
      title: "New friend request",
      description: "Nome storico sent you a friend request.",
    });
    expect(base.title).toBe("Historical title");
  });
  it("preserves legacy text without guessing names or rewriting historical notifications", () => {
    expect(localizedNotificationText(base)).toEqual({
      title: base.title,
      description: base.description,
    });
    expect(localizedNotificationText({ ...base, copy: undefined }, "it")).toEqual({
      title: base.title,
      description: base.description,
    });
  });
  it("keeps captured exclusion deadlines localized and never guesses a legacy duration", () => {
    const notice = {
      ...base,
      kind: "group_banned" as const,
      copy: {
        actorName: "Moderator",
        resourceName: "Club",
        formatVersion: 2 as const,
        banUntil: "2030-01-02T12:00:00.000Z",
      },
    };
    expect(localizedNotificationText(notice, "en").description).toContain("until Jan 2, 2030");
    expect(localizedNotificationText(notice, "it").description).toContain("fino al 2 gen 2030");
    expect(
      localizedNotificationText({ ...notice, copy: { ...notice.copy, banUntil: undefined } }, "en")
        .description,
    ).toContain("indefinitely");
    expect(
      localizedNotificationText(
        { ...notice, copy: { actorName: "Moderator", resourceName: "Club" } },
        "en",
      ).description,
    ).toBe("Moderator: Club");
  });
});
