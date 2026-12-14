"use client";

import type {
  AddTableGuestInput,
  ChangeEventVoteInput,
  CommunityPageResponse,
  PlannedTableResponse,
  SaveTableGuestVotesInput,
  TableGuestDetails,
  TableGuestVotes,
  TableRegistrationReceipt,
  TableSeatResponse,
} from "@board-game-organizer/schemas";
import {
  type InfiniteData,
  type QueryFilters,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef } from "react";
import { withClientRequestId } from "../../common/clientMutation";
import type { MutationFeedbackAction } from "../../common/mutationFeedback";
import {
  beginOptimisticOperation,
  optimisticBaseData,
  optimisticFailureAction,
  optimisticMutationSignal,
  updateOptimisticBase,
} from "../../common/optimisticOperation";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  communityRequest,
} from "../../community/communityApi";
import { eventRecordKeys } from "./useEventRecords";

function guestsPath(eventId: string, tableId: string) {
  return `events/${encodeURIComponent(eventId)}/tables/${encodeURIComponent(tableId)}/guests`;
}

export function tableGuestVotesQuery(
  options: CommunityApiOptions,
  eventId: string,
  tableId: string,
  registrationId: string,
) {
  return queryOptions({
    queryKey: [...eventRecordKeys.root(options), "guest-votes", eventId, tableId, registrationId],
    queryFn: ({ signal }) =>
      communityRequest<TableGuestVotes>(
        options,
        `${guestsPath(eventId, tableId)}/${encodeURIComponent(registrationId)}`,
        "GET",
        undefined,
        signal,
      ),
    enabled: Boolean(
      options.userId && options.apiUrl && options.enabled !== false && registrationId,
    ),
    staleTime: 0,
    gcTime: 30 * 60_000,
  });
}

export function useTableGuestVotes(
  options: CommunityApiOptions,
  eventId: string,
  tableId: string,
  registrationId: string,
) {
  return useQuery(tableGuestVotesQuery(options, eventId, tableId, registrationId));
}

type Write = Awaited<ReturnType<typeof beginOptimisticOperation>>;

const guestVoteFields = {
  date: "dateVotes",
  location: "locationVotes",
  game: "gameVotes",
} as const;

function projectGuestVotes(votes: TableGuestVotes, updates: readonly ChangeEventVoteInput[]) {
  const next = {
    ...votes,
    dateVotes: { ...votes.dateVotes },
    locationVotes: { ...votes.locationVotes },
    gameVotes: { ...votes.gameVotes },
  };
  for (const update of updates) {
    const field = guestVoteFields[update.kind];
    const key = update.kind === "game" ? String(update.gameId) : update.optionId;
    next[field][key] = update.vote;
  }
  return next;
}

export function useTableGuestActions(
  options: CommunityApiOptions,
  eventId: string,
  tableId: string,
) {
  const client = useQueryClient();
  const root = eventRecordKeys.root(options);
  const resource = [...root, eventId];
  const scope = { id: JSON.stringify(["event-actions", ...resource]) };
  const mutationKey = [...eventRecordKeys.mutation(options, eventId), tableId];
  const path = guestsPath(eventId, tableId);
  const request = useRef<{ scope: string; input: AddTableGuestInput } | null>(null);
  const adding = useRef(false);
  const affected: QueryFilters = {
    queryKey: root,
    predicate: ({ queryKey }) =>
      queryKey[3] === "list" ||
      (queryKey[3] === "tables" && queryKey[4] === null) ||
      queryKey[4] === eventId,
  };
  const begin = async (
    action: MutationFeedbackAction,
    change?: Parameters<typeof beginOptimisticOperation>[3],
  ) => {
    const operation = await beginOptimisticOperation(
      client,
      [...resource, "write"],
      affected,
      change,
      [],
      undefined,
      scope.id,
    );
    if (operation.active) options.feedback?.onOptimisticUpdate?.(action);
    return operation;
  };
  const writes = { scope, networkMode: "always" as const, retry: false };
  const finish = async (error: Error | null, operation?: Write) => {
    if (!operation?.active) return;
    if (error) {
      const rejection = operation.reject(error);
      const action = optimisticFailureAction(error, "set_event_vote");
      if (operation.modified && !operation.active && !communityAccessDenied(error))
        options.feedback?.onError?.(error, action, { rolledBack: true });
      else options.feedback?.onError?.(error, action);
      await rejection;
    } else operation.commit((data, key) => optimisticBaseData(client, key) ?? data);
    if (!operation.signal.aborted)
      void client.invalidateQueries(affected, { cancelRefetch: false });
  };
  const addition = useMutation({
    ...writes,
    mutationKey: [...mutationKey, "add-guest"],
    gcTime: 0,
    onMutate: () => begin("add_table_guest"),
    mutationFn: async (input: AddTableGuestInput, context) => {
      const signal = await optimisticMutationSignal(client, context.mutationKey, input);
      const receipt = await communityRequest<TableRegistrationReceipt>(
        options,
        path,
        "POST",
        input,
        signal,
      );
      if (signal.aborted) throw new Error("MUTATION_OWNER_CHANGED");
      if (
        receipt.id !== input.requestId ||
        receipt.eventId !== eventId ||
        receipt.tableId !== tableId ||
        receipt.kind !== "GUEST" ||
        receipt.status !== "ACCEPTED" ||
        receipt.guestName !== input.name ||
        receipt.seatIndex === undefined
      )
        throw new Error("MUTATION_READ_UNVERIFIED");
      return receipt;
    },
    onSuccess: (receipt, _input, operation) => {
      if (!operation?.active) return;
      operation.acknowledge();
      const table = optimisticBaseData(client, eventRecordKeys.table(options, eventId, tableId)) as
        | PlannedTableResponse
        | undefined;
      if (
        table?.eventStatus !== "PLANNING" ||
        !table.canManage ||
        (table.eventVersion ?? 0) > receipt.eventVersion
      )
        return;
      const { eventVersion: _, ...registration } = receipt;
      const row: TableSeatResponse = {
        ...registration,
        name: receipt.guestName ?? null,
        username: null,
        avatarUrl: null,
        position: receipt.seatIndex === null ? "WAITING" : "SEATED",
      };
      const rosterKey = [...root, "seats", eventId, tableId, false, ""];
      updateOptimisticBase(client, rosterKey, (data) => {
        const roster = data as InfiniteData<CommunityPageResponse<TableSeatResponse>> | undefined;
        const first = roster?.pages[0];
        if (
          !first ||
          roster?.pages.length !== 1 ||
          first.nextCursor ||
          first.items.some(
            ({ id, seatIndex }) =>
              id === row.id || (receipt.seatIndex !== null && seatIndex === receipt.seatIndex),
          )
        )
          return data;
        return { ...roster, pages: [{ ...first, items: [...first.items, row] }] };
      });
    },
    onSettled: async (data, error, input, context) => {
      if (data && request.current?.input === input) request.current = null;
      try {
        if (error && context?.active) {
          // The explicit retry keeps the add endpoint's idempotency key and does not
          // need to wait for a roster that may not be mounted on the current screen.
          context.rollback();
          options.feedback?.onError?.(error, optimisticFailureAction(error, "add_table_guest"));
          void client.invalidateQueries(affected, { cancelRefetch: false });
        } else await finish(error, context);
      } finally {
        adding.current = false;
      }
    },
  });
  const vote = useMutation({
    ...writes,
    mutationKey: [...mutationKey, "vote-guest"],
    onMutate: (input: SaveTableGuestVotesInput & { registrationId: string }) =>
      begin("set_event_vote", (data, key) =>
        key[3] === "guest-votes" &&
        key[4] === eventId &&
        key[5] === tableId &&
        key[6] === input.registrationId &&
        data
          ? projectGuestVotes(data as TableGuestVotes, input.votes)
          : data,
      ),
    mutationFn: async (input: SaveTableGuestVotesInput & { registrationId: string }, context) => {
      const signal = await optimisticMutationSignal(client, context.mutationKey, input);
      const receipt = await communityRequest<TableGuestVotes>(
        options,
        `${path}/${encodeURIComponent(input.registrationId)}/votes`,
        "POST",
        { votes: input.votes },
        signal,
      );
      if (signal.aborted) throw new Error("MUTATION_OWNER_CHANGED");
      return receipt;
    },
    onSuccess: (receipt, input, operation) => {
      if (!operation?.active) return;
      operation.acknowledge();
      const { queryKey } = tableGuestVotesQuery(options, eventId, tableId, input.registrationId);
      updateOptimisticBase(client, queryKey, () => receipt);
    },
    onSettled: (_data, error, _input, context) => finish(error, context),
  });
  return {
    add: addition,
    vote,
    addGuest(details: TableGuestDetails, onSaved: () => void) {
      if (adding.current) return;
      const owner = JSON.stringify([scope.id, tableId]);
      if (
        request.current?.scope !== owner ||
        request.current.input.name !== details.name ||
        request.current.input.email !== details.email
      )
        request.current = {
          scope: owner,
          input: {
            ...details,
            requestId: withClientRequestId({ clientRequestId: "" }).clientRequestId,
          },
        };
      adding.current = true;
      addition.mutate(request.current.input, { onSuccess: onSaved });
    },
  };
}
