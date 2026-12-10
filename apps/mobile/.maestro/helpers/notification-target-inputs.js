// Owned Development fixtures only; this flow never provisions or responds to invitations.
if (
  typeof NOTIFICATION_TARGET_ACK === "undefined" ||
  NOTIFICATION_TARGET_ACK !== "owned-disposable-notifications" ||
  typeof NOTIFICATION_TARGET_LOCALE === "undefined" ||
  !["en", "it"].includes(NOTIFICATION_TARGET_LOCALE) ||
  typeof NOTIFICATION_TARGET_INPUT === "undefined"
)
  throw new Error(
    "Verify the owned Development account and disposable notification fixtures first",
  );
const input = JSON.parse(NOTIFICATION_TARGET_INPUT);
const tableTabs = {
  "table-details": "table-overview-tab",
  "table-participants": "table-participants-tab",
  "table-results": "table-results-tab",
};
if (
  !/^[a-f\d]{24}$/i.test(input.id) ||
  !["passive", "read", "read-all"].includes(input.mode) ||
  ![
    "",
    "connections",
    "requests",
    "info",
    "members",
    "details",
    "tables",
    ...Object.keys(tableTabs),
  ].includes(input.tab) ||
  ![input.title, input.description, input.destinationText].every(
    (value) => typeof value === "string" && value.length > 0,
  ) ||
  typeof input.expectedTabDot !== "boolean" ||
  typeof input.pendingAction !== "string" ||
  (input.playerRegistrationId !== undefined &&
    (input.tab !== "table-participants" ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(input.playerRegistrationId)))
)
  throw new Error(
    "Supply the existing notice ID, exact copy, canonical tab, destination and pending-action expectation",
  );
output.notificationTarget = input;
output.notificationTarget.it = NOTIFICATION_TARGET_LOCALE === "it";
output.notificationTarget.tabId = tableTabs[input.tab] ?? `top-tab-${input.tab}`;
