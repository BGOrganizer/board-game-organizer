import {
  EVENT_LIST_FALLBACK_NOTIFICATION_KINDS,
  EVENT_NAVIGATION_NOTIFICATION_KINDS,
  GROUP_ACCESS_NOTIFICATION_KINDS,
  type NotificationAttentionCount,
  type NotificationAttentionReference,
  type NotificationAttentionSnapshot,
  type NotificationAttentionSummary,
  type NotificationAttentionTarget,
  type NotificationDto,
  TABLE_ACTIVITY_NOTIFICATION_KINDS,
  TABLE_EDIT_NOTIFICATION_KINDS,
  TABLE_PROPOSAL_NOTIFICATION_KINDS,
} from "@board-game-organizer/schemas";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const groupPath = new RegExp(`^/groups/(${uuid})$`, "i");
const moderationPath = new RegExp(`^/moderation/(${uuid})$`, "i");
export const GROUP_ACCESS_LOSS_NOTICE_KINDS = GROUP_ACCESS_NOTIFICATION_KINDS;
const groupAccessLossKinds = new Set<string>(GROUP_ACCESS_LOSS_NOTICE_KINDS);
const eventListFallbackKinds = new Set<NotificationDto["kind"]>(
  EVENT_LIST_FALLBACK_NOTIFICATION_KINDS,
);
const eventNavigationKinds = new Set<NotificationDto["kind"]>(EVENT_NAVIGATION_NOTIFICATION_KINDS);
const tableNoticeKinds = new Set<NotificationDto["kind"]>([
  ...TABLE_EDIT_NOTIFICATION_KINDS,
  ...TABLE_PROPOSAL_NOTIFICATION_KINDS,
  ...TABLE_ACTIVITY_NOTIFICATION_KINDS,
]);

export const attentionKey = (target: NotificationAttentionTarget) => `${target.kind}:${target.id}`;
export function emptyAttentionSummary(): NotificationAttentionSummary {
  return {
    tables: 0,
    events: 0,
    groups: 0,
    contacts: 0,
    sections: { connections: 0, requests: 0, search: 0 },
  };
}
export function attentionReference(
  notification: Pick<
    NotificationDto,
    "kind" | "href" | "attention" | "attentionItems" | "groupAttentionType"
  >,
): NotificationAttentionReference | undefined {
  if (notification.href === "/events" && eventListFallbackKinds.has(notification.kind)) {
    const target = { kind: "event-list" as const, id: "mine" };
    return { target, containers: [], lists: [target], eventNavigation: true };
  }
  if (notification.kind === "group_review_requested") {
    const id = moderationPath.exec(notification.href)?.[1];
    if (id) return { target: { kind: "moderation", id }, containers: [] };
  }
  if (notification.kind === "group_banned" && notification.attention === null) {
    const id = groupPath.exec(notification.href)?.[1];
    if (id) return { target: { kind: "group", id }, containers: [], groupNavigation: true };
  }
  if (
    notification.attention == null &&
    notification.groupAttentionType &&
    groupAccessLossKinds.has(notification.kind)
  ) {
    const id = groupPath.exec(notification.href)?.[1];
    if (id)
      return {
        target: { kind: "group", id },
        containers: [],
        groupNavigation: true,
        lists: [{ kind: "group-list", id: notification.groupAttentionType }],
      };
  }
  if (notification.attention !== undefined) {
    if (!notification.attention) return undefined;
    const reference = notification.attention;
    const eventNavigation = eventNavigationKinds.has(notification.kind);
    if (!notification.attentionItems?.length)
      return eventNavigation &&
        (reference.containers ?? [reference.target]).some((owner) => owner.kind === "event")
        ? { ...reference, eventNavigation: true }
        : reference;
    const allowed = reference.containers ?? [
      reference.target,
      ...(reference.tableIds ?? []).map((id) => ({ kind: "table" as const, id })),
      ...(reference.eventId ? [{ kind: "event" as const, id: reference.eventId }] : []),
      ...(reference.groupId ? [{ kind: "group" as const, id: reference.groupId }] : []),
    ];
    const containers: NotificationAttentionTarget[] = [];
    for (const item of notification.attentionItems.filter((item) => !item.readAt)) {
      try {
        const [kind, id] = JSON.parse(item.id) as ["event" | "table" | "group", string];
        const target = allowed.find((value) => value.kind === kind && value.id === id);
        if (target && !containers.some((value) => attentionKey(value) === attentionKey(target)))
          containers.push(target);
      } catch {
        /* Malformed historical metadata never grants a container. */
      }
    }
    if (
      tableNoticeKinds.has(notification.kind) &&
      containers.some((owner) => owner.kind === "table")
    ) {
      const event = allowed.find(
        (owner) => owner.kind === "event" && owner.id === reference.eventId,
      );
      if (event) containers.push(event);
    }
    return {
      ...reference,
      containers,
      ...(eventNavigation && containers.some((owner) => owner.kind === "event")
        ? { eventNavigation: true }
        : {}),
      ...(reference.historyTableIds
        ? {
            historyTableIds: reference.historyTableIds.filter((id) =>
              containers.some((owner) => owner.kind === "table" && owner.id === id),
            ),
          }
        : {}),
      ...(reference.lists
        ? {
            lists: reference.lists.filter((list) =>
              containers.some(
                (owner) => owner.kind === (list.kind === "event-list" ? "event" : "group"),
              ),
            ),
          }
        : {}),
      itemIds: [
        ...new Set(
          notification.attentionItems
            .filter((item) => !item.readAt)
            .flatMap((item) => [item.id, ...(item.sectionId ? [item.sectionId] : [])]),
        ),
      ],
    };
  }
  const table = new RegExp(`^/events/(${uuid})/tables/(${uuid})$`, "i").exec(notification.href);
  if (table && /^(event_|table_)/.test(notification.kind))
    return { target: { kind: "table", id: table[2] }, eventId: table[1] };
  const event = new RegExp(`^/events/(${uuid})$`, "i").exec(notification.href);
  if (event && /^(event_|table_)/.test(notification.kind))
    return { target: { kind: "event", id: event[1] }, eventId: event[1] };
  const group = new RegExp(`^/(?:groups|moderation)/(${uuid})$`, "i").exec(notification.href);
  if (group && notification.kind.startsWith("group_"))
    return { target: { kind: "group", id: group[1] }, groupId: group[1] };
  return undefined;
}
export function attentionMatches(
  reference: NotificationAttentionReference | undefined,
  target: NotificationAttentionTarget,
  direct = false,
): boolean {
  if (!reference) return false;
  if (target.kind === "event-list" || target.kind === "group-list")
    return (
      !direct &&
      Boolean(reference.lists?.some((list) => attentionKey(list) === attentionKey(target)))
    );
  if (target.kind === "contacts") return reference.section === target.id;
  if (target.kind === "moderation")
    return (
      reference.target.kind === "moderation" &&
      (target.id === "groups" || target.id === reference.target.id)
    );
  if (target.kind === "item")
    return (
      attentionKey(reference.target) === attentionKey(target) ||
      Boolean(reference.itemIds?.includes(target.id))
    );
  const containers = reference.containers ?? [reference.target];
  if (direct && !reference.containers)
    return attentionKey(reference.target) === attentionKey(target);
  return containers.some((value) => attentionKey(value) === attentionKey(target));
}
export function subtractAttention(
  summary: NotificationAttentionSummary,
  reference: NotificationAttentionReference,
  count: number,
): NotificationAttentionSummary {
  const next = { ...summary, sections: { ...summary.sections } };
  const containers = reference.containers ?? [reference.target];
  // Legacy references lack navigation eligibility; leave those totals for the authoritative receipt.
  if (
    containers.some(
      (value) => value.kind === "table" && reference.historyTableIds?.includes(value.id),
    )
  )
    next.tables = Math.max(0, next.tables - count);
  if (
    reference.eventNavigation ||
    (containers.some((value) => value.kind === "event") &&
      reference.lists?.some(
        (list) =>
          list.kind === "event-list" && ["mine", "available", "terminated"].includes(list.id),
      ))
  )
    next.events = Math.max(0, next.events - count);
  if (reference.groupNavigation || containers.some((value) => value.kind === "group"))
    next.groups = Math.max(0, next.groups - count);
  if (reference.target.kind === "contact" || reference.target.kind === "contacts") {
    next.contacts = Math.max(0, next.contacts - count);
    const section =
      reference.section ?? (reference.target.kind === "contacts" ? reference.target.id : undefined);
    if (section) next.sections[section] = Math.max(0, next.sections[section] - count);
  }
  return next;
}
export function projectAttentionSnapshot(
  data: NotificationAttentionSnapshot | undefined,
  reference: NotificationAttentionReference | undefined,
  count: number,
  all = false,
): NotificationAttentionSnapshot | undefined {
  if (!data) return data;
  return {
    ...data,
    unreadCount: all ? 0 : Math.max(0, data.unreadCount - count),
    summary: all
      ? emptyAttentionSummary()
      : reference
        ? subtractAttention(data.summary, reference, count)
        : data.summary,
    targets: data.targets.map((row) => {
      if (all)
        return {
          ...row,
          count: 0,
          direct: 0,
          events: 0,
          sections: { connections: 0, requests: 0, search: 0 },
        };
      if (!reference) return row;
      if (reference.target.kind === "contacts" && row.target.kind === "contact") {
        const n = row.sections[reference.target.id];
        return {
          ...row,
          count: Math.max(0, row.count - n),
          direct: Math.max(0, row.direct - n),
          sections: { ...row.sections, [reference.target.id]: 0 },
        };
      }
      if (!attentionMatches(reference, row.target)) return row;
      const own = attentionKey(reference.target) === attentionKey(row.target);
      const section = reference.section;
      return {
        ...row,
        count: Math.max(0, row.count - count),
        direct:
          row.target.kind === "item" ||
          (!reference.itemIds?.length &&
            (own || row.target.kind === "contacts" || row.target.kind === "moderation"))
            ? Math.max(0, row.direct - count)
            : row.direct,
        sections: section
          ? { ...row.sections, [section]: Math.max(0, row.sections[section] - count) }
          : row.sections,
      };
    }),
  };
}
export function readReference(row: NotificationAttentionCount): NotificationAttentionReference {
  const kind = row.target.kind;
  return {
    target: row.target,
    ...(row.containers ? { containers: row.containers } : {}),
    ...(row.lists ? { lists: row.lists } : {}),
    ...(row.tableIds ? { tableIds: row.tableIds } : {}),
    ...(row.historyTableIds ? { historyTableIds: row.historyTableIds } : {}),
    eventId: kind === "table" ? row.eventId : kind === "event" ? row.target.id : undefined,
    groupId:
      kind === "table" || kind === "event"
        ? row.groupId
        : kind === "group"
          ? row.target.id
          : undefined,
    section: kind === "contacts" ? row.target.id : kind === "contact" ? row.section : undefined,
  };
}
