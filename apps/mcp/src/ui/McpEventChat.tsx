import {
  EVENT_CHAT_TEXT_LIMIT,
  type EventChatMessage,
  type EventSocialAccess,
} from "@board-game-organizer/schemas";
import { updatePages } from "@board-game-organizer/shared";
import { Button, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { z } from "zod";
import { EventChatMessageBubble } from "@/components/events/social/EventChatMessageBubble";
import { McpSocialTextComposer } from "./McpSocialTextComposer";
import { callTool, record } from "./protocol";
import {
  applySocialReceipt,
  eventSocialKey,
  type McpEventSocialProps,
  socialReadDenied,
  usePanelList,
  useSocialAccess,
} from "./useMcpEventSocial";

import { useWidgetToast } from "./WidgetToasts";

const chatReceipt = z.object({
  id: z.string().min(1),
  author: z.object({
    id: z.string().min(1),
    username: z.string(),
    avatarUrl: z.string().nullish(),
    role: z.enum(["admin", "moderator", "participant", "demonstrator"]),
  }),
  text: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  clientId: z.uuid(),
});

type SendMessage = { text: string; clientId: string };

export function McpEventChat(props: McpEventSocialProps) {
  return <ScopedEventChat key={JSON.stringify(eventSocialKey(props))} {...props} />;
}

function ScopedEventChat(props: McpEventSocialProps) {
  const { app, eventId, viewerUserId } = props;
  const { t } = useLingui();
  const toast = useWidgetToast();
  const client = useQueryClient();
  const access = useSocialAccess(props);
  const list = usePanelList<EventChatMessage>(
    props,
    "list_event_chat_messages",
    access.data?.canChat === true,
  );
  const accessKey = [...eventSocialKey(props), "access"];
  const retryMessage = useRef<SendMessage>(undefined);
  const sendKey = [...eventSocialKey(props), "send"] as const;
  const [pendingSend] = useMutationState({
    filters: { mutationKey: sendKey, exact: true, status: "pending" },
    select: (mutation) => mutation.state.variables as SendMessage,
  });
  const send = useMutation({
    mutationKey: sendKey,
    onMutate: toast.optimistic,
    onError: (error) => toast.failedWrite(error, t`Could not send message`, true),
    mutationFn: async (body: SendMessage) => {
      const receipt = chatReceipt.parse(
        await callTool(
          app,
          "send_event_chat_message",
          {
            params: { eventId },
            body,
          },
          undefined,
          viewerUserId,
        ),
      );
      if (
        receipt.clientId !== body.clientId ||
        receipt.text !== body.text ||
        (viewerUserId && receipt.author.id !== viewerUserId)
      )
        throw new Error("Invalid chat receipt");
      return receipt;
    },
    onSuccess: async (receipt) => {
      await applySocialReceipt<EventChatMessage>(client, list.queryKey, (data) => {
        if (data?.pages.some((page) => page.items.some(({ id }) => id === receipt.id))) return data;
        return updatePages<EventChatMessage>(data, (items, index) =>
          index === 0 ? [...items, receipt] : items,
        );
      });
      retryMessage.current = undefined;
    },
    retry: false,
  });
  const markRead = useMutation({
    mutationFn: (throughId: string) =>
      callTool(
        app,
        "mark_event_chat_read",
        { params: { eventId }, body: { throughId } },
        undefined,
        viewerUserId,
      ),
    onSuccess: async (data, throughId) => {
      const filters = { queryKey: accessKey, exact: true };
      const entry = client.getQueryCache().find(filters);
      if (!entry) return;
      const receipt = record(data);
      const unreadChat = receipt?.unreadChat;
      if (receipt?.throughId === throughId && typeof unreadChat === "boolean") {
        await client.cancelQueries(filters);
        if (client.getQueryCache().find(filters) !== entry) return;
        client.setQueryData<EventSocialAccess>(accessKey, (previous) =>
          previous ? { ...previous, unreadChat } : previous,
        );
      }
      void client.invalidateQueries(filters);
    },
    retry: false,
  });
  if (access.isPending || (access.data?.canChat && list.isPending))
    return <Skeleton className="h-24 w-full" />;
  if (!access.data?.canChat || socialReadDenied(access.error))
    return <p>{t`Event chat is unavailable.`}</p>;
  const rows = [...new Map(list.items.map((row) => [row.id, row])).values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const latest = list.items.length ? list.data?.pages[0]?.items.at(-1) : undefined;
  const outgoing =
    pendingSend && !rows.some((row) => row.clientId === pendingSend.clientId)
      ? pendingSend
      : undefined;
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
        {outgoing && (
          <li aria-busy="true" className="flex justify-end opacity-55">
            <p className="max-w-[min(80%,42rem)] rounded-2xl rounded-tr-sm bg-accent-soft px-3 py-1 text-accent-soft-foreground text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
              {outgoing.text}
            </p>
          </li>
        )}
      </ol>
      {access.data.unreadChat && latest ? (
        <Button
          variant="ghost"
          size="sm"
          isDisabled={markRead.isPending}
          className={markRead.isPending ? "opacity-55" : undefined}
          onPress={() => markRead.mutate(latest.id)}
        >{t`Mark as read`}</Button>
      ) : null}
      {markRead.isError && <p role="alert">{t`Could not mark changes as read. Try again.`}</p>}
      <McpSocialTextComposer
        label={t`Write a message`}
        length={EVENT_CHAT_TEXT_LIMIT}
        send={async (text) => {
          if (client.isMutating({ mutationKey: sendKey, exact: true }))
            throw new Error("Chat send already in progress");
          const previous = retryMessage.current;
          const input =
            previous?.text === text ? previous : { text, clientId: crypto.randomUUID() };
          retryMessage.current = input;
          return send.mutateAsync(input);
        }}
        pending={Boolean(pendingSend)}
        error={send.isError}
      />
    </section>
  );
}
