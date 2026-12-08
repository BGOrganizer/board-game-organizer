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
if (
  !/^[a-f\d]{24}$/i.test(input.id) ||
  !["passive", "read", "read-all"].includes(input.mode) ||
  !["", "connections", "requests", "info", "members", "details", "tables"].includes(input.tab) ||
  ![input.title, input.description, input.destinationText].every(
    (value) => typeof value === "string" && value.length > 0,
  ) ||
  typeof input.expectedTabDot !== "boolean" ||
  typeof input.pendingAction !== "string"
)
  throw new Error(
    "Supply the existing notice ID, exact copy, canonical tab, destination and pending-action expectation",
  );
output.notificationTarget = input;
output.notificationTarget.it = NOTIFICATION_TARGET_LOCALE === "it";
