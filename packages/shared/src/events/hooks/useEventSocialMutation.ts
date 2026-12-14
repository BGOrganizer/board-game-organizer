"use client";

import {
  hashKey,
  notifyManager,
  type QueryFilters,
  type QueryKey,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { withClientRequestId } from "../../common/clientMutation";
import type { MutationFeedback, MutationFeedbackAction } from "../../common/mutationFeedback";
import {
  beginOptimisticOperation,
  type OptimisticChange,
  optimisticBaseData,
  optimisticMutationSignal,
  optimisticOperationState,
} from "../../common/optimisticOperation";
import { CommunityApiError, communityAccessDenied } from "../../community/communityApi";

type SocialMutationContext<R> = {
  operation: Awaited<ReturnType<typeof beginOptimisticOperation>>;
  receipt?: R;
  clientId?: string;
};

function outcomeUncertain(error: unknown) {
  return (
    error instanceof Error &&
    error.name !== "AbortError" &&
    (!(error instanceof CommunityApiError) || error.status === 408 || error.status >= 500)
  );
}

export function useSocialMutation<T, R>(
  key: QueryKey,
  name: string,
  run: (input: T, signal: AbortSignal, clientId?: string) => Promise<R>,
  receive: (receipt: R, input: T) => Promise<void> | void,
  affect: { filters: QueryFilters; change?: (input: T) => OptimisticChange; correlate?: true },
  feedback?: { action: MutationFeedbackAction; callbacks?: MutationFeedback },
) {
  const client = useQueryClient();
  const mutationKey = [...key, name] as const;
  const identity = hashKey(mutationKey);
  const owner = useRef(identity);
  owner.current = identity;
  return useMutation<R, Error, T, SocialMutationContext<R>>({
    mutationKey,
    scope: { id: identity },
    onMutate: async (input): Promise<SocialMutationContext<R>> => {
      if (owner.current !== identity) throw new Error("MUTATION_OWNER_CHANGED");
      const previous = affect.correlate
        ? client
            .getMutationCache()
            .findAll({ mutationKey, exact: true })
            .reverse()
            .find(
              ({ state }) =>
                state.variables === input &&
                Boolean((state.context as SocialMutationContext<R> | undefined)?.clientId),
            )
        : undefined;
      const previousContext = previous?.state.context as SocialMutationContext<R> | undefined;
      // Reusing an ambiguous chat request protects a manual retry if the first response was lost.
      const clientId = affect.correlate
        ? previous?.state.status === "error" && outcomeUncertain(previous.state.error)
          ? previousContext?.clientId
          : withClientRequestId<{ clientRequestId?: string }>({}).clientRequestId
        : undefined;
      const operation = await beginOptimisticOperation(
        client,
        mutationKey,
        affect.filters,
        affect.change?.(input),
        [],
        undefined,
        identity,
      );
      if (feedback && operation.active && owner.current === identity)
        feedback.callbacks?.onOptimisticUpdate?.(feedback.action);
      return { operation, clientId };
    },
    mutationFn: async (input: T, { mutationKey }) => {
      const signal = await optimisticMutationSignal(client, mutationKey, input);
      if (owner.current !== identity) throw new Error("MUTATION_OWNER_CHANGED");
      const mutation = affect.correlate
        ? client.getMutationCache().find({
            mutationKey,
            exact: true,
            predicate: ({ state }) =>
              (state.context as SocialMutationContext<R> | undefined)?.operation.signal === signal,
          })
        : undefined;
      const context = mutation?.state.context as SocialMutationContext<R> | undefined;
      return run(input, signal, context?.clientId);
    },
    onSuccess: async (receipt, input, context) => {
      if (!context?.operation.active || owner.current !== identity) {
        context?.operation.rollback();
        return;
      }
      const { operation } = context;
      context.receipt = receipt;
      operation.acknowledge();
      try {
        await receive(receipt, input);
      } finally {
        operation.commit((_, key) => optimisticBaseData(client, key));
      }
    },
    onError: async (error, _input, context) => {
      const operation = context?.operation;
      if (!operation?.active) return;
      const accessDenied = communityAccessDenied(error);
      const uncertain = outcomeUncertain(error);
      try {
        if (accessDenied) await client.invalidateQueries({ queryKey: key });
        else if (uncertain) await client.invalidateQueries(affect.filters);
      } finally {
        const notify =
          feedback &&
          operation.active &&
          owner.current === identity &&
          error?.name !== "AbortError";
        operation.rollback();
        if (notify)
          feedback.callbacks?.onError?.(
            error,
            uncertain ? "verify_saved_changes" : feedback.action,
            {
              rolledBack: !uncertain && !accessDenied,
            },
          );
      }
    },
  });
}

export function usePendingSocialRows<T>(key: QueryKey, name: string, active: boolean) {
  const client = useQueryClient();
  const cache = client.getMutationCache();
  const journal = useMemo(() => optimisticOperationState(client, []), [client]);
  const subscribe = useCallback(
    (changed: () => void) => {
      const onChange = notifyManager.batchCalls(changed);
      const unsubscribe = cache.subscribe(onChange);
      const unsubscribeJournal = journal.subscribe(onChange);
      return () => {
        unsubscribe();
        unsubscribeJournal();
      };
    },
    [cache, journal],
  );
  const visible = () =>
    active
      ? cache
          .findAll({ mutationKey: [...key, name], exact: true, status: "pending" })
          .filter(({ state }) => {
            const context = state.context as SocialMutationContext<{ id?: string }> | undefined;
            return (
              state.variables !== undefined &&
              context?.operation.active !== false &&
              !context?.operation.signal.aborted
            );
          })
      : [];
  // Journal changes also report read and unrelated writes. Only a changed set of drafts
  // repaints the list. Receipt deduplication re-renders from the canonical Query write.
  const snapshot = () =>
    visible()
      .map(({ mutationId }) => mutationId)
      .join(",");
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return visible().map(({ mutationId, state }) => {
    const context = state.context as SocialMutationContext<{ id?: string }> | undefined;
    return {
      id: `pending-${mutationId}`,
      createdAt: new Date(state.submittedAt).toISOString(),
      input: state.variables as T,
      confirmedId: context?.receipt?.id,
      clientId: context?.clientId,
    };
  });
}
