// The historical test profiled only the popup, without the row that owns it.
export const confirmedResultRowReplay = {
  baseline: "39627b3ddf19bd6840f405cbe639f1329c43291a",
  fixture: "apps/mobile/performance/confirmed-result-row.perf.tsx",
  archive: "replay.confirmed-result-row.perf.tsx",
  previous:
    "EventPlayerRatingPopover: retain the current rating popover through an authoritative update",
  scenario: "Confirmed results: retain the open player's rating through an authoritative update",
};
