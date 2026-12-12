import type { EventSocialAccess, EventSocialPage } from "@board-game-organizer/schemas";
import type { App } from "@modelcontextprotocol/ext-apps";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { callTool } from "./protocol";

export type McpEventSocialProps = { app: App; eventId: string; viewerUserId?: string };

export function eventSocialKey({ viewerUserId, eventId }: McpEventSocialProps) {
  return ["mcp-event-social", viewerUserId, eventId] as const;
}

export function useSocialAccess(props: McpEventSocialProps) {
  const { app, eventId } = props;
  return useQuery({
    queryKey: [...eventSocialKey(props), "access"],
    queryFn: ({ signal }) =>
      callTool(
        app,
        "get_event_social_access",
        { params: { eventId } },
        signal,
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
  const { app, eventId } = props;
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
      ) as Promise<EventSocialPage<T>>,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  return {
    ...q,
    queryKey,
    items: q.isError ? [] : (q.data?.pages.flatMap((page) => page.items) ?? []),
  };
}
