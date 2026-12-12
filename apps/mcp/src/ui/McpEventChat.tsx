import { EVENT_CHAT_TEXT_LIMIT, type EventChatMessage } from "@board-game-organizer/schemas";
import { Button, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { EventChatMessageBubble } from "@/components/events/social/EventChatMessageBubble";
import { McpSocialTextComposer } from "./McpSocialTextComposer";
import { callTool } from "./protocol";
import { type McpEventSocialProps, usePanelList, useSocialAccess } from "./useMcpEventSocial";

export function McpEventChat(props: McpEventSocialProps) {
  const { app, eventId } = props;
  const { t } = useLingui();
  const client = useQueryClient();
  const access = useSocialAccess(props);
  const list = usePanelList<EventChatMessage>(
    props,
    "list_event_chat_messages",
    access.data?.canChat === true,
  );
  const send = useMutation({
    mutationFn: (text: string) =>
      callTool(app, "send_event_chat_message", {
        params: { eventId },
        body: { text, clientId: crypto.randomUUID() },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: list.queryKey, exact: true }),
  });
  const markRead = useMutation({
    mutationFn: (throughId: string) =>
      callTool(app, "mark_event_chat_read", { params: { eventId }, body: { throughId } }),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: ["mcp-event-social", props.viewerUserId, eventId, "access"],
        exact: true,
      }),
  });
  if (access.isPending || (access.data?.canChat && list.isPending))
    return <Skeleton className="h-24 w-full" />;
  if (!access.data?.canChat || access.isError) return <p>{t`Event chat is unavailable.`}</p>;
  const rows = [...list.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const latest = list.data?.pages[0]?.items.at(-1);
  return (
    <section className="space-y-2" aria-label={t`Event chat`}>
      {list.isError && <p role="alert">{t`Could not load messages.`}</p>}
      <div className="flex flex-wrap gap-2">
        {list.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            isDisabled={list.isFetching}
            onPress={() => void list.fetchNextPage()}
          >{t`Earlier messages`}</Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          isDisabled={list.isFetching}
          onPress={() => void list.refetch()}
        >{t`Refresh`}</Button>
      </div>
      <ol className="space-y-2">
        {rows.map((row) => (
          <li key={row.id}>
            <EventChatMessageBubble message={row} own={row.author.id === props.viewerUserId} />
          </li>
        ))}
      </ol>
      {access.data.unreadChat && latest ? (
        <Button
          variant="ghost"
          size="sm"
          isDisabled={markRead.isPending}
          onPress={() => markRead.mutate(latest.id)}
        >{t`Mark as read`}</Button>
      ) : null}
      {markRead.isError && <p role="alert">{t`Could not mark changes as read. Try again.`}</p>}
      <McpSocialTextComposer
        label={t`Write a message`}
        length={EVENT_CHAT_TEXT_LIMIT}
        send={send.mutateAsync}
        pending={send.isPending}
        error={send.isError}
      />
    </section>
  );
}
