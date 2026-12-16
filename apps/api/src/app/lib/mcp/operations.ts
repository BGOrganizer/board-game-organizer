import { catalogOperations } from "./operations-catalog";
import { eventSocialOperations } from "./operations-event-social";
import { groupsOperations } from "./operations-groups";
import { recordsOperations } from "./operations-records";
import { socialOperations } from "./operations-social";

export const operations = [
  ...recordsOperations,
  ...groupsOperations,
  ...catalogOperations,
  ...socialOperations,
  ...eventSocialOperations,
];
