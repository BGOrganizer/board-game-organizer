"use client";

import type { BggAccountResponse, ProfileView } from "@board-game-organizer/schemas";
import {
  type Query,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { apiHeaders, withProtectionBypass } from "../../common/api";
import { useOptimisticBusy } from "../../common/hooks/useOptimisticBusy";
import type { MutationFeedback } from "../../common/mutationFeedback";
import {
  beginOptimisticOperation,
  optimisticBaseData,
  optimisticFailureAction,
  optimisticMutationSignal,
  updateOptimisticBase,
} from "../../common/optimisticOperation";
import { CommunityApiError } from "../../community/communityApi";
import { profileViewKeys } from "../../profile/hooks/useProfileView";

const empty: BggAccountResponse = { active: null, pending: null };
const collectionScope = (apiUrl: unknown, userId: unknown) => ({
  predicate: (query: Query) =>
    query.queryKey[1] === apiUrl &&
    query.queryKey[2] === userId &&
    ((query.queryKey[0] === "bgg-collection" &&
      ((query.queryKey[5] ?? userId) === userId || Boolean(query.queryKey[8]))) ||
      (query.queryKey[0] === "bgg-picker" && query.queryKey[5] === true)),
});
type BggAccountOptions = {
  apiUrl: string;
  getToken: () => Promise<string | null>;
  userId?: string | null;
  protectionBypass?: string | null;
};
async function requestBggAccount(
  options: BggAccountOptions,
  method = "GET",
  path = "account",
  input?: unknown,
  signal?: AbortSignal,
): Promise<BggAccountResponse> {
  const token = await options.getToken();
  if (!token) throw new CommunityApiError(401, "No session token");
  if (signal?.aborted) throw new Error("MUTATION_OWNER_CHANGED");
  const response = await fetch(
    withProtectionBypass(`${options.apiUrl}/api/bgg/${path}`, options.protectionBypass),
    {
      method,
      headers: apiHeaders(token),
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      signal,
    },
  );
  if (!response.ok)
    throw new CommunityApiError(
      response.status,
      response.status === 404 ? "BGG user not found" : `HTTP ${response.status}`,
    );
  return (await response.json()) as BggAccountResponse;
}
export function bggAccountQuery(options: BggAccountOptions) {
  return queryOptions({
    queryKey: ["bgg-account", options.apiUrl, options.userId] as const,
    queryFn: ({ signal }) => requestBggAccount(options, "GET", "account", undefined, signal),
    enabled: Boolean(options.userId),
    staleTime: 5 * 60_000,
  });
}

export function useBggAccount({
  apiUrl,
  getToken,
  userId,
  protectionBypass,
  enabled = true,
  feedback,
}: {
  apiUrl: string;
  getToken: () => Promise<string | null>;
  userId?: string | null;
  protectionBypass?: string | null;
  enabled?: boolean;
  feedback?: MutationFeedback;
}) {
  const client = useQueryClient();
  const options = { apiUrl, getToken, userId, protectionBypass };
  const query = bggAccountQuery(options);
  const key = query.queryKey;
  const resourceBusy = useOptimisticBusy(key);
  const busy = resourceBusy();
  const begin = (unlink = false) =>
    beginOptimisticOperation(client, key, { queryKey: key, exact: true }, (data) =>
      unlink && data
        ? empty
        : data
          ? {
              ...(data as BggAccountResponse),
              lastAttempt: { status: "syncing", at: new Date().toISOString() },
            }
          : data,
    );
  const request = (method = "GET", path = "account", input?: unknown, signal?: AbortSignal) =>
    requestBggAccount(options, method, path, input, signal);
  const account = useQuery({
    ...query,
    enabled: enabled && Boolean(userId) && !busy,
    refetchInterval: (query) => (query.state.data?.pending?.status === "syncing" ? 5000 : false),
  });
  const link = useMutation({
    mutationKey: [...key, "link"],
    gcTime: 30 * 60_000,
    mutationFn: async (input: string | { username: string; synchronize: true }, context) =>
      request(
        "POST",
        "account",
        { username: typeof input === "string" ? input : input.username },
        await optimisticMutationSignal(client, context.mutationKey, input),
      ),
    onMutate: async (input) => {
      const operation = await begin();
      feedback?.onOptimisticUpdate?.(typeof input === "string" ? "link_bgg" : "sync_bgg");
      return operation;
    },
    onSuccess: (data, input, operation) => {
      if (!operation?.active) return;
      // Linking only stages a validated identity; it is not a published collection yet.
      operation.commit(() => data);
      if (typeof input !== "string" && input.synchronize)
        sync.mutate({ retry: false, silent: false });
    },
    onError: async (error, _input, operation) => {
      if (operation && !operation.active) return;
      feedback?.onError?.(error, optimisticFailureAction(error, "link_bgg"));
      await operation?.reject(error);
    },
  });
  const sync = useMutation({
    mutationKey: [...key, "sync"],
    mutationFn: async (input: boolean | { retry: boolean; silent: boolean }, context) =>
      request(
        "POST",
        `account/sync${(typeof input === "boolean" ? input : input.retry) ? "?retry=true" : ""}`,
        undefined,
        await optimisticMutationSignal(client, context.mutationKey, input),
      ),
    onMutate: async (input) => {
      const operation = await begin();
      if (typeof input === "boolean") feedback?.onOptimisticUpdate?.("sync_bgg");
      return operation;
    },
    onSuccess: async (data, input, operation) => {
      if (!operation?.active) return;
      const previous = optimisticBaseData(client, key) as BggAccountResponse | undefined;
      const published = data.active?.snapshot !== previous?.active?.snapshot ? data.active : null;
      const profileKey = profileViewKeys.view(options, String(operation.resource[2]));
      if (published) {
        await client.cancelQueries({ queryKey: profileKey, exact: true });
        if (!operation.active) return;
      }
      operation.commit(() => data);
      if (
        (typeof input === "boolean" || !input.silent) &&
        (data.pending?.status === "failed" || data.lastAttempt?.status === "error")
      )
        feedback?.onError?.(new Error("BGG_SYNC_FAILED"), "sync_bgg");
      if (published) {
        const { snapshot, counts } = published;
        const profile = optimisticBaseData(client, profileKey) as ProfileView | undefined;
        if (profile?.id && profile.id === userId) {
          updateOptimisticBase(client, profileKey, () => ({
            ...profile,
            collection: { snapshot, ...(counts ? { counts } : {}) },
          }));
        }
        void client.invalidateQueries({ queryKey: profileKey });
        void client.invalidateQueries(collectionScope(apiUrl, userId));
      }
    },
    onError: async (error, input, operation) => {
      if (operation && !operation.active) return;
      if (typeof input === "boolean" || !input.silent)
        feedback?.onError?.(error, optimisticFailureAction(error, "sync_bgg"));
      await operation?.reject(error);
    },
  });
  const unlink = useMutation({
    mutationKey: [...key, "unlink"],
    mutationFn: async (input: void, context) =>
      request(
        "DELETE",
        "account",
        undefined,
        await optimisticMutationSignal(client, context.mutationKey, input),
      ),
    onMutate: async () => {
      await client.cancelQueries(collectionScope(apiUrl, userId));
      const operation = await begin(true);
      feedback?.onOptimisticUpdate?.("disconnect_bgg");
      return operation;
    },
    onError: async (error, _variables, operation) => {
      if (operation && !operation.active) return;
      feedback?.onError?.(error, optimisticFailureAction(error, "disconnect_bgg"));
      await operation?.reject(error);
    },
    onSuccess: (data, _input, operation) => {
      if (!operation?.active) return;
      operation.commit(() => data);

      void client.invalidateQueries({
        queryKey: ["bgg-picker", operation.resource[1], operation.resource[2]],
      });
      client.removeQueries(collectionScope(operation.resource[1], operation.resource[2]));
      const scope = {
        apiUrl: String(operation.resource[1]),
        userId: String(operation.resource[2]),
        getToken,
      };
      void client.invalidateQueries({ queryKey: profileViewKeys.view(scope, scope.userId) });
    },
  });
  useEffect(() => {
    const pending = account.data?.pending;
    if (!enabled || !pending || pending.status !== "syncing" || sync.isPending || busy) return;
    const delay = Math.max(5000, (Date.parse(pending.nextAttemptAt ?? "") || 0) - Date.now());
    const timer = setTimeout(() => sync.mutate({ retry: false, silent: true }), delay);
    return () => clearTimeout(timer);
  }, [enabled, account.data, sync.isPending, sync.mutate, busy]);
  useEffect(() => {
    // Also cover verified uncertain unlink outcomes and authoritative remote unlink reads.
    // An optimistic empty overlay is still busy and must retain the rollback cache.
    if (!enabled || busy || !account.data || account.data.active) return;
    client.removeQueries(collectionScope(apiUrl, userId));
  }, [enabled, busy, account.data, client, apiUrl, userId]);
  const reset = () => {
    link.reset();
    sync.reset();
    unlink.reset();
  };
  return { account, link, sync, unlink, busy, reset };
}
