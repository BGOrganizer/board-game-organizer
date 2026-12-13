"use client";

import {
  hashKey,
  type QueryFilters,
  type QueryKey,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef } from "react";
import { withClientRequestId } from "../../common/clientMutation";
import { useScopedMutations } from "../../common/hooks/useScopedMutations";
import {
  beginOptimisticOperation,
  type OptimisticChange,
  optimisticBaseData,
  optimisticMutationSignal,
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
  receive?: (receipt: R, input: T) => Promise<void> | void,
  affect?: { filters: QueryFilters; change?: (input: T) => OptimisticChange; correlate?: true },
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
      const previous = affect?.correlate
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
      const clientId = affect?.correlate
        ? previous?.state.status === "error" && outcomeUncertain(previous.state.error)
          ? previousContext?.clientId
          : withClientRequestId<{ clientRequestId?: string }>({}).clientRequestId
        : undefined;
      const operation = await beginOptimisticOperation(
        client,
        mutationKey,
        affect?.filters ?? { queryKey: key, predicate: () => false },
        affect?.change?.(input),
        [],
        undefined,
        identity,
      );
      return { operation, clientId };
    },
    mutationFn: async (input: T, { mutationKey }) => {
      const signal = await optimisticMutationSignal(client, mutationKey, input);
      if (owner.current !== identity) throw new Error("MUTATION_OWNER_CHANGED");
      const mutation = affect?.correlate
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
        await receive?.(receipt, input);
      } finally {
        operation.commit((_, key) => optimisticBaseData(client, key));
      }
    },
    onError: async (error, _input, context) => {
      const operation = context?.operation;
      if (!operation?.active) return;
      try {
        if (communityAccessDenied(error)) await client.invalidateQueries({ queryKey: key });
        else if (affect && outcomeUncertain(error)) await client.invalidateQueries(affect.filters);
      } finally {
        operation.rollback();
      }
    },
  });
}

export function usePendingSocialRows<T>(key: QueryKey, name: string, active: boolean) {
  const mutations = useScopedMutations({
    mutationKey: [...key, name],
    exact: true,
    status: "pending",
  });
  if (!active) return [];
  return mutations.flatMap(({ mutationId, state }) => {
    const context = state.context as SocialMutationContext<{ id?: string }> | undefined;
    const operation = context?.operation;
    if (state.variables === undefined || operation?.active === false || operation?.signal.aborted)
      return [];
    return [
      {
        id: `pending-${mutationId}`,
        createdAt: new Date(state.submittedAt).toISOString(),
        input: state.variables as T,
        confirmedId: context?.receipt?.id,
        clientId: context?.clientId,
      },
    ];
  });
}
