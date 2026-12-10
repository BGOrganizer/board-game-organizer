import { describe, expect, it } from "vitest";
import { detailedNotificationDescription } from "../notification-details-copy";

const base = {
  actor: "@sara",
  resource: "Serata $&",
  table: "#2",
  label: "",
  day: "",
  time: "",
};

describe("Detailed notification copy", () => {
  it("retains stored wall time and converts actual instants to the venue time zone", () => {
    expect(
      detailedNotificationDescription("event_date_removed", "it", base, {
        previous: ["2030-07-12T18:00"],
      }),
    ).toBe("Date e orari rimossi dall’evento “Serata $&” — 12 lug 2030, 18:00.");
    expect(
      detailedNotificationDescription("event_booking_deadline_changed", "it", base, {
        previous: ["2030-07-12T14:00:00.000Z"],
        current: ["2030-07-12T15:00:00.000Z"],
        timeZone: "Europe/Rome",
      }),
    ).toBe(
      "La chiusura delle iscrizioni per l’evento “Serata $&” è stata spostata da 12 lug 2030, 16:00 a 12 lug 2030, 17:00.",
    );
    expect(
      detailedNotificationDescription("table_start_time_changed", "it", base, {
        previous: ["2030-07-12T15:00:00.000Z"],
        current: ["2030-07-12T16:30:00.000Z"],
        timeZone: "Europe/Rome",
      }),
    ).toBe(
      "L’orario del tavolo #2 dell’evento “Serata $&” è cambiato da 12 lug 2030, 17:00 a 12 lug 2030, 18:30.",
    );
  });

  it("preserves stored text if a historical wall time is not parseable", () => {
    expect(
      detailedNotificationDescription("event_date_added", "en", base, {
        current: ["move after dinner"],
      }),
    ).toBe("New date and time for “Serata $&” — move after dinner.");
  });

  it("identifies the originally proposed date, place and game", () => {
    expect(
      detailedNotificationDescription("event_date_proposal_created", "it", {
        ...base,
        day: "12 luglio",
        time: "18:30",
      }),
    ).toBe("@sara ha proposto 12 luglio alle 18:30 per l’evento “Serata $&”.");
    expect(
      detailedNotificationDescription("event_location_proposal_created", "en", {
        ...base,
        label: "Circolo",
      }),
    ).toBe("@sara proposed “Circolo” for “Serata $&”.");
    expect(
      detailedNotificationDescription("table_game_proposal_created", "en", {
        ...base,
        label: "Hegemony",
      }),
    ).toBe("@sara proposed “Hegemony” for table #2 at “Serata $&”.");
  });

  it("renders a basic confirmation before optional schedule or personal seat details are available", () => {
    expect(detailedNotificationDescription("event_confirmed", "it", base, {})).toBe(
      "L’evento “Serata $&” è stato confermato.",
    );
    expect(
      detailedNotificationDescription("event_confirmed", "it", base, {
        schedule: { at: "2030-07-12T16:30:00.000Z" },
      }),
    ).toBe("L’evento “Serata $&” è stato confermato per il 12 lug 2030, 16:30.");
    expect(detailedNotificationDescription("event_confirmed", "it", base)).toBeUndefined();
  });

  it("uses the enclosing Event when results span several tables", () => {
    expect(detailedNotificationDescription("event_results_available", "it", base, {})).toBe(
      "Sono disponibili i risultati dei tuoi tavoli per l’evento “Serata $&”.",
    );
    expect(
      detailedNotificationDescription("event_results_available", "en", base, {
        tableName: "Hegemony",
      }),
    ).toBe("Results for Hegemony at “Serata $&” are available.");
  });
});

it("distinguishes game names from planning labels and formats unset table times", () => {
  expect(
    detailedNotificationDescription("table_game_added", "en", base, { current: ["BEST"] }),
  ).toContain("BEST");
  expect(
    detailedNotificationDescription("table_start_time_changed", "en", base, {
      current: ["2026-03-22T18:00"],
    }),
  ).toContain("no time set");
});
