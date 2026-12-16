"use client";

import { EVENT_CHAT_TEXT_LIMIT } from "@board-game-organizer/schemas";

import { type CommunityApiOptions, useEventChat } from "@board-game-organizer/shared";
import { Button, Drawer, Skeleton, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { MessageCircle, Send, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { WindowedList } from "@/components/common/ui/WindowedList";
import { EventChatMessageBubble } from "./EventChatMessageBubble";

export function EventChatDrawer({
  options,
  eventId,
  title,
  onClose,
}: {
  options: CommunityApiOptions;
  eventId: string;
  title: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const chat = useEventChat(options, eventId, true);
  const [draft, setDraft] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const olderOffset = useRef<{ height: number; top: number; first?: string } | null>(null);
  const marked = useRef<string | null>(null);
  const latestId = chat.messages.at(-1)?.id;
  const latestConfirmedId = chat.lastConfirmedMessageId;
  const firstId = chat.messages[0]?.id;
  const { mutate: markRead } = chat.markRead;

  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || !latestId) return;
    if (olderOffset.current && olderOffset.current.first !== firstId) {
      node.scrollTop = node.scrollHeight - olderOffset.current.height + olderOffset.current.top;
      olderOffset.current = null;
    } else if (followLatest.current) {
      node.scrollTop = node.scrollHeight;
    }
  }, [firstId, latestId]);

  useEffect(() => {
    const node = bottom.current;
    const root = viewport.current;
    if (
      !node ||
      !root ||
      !latestConfirmedId ||
      latestId !== latestConfirmedId ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const acknowledge = () => {
      if (document.visibilityState === "hidden" || marked.current === latestConfirmedId) return;
      const marker = node.getBoundingClientRect();
      const bounds = root.getBoundingClientRect();
      if (marker.top < bounds.top || marker.bottom > bounds.bottom) return;
      marked.current = latestConfirmedId;
      markRead(latestConfirmedId, {
        onError: () => {
          if (marked.current === latestConfirmedId) marked.current = null;
        },
      });
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) acknowledge();
      },
      { root, threshold: 1 },
    );
    observer.observe(node);
    document.addEventListener("visibilitychange", acknowledge);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", acknowledge);
    };
  }, [latestConfirmedId, latestId, markRead]);

  return (
    <Drawer.Backdrop
      isOpen
      className="top-[var(--app-visible-top,0px)]"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Content placement="right" className="top-[var(--app-visible-top,0px)]">
        <Drawer.Dialog
          data-input-reveal="off"
          className="w-full max-w-[100vw] overflow-hidden rounded-none sm:max-w-lg"
        >
          <Drawer.Header className="pr-10">
            <Drawer.Heading>{t`Event chat`}</Drawer.Heading>
            <p className="text-sm text-muted">{title}</p>
          </Drawer.Header>
          <Drawer.CloseTrigger aria-label={t`Back to event`}>
            <X aria-hidden className="size-5" />
          </Drawer.CloseTrigger>
          <Drawer.Body className="min-h-0 flex-1 overflow-hidden">
            <div
              className="min-h-0 grow space-y-3 overflow-y-auto overscroll-contain p-1"
              ref={viewport}
              onScroll={(event) => {
                const node = event.currentTarget;
                followLatest.current = node.scrollHeight - node.clientHeight - node.scrollTop < 48;
              }}
            >
              {chat.isPending ? <Skeleton className="h-24 w-full rounded-lg" /> : null}
              {chat.isError ? (
                <div role="alert" className="space-y-2">
                  <p>{t`Could not load messages`}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => void chat.refetch()}
                  >{t`Try again`}</Button>
                </div>
              ) : null}
              {!chat.isPending && !chat.isError && !chat.messages.length ? (
                <EmptyList
                  icon={<MessageCircle className="size-7" />}
                >{t`No messages yet`}</EmptyList>
              ) : null}
              {chat.hasOlder ? (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={chat.loadingOlder}
                    onPress={() => {
                      const node = viewport.current;
                      if (node)
                        olderOffset.current = {
                          height: node.scrollHeight,
                          top: node.scrollTop,
                          first: firstId,
                        };
                      followLatest.current = false;
                      void chat.loadOlder();
                    }}
                  >
                    {chat.olderError ? t`Try again` : t`Older messages`}
                  </Button>
                </div>
              ) : null}
              {chat.messages.length ? (
                <WindowedList
                  items={chat.messages}
                  itemKey={(message) => message.id}
                  label={t`Messages`}
                  estimatedRowHeight={94}
                  onEndReached={() => {}}
                  renderItem={(message) => (
                    <EventChatMessageBubble
                      message={message}
                      own={message.author.id === options.userId}
                    />
                  )}
                />
              ) : null}
              <div ref={bottom} aria-hidden className="h-px" />
            </div>
          </Drawer.Body>
          <Drawer.Footer className="flex flex-col items-stretch gap-2 border-t border-border pt-3">
            {chat.send.isError ? (
              <p
                role="alert"
                className="text-sm text-danger"
              >{t`Could not send message. Try again.`}</p>
            ) : null}
            <form
              className="flex w-full items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const text = draft.trim();
                if (!text || chat.send.isPending) return;
                followLatest.current = true;
                const submittedDraft = draft;
                setDraft("");
                chat.send.mutate(text, {
                  onError: () => setDraft((current) => current || submittedDraft),
                });
              }}
            >
              <TextField
                fullWidth
                aria-label={t`Write a message`}
                value={draft}
                onChange={setDraft}
              >
                <TextArea
                  rows={1}
                  placeholder={t`Write a message`}
                  maxLength={EVENT_CHAT_TEXT_LIMIT}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              </TextField>
              <Button
                type="submit"
                isIconOnly
                aria-label={t`Send message`}
                isDisabled={!draft.trim() || chat.send.isPending}
              >
                <Send className="size-5" aria-hidden />
              </Button>
            </form>
          </Drawer.Footer>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}
