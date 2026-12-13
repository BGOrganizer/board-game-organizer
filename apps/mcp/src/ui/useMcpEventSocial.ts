import type { EventSocialAccess, EventSocialPage } from "@board-game-organizer/schemas";
import type { App } from "@modelcontextprotocol/ext-apps";
import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { callTool, RejectedToolCall } from "./protocol";

export type McpEventSocialProps = { app: App; eventId: string; viewerUserId?: string };

export function eventSocialKey({ viewerUserId, eventId }: McpEventSocialProps) {
  return ["mcp-event-social", viewerUserId, eventId] as const;
}

export function useSocialAccess(props: McpEventSocialProps) {
  const { app, eventId, viewerUserId } = props;
  return useQuery({
    queryKey: [...eventSocialKey(props), "access"],
    queryFn: ({ signal }) =>
      callTool(
        app,
        "get_event_social_access",
        { params: { eventId } },
        signal,
        viewerUserId,
      ) as Promise<EventSocialAccess>,
    retry: false,
  });
}

export function usePanelList<T>(
  props: McpEventSocialProps,
  operation: string,
  enabled: boolean,
  postId?: string,
) {
  const { app, eventId, viewerUserId } = props;
  const queryKey = [...eventSocialKey(props), operation, postId] as const;
  const q = useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      callTool(
        app,
        operation,
        {
          params: { eventId, ...(postId ? { postId } : {}) },
          query: {
            limit: 10,
            ...(pageParam
              ? { [operation === "list_event_chat_messages" ? "before" : "cursor"]: pageParam }
              : {}),
          },
        },
        signal,
        viewerUserId,
      ) as Promise<EventSocialPage<T>>,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  return {
    ...q,
    queryKey,
    items: socialReadDenied(q.error) ? [] : (q.data?.pages.flatMap((page) => page.items) ?? []),
  };
}

export async function applySocialReceipt<T>(
  client: QueryClient,
  queryKey: QueryKey,
  change: (
    data: InfiniteData<EventSocialPage<T>, string> | undefined,
  ) => InfiniteData<EventSocialPage<T>, string> | undefined,
) {
  const filters = { queryKey, exact: true };
  const entry = client.getQueryCache().find(filters);
  if (!entry) return;
  const wasFetching = entry.state.fetchStatus === "fetching";
  await client.cancelQueries(filters);
  if (client.getQueryCache().find(filters) !== entry) return;
  const data = client.setQueryData<InfiniteData<EventSocialPage<T>, string>>(queryKey, change);
  if (!data || wasFetching) void client.invalidateQueries(filters);
}

export function socialReadDenied(error: unknown) {
  return error instanceof RejectedToolCall && [401, 403, 404].includes(error.status);
}
