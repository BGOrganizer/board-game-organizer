"use client";

import type {
  CommunityPageResponse,
  EventListFilterRole,
  EventListSection,
  EventListStatus,
  EventSocialAccess,
  HistoryTableListOrder,
  PlannedEventResponse,
  PlannedTableResponse,
  RecordListOrder,
  TableInviteesPageResponse,
  TableListSection,
  TableSeatResponse,
} from "@board-game-organizer/schemas";
import {
  eventListDefaultOrder,
  eventListStatuses,
  historyTableListDefaultOrder,
  scheduledEventFilterRoles,
  terminatedEventFilterRoles,
} from "@board-game-organizer/schemas";
import {
  hashKey,
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { type ClientRecord, mergeCreationIntents } from "../../common/clientMutation";
import { useOptimisticBusy } from "../../common/hooks/useOptimisticBusy";
import { useOptimisticCreations } from "../../common/hooks/useOptimisticCreations";
import { optimisticBaseData } from "../../common/optimisticOperation";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  communityRequest,
} from "../../community/communityApi";
import { eventOptionsRequireVote } from "../eventJoinAvailability";
import { isPersonalHistoryTable, personalEventSection, personalTableSection } from "../eventList";
import {
  type ClientEventRecord,
  type CreateEventVariables,
  eventCreationMatches,
  eventCreationRecord,
} from "../eventOptimisticCreation";
import { reconcilePersonalEventAccess } from "../eventPersonalAccessCache";
import { revokeProposalReview } from "../eventProposalCache";
import { useEventCutoff } from "./useEventCutoff";
import { useEventSocialAccess } from "./useEventSocial";
import { useRecordListWindow } from "./useRecordListWindow";

type KeyOwner = Pick<CommunityApiOptions, "apiUrl" | "userId">;
type ListFilters = {
  groupId?: string;
  periods?: readonly ("past" | "future")[];
  statuses?: readonly EventListStatus[];
  query?: string;
  section?: EventListSection;
  roles?: readonly EventListFilterRole[];
  order?: RecordListOrder;
};
type TableFilters = Omit<ListFilters, "groupId" | "section" | "roles" | "order"> & {
  section?: TableListSection;
  order?: HistoryTableListOrder;
};

function tableHistoryOrder(eventId: string | null, filters: TableFilters) {
  return eventId === null && !filters.section
    ? (filters.order ?? historyTableListDefaultOrder)
    : undefined;
}

function eventListOrder(filters: ListFilters) {
  return filters.order ?? (filters.groupId ? eventListDefaultOrder.mine : undefined);
}

function eventRoleSelection(filters: ListFilters) {
  if (!filters.roles || filters.groupId || filters.section === "available") return undefined;
  const available =
    filters.section === "terminated" ? terminatedEventFilterRoles : scheduledEventFilterRoles;
  const roles = available.filter((role) => filters.roles?.includes(role));
  return roles.length === available.length ? undefined : roles;
}
export const eventRecordKeys = {
  list: (o: KeyOwner, filters: ListFilters = {}) =>
    [
      ...eventRecordKeys.root(o),
      "list",
      {
        groupId: filters.groupId ?? null,
        section: filters.groupId ? null : (filters.section ?? "mine"),
        periods: (["past", "future"] as const).filter(
          (period) => !filters.periods || filters.periods.includes(period),
        ),
        statuses: eventListStatuses.filter(
          (status) =>
            (filters.groupId ||
              (filters.section === "available"
                ? status === "PLANNING"
                : filters.section === "terminated"
                  ? status === "TERMINATED"
                  : status !== "TERMINATED")) &&
            (!filters.statuses || filters.statuses.includes(status)),
        ),
        query: filters.query?.trim() ?? "",
        ...(eventRoleSelection(filters) ? { roles: eventRoleSelection(filters) } : {}),
        ...(filters.groupId || filters.order ? { order: eventListOrder(filters) } : {}),
      },
    ] as const,
  tables: (o: KeyOwner, id: string | null, filters: TableFilters = {}) =>
    [
      ...eventRecordKeys.root(o),
      "tables",
      id,
      {
        section: id ? null : (filters.section ?? null),
        periods: id
          ? null
          : (["past", "future"] as const).filter(
              (period) => !filters.periods || filters.periods.includes(period),
            ),
        statuses: id
          ? null
          : eventListStatuses.filter(
              (status) =>
                (filters.section || status === "TERMINATED") &&
                (!filters.statuses || filters.statuses.includes(status)),
            ),
        query: filters.query?.trim() ?? "",
        ...(id === null && !filters.section ? { order: tableHistoryOrder(id, filters) } : {}),
      },
    ] as const,
  root: (o: KeyOwner) => ["events", o.apiUrl, o.userId] as const,
  mutation: (o: KeyOwner, eventId: string, action?: string) =>
    [...eventRecordKeys.root(o), "mutation", eventId, ...(action ? [action] : [])] as const,
  detail: (o: KeyOwner, id: string) => [...eventRecordKeys.root(o), "detail", id] as const,
  table: (o: KeyOwner, id: string, table: string) =>
    [...eventRecordKeys.root(o), "table", id, table] as const,
};
function path(base: string, params: Record<string, string | undefined>, cursor: string) {
  const q = new URLSearchParams({ limit: "20" });
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, v);
  if (cursor) q.set("cursor", cursor);
  return `${base}?${q}`;
}
function enabled(o: CommunityApiOptions) {
  return Boolean(o.apiUrl && o.userId && o.enabled !== false);
}
export function eventRecordsQuery(o: CommunityApiOptions, filters: ListFilters = {}) {
  const roles = eventRoleSelection(filters);
  const order = eventListOrder(filters);
  return infiniteQueryOptions({
    queryKey: eventRecordKeys.list(o, filters),
    queryFn: async ({ pageParam, signal, client, queryKey }) => {
      const result = await communityRequest<CommunityPageResponse<PlannedEventResponse>>(
        o,
        path(
          "events",
          {
            groupId: filters.groupId,
            section: filters.groupId ? undefined : (filters.section ?? "mine"),
            periods: filters.periods?.join(","),
            statuses: filters.statuses?.join(","),
            query: filters.query || undefined,
            roles: roles?.join(","),
            sort: order?.sort,
            direction: order?.direction,
          },
          pageParam,
        ),
        "GET",
        undefined,
        signal,
      );
      for (const row of result.items)
        if (row.canManage === false) revokeProposalReview(client, o, { eventId: row.id });
      reconcilePersonalEventAccess(client, o, result, queryKey, pageParam);
      return result;
    },
    enabled: enabled(o),
    initialPageParam: "",
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    staleTime: 60_000,
    gcTime: 30 * 60_000,
  });
}
export function useEventRecords(
  o: CommunityApiOptions,
  filters: Parameters<typeof eventRecordsQuery>[1] = {},
) {
  const options = eventRecordsQuery(o, filters);
  const q = useInfiniteQuery(options);
  const window = useRecordListWindow({
    scope: hashKey(options.queryKey),
    pages: q.data?.pages,
    hasNextPage: q.hasNextPage,
    isFetching: q.isFetching,
    fetchNextPage: () => q.fetchNextPage({ cancelRefetch: false }),
  });
  const nextCutoff = window.items.reduce<string | undefined>((next, row) => {
    if (row.groupType !== "PUBLIC" || !row.bookingClosesAt) return next;
    const at = Date.parse(row.bookingClosesAt);
    return at > Date.now() && (!next || at < Date.parse(next)) ? row.bookingClosesAt : next;
  }, undefined);
  useEventCutoff(nextCutoff, !filters.groupId && filters.section === "available");
  const statusFilter = filters.statuses?.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the boundary timer changes nextCutoff when eligibility expires; ordinary renders must reuse the projection.
  const records = useMemo(() => {
    const eligibilityTime = Date.now();
    const statuses = statusFilter?.split(",");
    return window.items.filter(
      (row) =>
        (!statuses || statuses.includes(row.status)) &&
        (filters.groupId ||
          filters.section !== "available" ||
          (row.status === "PLANNING" && Boolean(row.groupId) && row.canRegister)) &&
        (filters.groupId ||
          personalEventSection(row, o.userId ?? "", eligibilityTime) ===
            (filters.section ?? "mine")),
    );
  }, [window.items, filters.groupId, filters.section, statusFilter, o.userId, nextCutoff]);
  const resource = eventRecordKeys.root(o);
  const writing = useOptimisticBusy(resource);
  const creations = useOptimisticCreations<CreateEventVariables, PlannedEventResponse>(
    eventRecordKeys.mutation(o, "", "create"),
  );
  const local = o.userId
    ? creations
        .map((intent) => eventCreationRecord(intent, o.userId as string))
        .filter((row) =>
          eventCreationMatches(row, {
            ...filters,
            section: filters.groupId ? undefined : (filters.section ?? "mine"),
          }),
        )
    : [];
  const rows: ClientEventRecord[] = local.length ? mergeCreationIntents(records, local) : records;
  const items = writing()
    ? rows.map(
        (row): ClientEventRecord =>
          writing([...resource, row.id, "write"]) ? { ...row, pending: true } : row,
      )
    : rows;
  return { ...q, ...window, isPending: q.isPending && !items.length, items };
}
export function useEventCreationDraft(o: CommunityApiOptions, draftId?: string) {
  return useOptimisticCreations<CreateEventVariables, PlannedEventResponse>(
    eventRecordKeys.mutation(o, "", "create"),
  ).find((intent) => intent.draftId === draftId);
}
export function eventRecordQuery(o: CommunityApiOptions, id: string) {
  return queryOptions({
    queryKey: eventRecordKeys.detail(o, id),
    queryFn: async ({ signal, client, queryKey }) => {
      const result = await communityRequest<PlannedEventResponse>(
        o,
        `events/${encodeURIComponent(id)}`,
        "GET",
        undefined,
        signal,
      );
      if (result.canManage === false) revokeProposalReview(client, o, { eventId: id });
      reconcilePersonalEventAccess(client, o, result, queryKey);
      return result;
    },
    enabled: enabled(o) && Boolean(id),
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  });
}

type CachedEvent = { record: PlannedEventResponse; updatedAt: number };

function isNewerEvent(candidate: CachedEvent, previous: CachedEvent) {
  return (
    candidate.record.version > previous.record.version ||
    (candidate.record.version === previous.record.version &&
      candidate.updatedAt > previous.updatedAt)
  );
}

function cachedEventFromLists(client: QueryClient, owner: KeyOwner, id: string) {
  if (!owner.apiUrl || !owner.userId || !id) return undefined;
  const lists = client.getQueryCache().findAll({
    queryKey: [...eventRecordKeys.root(owner), "list"],
  });
  let latest: CachedEvent | undefined;
  for (const { state } of lists) {
    if (communityAccessDenied(state.error)) continue;
    const data = state.data as
      | InfiniteData<CommunityPageResponse<PlannedEventResponse>>
      | undefined;
    for (const page of data?.pages ?? []) {
      const record = page.items.find((row) => row.id === id);
      if (!record) continue;
      const candidate = { record, updatedAt: state.dataUpdatedAt };
      if (!latest || isNewerEvent(candidate, latest)) latest = candidate;
      break;
    }
  }
  return latest;
}

export function useEventRecord(o: CommunityApiOptions, id: string) {
  const client = useQueryClient();
  return useQuery({
    ...eventRecordQuery(o, id),
    placeholderData: () => cachedEventFromLists(client, o, id)?.record,
    refetchOnMount: ({ state }) => {
      const record = state.data;
      const cached = cachedEventFromLists(client, o, id);
      return record &&
        cached &&
        isNewerEvent(cached, { record, updatedAt: state.dataUpdatedAt }) &&
        (cached.record.version !== record.version ||
          allowsEventSocial(cached.record) !== allowsEventSocial(record))
        ? "always"
        : true;
    },
  });
}

function allowsEventSocial(record: PlannedEventResponse | undefined) {
  return Boolean(
    record && !record.readOnly && !record.personalAccessOnly && !record.sharedResultsOnly,
  );
}

export function useEventDetailSocialAccess(
  o: CommunityApiOptions,
  id: string,
  event: PlannedEventResponse | undefined,
  updatedAt: number,
): EventSocialAccess | undefined {
  const client = useQueryClient();
  const { apiUrl, userId } = o;
  const snapshot = useMemo(() => {
    if (!event) return undefined;
    const current = { record: event, updatedAt };
    const preview = cachedEventFromLists(client, { apiUrl, userId }, id);
    return preview && isNewerEvent(preview, current) ? preview : current;
  }, [client, apiUrl, userId, id, event, updatedAt]);
  const record = snapshot?.record;
  const eligible = enabled(o) && allowsEventSocial(event) && allowsEventSocial(record);
  // TanStack gives placeholder data a zero timestamp. Use its list receipt to arbitrate cached access.
  const known = record?.socialAccess;
  const social = useEventSocialAccess(
    { ...o, enabled: eligible },
    id,
    known && snapshot?.updatedAt,
  );
  if (!snapshot || !eligible || communityAccessDenied(social.error)) return undefined;
  const access =
    known && (!social.data || snapshot.updatedAt > social.dataUpdatedAt)
      ? { ...known, unreadChat: social.data?.unreadChat === true }
      : social.data;
  return access?.canReadWall && snapshot.record.status === "PLANNING"
    ? { ...access, canReadWall: false }
    : access;
}
export function recordTablesQuery(
  o: CommunityApiOptions,
  id: string | null,
  filters: TableFilters = {},
) {
  return infiniteQueryOptions({
    queryKey: eventRecordKeys.tables(o, id, filters),
    queryFn: async ({ pageParam, signal, client, queryKey }) => {
      const result = await communityRequest<CommunityPageResponse<PlannedTableResponse>>(
        o,
        path(
          id ? `events/${encodeURIComponent(id)}/tables` : "tables",
          {
            query: filters.query || undefined,
            ...(!id
              ? {
                  periods: filters.periods?.join(","),
                  statuses: filters.statuses?.join(","),
                  section: filters.section,
                  ...tableHistoryOrder(id, filters),
                }
              : {}),
          },
          pageParam,
        ),
        "GET",
        undefined,
        signal,
      );
      for (const row of result.items)
        if (row.canManage === false) revokeProposalReview(client, o, { eventId: row.eventId });
      reconcilePersonalEventAccess(client, o, result, queryKey, pageParam);
      return result;
    },
    enabled: enabled(o) && id !== "",
    initialPageParam: "",
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  });
}
export function useRecordTables(
  o: CommunityApiOptions,
  id: string | null,
  filters: Parameters<typeof recordTablesQuery>[2] = {},
) {
  const options = recordTablesQuery(o, id, filters);
  const q = useInfiniteQuery(options);
  const window = useRecordListWindow({
    scope: hashKey(options.queryKey),
    pages: q.data?.pages,
    hasNextPage: q.hasNextPage,
    isFetching: q.isFetching,
    fetchNextPage: () => q.fetchNextPage({ cancelRefetch: false }),
  });
  const statusFilter = filters.statuses?.join(",");
  const records = useMemo(() => {
    const statuses = statusFilter?.split(",");
    return window.items.filter(
      (row) =>
        id !== null ||
        ((!statuses || statuses.includes(row.eventStatus)) &&
          (filters.section
            ? personalTableSection(row, o.userId ?? "") === filters.section
            : isPersonalHistoryTable(row, o.userId ?? ""))),
    );
  }, [window.items, id, o.userId, filters.section, statusFilter]);
  const resource = eventRecordKeys.root(o);
  const writing = useOptimisticBusy(resource);
  const items: ClientRecord<PlannedTableResponse>[] = writing()
    ? records.map((row) =>
        writing([...resource, row.eventId, "write"]) ? { ...row, pending: true } : row,
      )
    : records;
  return { ...q, ...window, items };
}
export function recordTableQuery(o: CommunityApiOptions, id: string, table: string) {
  return queryOptions({
    queryKey: eventRecordKeys.table(o, id, table),
    queryFn: async ({ signal, client, queryKey }) => {
      const result = await communityRequest<PlannedTableResponse>(
        o,
        `events/${encodeURIComponent(id)}/tables/${encodeURIComponent(table)}`,
        "GET",
        undefined,
        signal,
      );
      if (result.canManage === false) revokeProposalReview(client, o, { eventId: id });
      reconcilePersonalEventAccess(client, o, result, queryKey);
      return result;
    },
    enabled: enabled(o) && Boolean(id && table),
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  });
}
export function useRecordTable(o: CommunityApiOptions, id: string, table: string) {
  const client = useQueryClient();
  let cached: { row: PlannedTableResponse; key: readonly unknown[] } | undefined;
  if (client.getQueryData(eventRecordKeys.table(o, id, table)) === undefined) {
    const lists = client.getQueriesData<{ pages: CommunityPageResponse<PlannedTableResponse>[] }>({
      queryKey: eventRecordKeys.root(o),
      predicate: (q) => q.queryKey[3] === "tables",
    });
    lookup: for (const [key, data] of lists) {
      const base = optimisticBaseData(client, key) as typeof data;
      for (const page of base?.pages ?? [])
        for (const row of page.items)
          if (row.id === table && row.eventId === id) {
            cached = { row, key };
            break lookup;
          }
    }
  }
  const tableNeedsNamedVotes =
    cached &&
    !cached.row.readOnly &&
    (cached.row.canManage || cached.row.myRegistration?.status === "ACCEPTED") &&
    eventOptionsRequireVote(cached.row.games, cached.row.gameVoteRequired) &&
    !cached.row.gameVoteVoters;
  const q = useQuery({
    ...recordTableQuery(o, id, table),
    ...(cached
      ? cached.row.gameVoteCounts &&
        !tableNeedsNamedVotes &&
        (cached.row.eventStatus !== "TERMINATED" || cached.row.resultProfiles)
        ? {
            initialData: cached.row,
            initialDataUpdatedAt: client.getQueryState(cached.key)?.isInvalidated
              ? 0
              : client.getQueryState(cached.key)?.dataUpdatedAt,
          }
        : { placeholderData: cached.row }
      : {}),
  });
  return { ...q, data: q.data ?? cached?.row };
}
export function tableInviteesPageQuery(
  o: CommunityApiOptions,
  eventId: string,
  tableId: string,
  query = "",
) {
  return infiniteQueryOptions({
    queryKey: [...eventRecordKeys.root(o), "invitees", eventId, tableId, query],
    queryFn: ({ pageParam, signal }) =>
      communityRequest<TableInviteesPageResponse>(
        o,
        path(
          `events/${encodeURIComponent(eventId)}/tables/${encodeURIComponent(tableId)}/invitations`,
          { query: query || undefined },
          pageParam,
        ),
        "GET",
        undefined,
        signal,
      ),
    enabled: enabled(o) && Boolean(eventId && tableId),
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 0,
    gcTime: 30 * 60_000,
  });
}
export function useTableSeats(
  o: CommunityApiOptions,
  id: string,
  table: string,
  pending = false,
  query = "",
) {
  const queryKey = [...eventRecordKeys.root(o), "seats", id, table, pending, query] as const;
  const q = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      communityRequest<CommunityPageResponse<TableSeatResponse>>(
        o,
        path(
          `events/${encodeURIComponent(id)}/tables/${encodeURIComponent(table)}/seats`,
          { pending: String(pending), query: query || undefined },
          pageParam,
        ),
        "GET",
        undefined,
        signal,
      ),
    enabled: enabled(o) && Boolean(id && table),
    initialPageParam: "",
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  });
  const window = useRecordListWindow({
    scope: hashKey(queryKey),
    pages: q.data?.pages,
    hasNextPage: q.hasNextPage,
    isFetching: q.isFetching,
    fetchNextPage: () => q.fetchNextPage({ cancelRefetch: false }),
  });
  const items = useMemo(
    () => window.items.filter((row) => row.status === (pending ? "PENDING" : "ACCEPTED")),
    [window.items, pending],
  );
  return {
    ...q,
    ...window,
    items,
  };
}
