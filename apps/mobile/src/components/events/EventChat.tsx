import { EVENT_CHAT_TEXT_LIMIT } from "@board-game-organizer/schemas";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  formatUsername,
  useEventChat,
  useEventSocialAccess,
} from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { useIsFocused } from "expo-router/react-navigation";
import { Avatar } from "heroui-native/avatar";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { MessageCircle, Send } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState, FlatList, KeyboardAvoidingView, View, type ViewToken } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { Input } from "@/components/common/ui/Input";
import { useT } from "@/lib/i18n";
import { useOptionalHeaderHeight } from "@/lib/useOptionalHeaderHeight";

function subscribeToAppState(onChange: () => void) {
  const subscription = AppState.addEventListener("change", onChange);
  return () => subscription.remove();
}

function isAppActive() {
  return AppState.currentState === "active";
}

const messageVisibility = { itemVisiblePercentThreshold: 40 };
type DisplayMessage = ReturnType<typeof useEventChat>["messages"][number];

export function EventChat({ options, eventId }: { options: CommunityApiOptions; eventId: string }) {
  const t = useT();
  const { i18n } = useLingui();
  const focused = useIsFocused();
  const foreground = useSyncExternalStore(subscribeToAppState, isAppActive);
  const access = useEventSocialAccess(options, eventId);
  const canChat = access.data?.canChat === true && !communityAccessDenied(access.error);
  const chat = useEventChat(options, eventId, canChat && focused && foreground);
  const [draft, setDraft] = useState("");
  const [visible, setVisible] = useState<string[]>([]);
  const list = useRef<FlatList<DisplayMessage>>(null);
  const readRequested = useRef<string>(undefined);
  const last = chat.lastConfirmedMessageId;
  const latest = chat.messages.at(-1);
  const pendingMessage = latest?.pending ? latest.id : undefined;
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<DisplayMessage>[] }) => {
    setVisible(viewableItems.map((item) => item.item.id));
  }).current;
  const canView = canChat && !communityAccessDenied(chat.error);
  useEffect(() => {
    if (
      canView &&
      focused &&
      foreground &&
      last &&
      visible.includes(last) &&
      !chat.markRead.isPending &&
      readRequested.current !== last
    ) {
      readRequested.current = last;
      chat.markRead.mutate(last);
    }
  }, [canView, chat.markRead, focused, foreground, last, visible]);
  useEffect(() => {
    if (pendingMessage) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [pendingMessage]);
  const rows = useMemo(() => [...chat.messages].reverse(), [chat.messages]);
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.locale, {
        hour: "2-digit",
        minute: "2-digit",
      }),
    [i18n.locale],
  );
  const headerHeight = useOptionalHeaderHeight();
  const insets = useSafeAreaInsets();
  const [muted, accentForeground] = useThemeColor(["muted", "accent-foreground"]);
  const text = draft.trim();
  const send = () => {
    if (!text || chat.send.isPending) return;
    const submittedDraft = draft;
    setDraft("");
    chat.send.mutate(text, {
      onError: () => setDraft((current) => current || submittedDraft),
    });
  };

  if (access.isLoading || (canChat && chat.isPending)) {
    return <Skeleton style={{ margin: 20, height: 96, borderRadius: 16 }} />;
  }

  if (!canView) {
    return (
      <View style={{ padding: 20, gap: 12 }}>
        <EmptyList icon={<MessageCircle size={28} color={muted} />}>
          {access.isError && !communityAccessDenied(access.error)
            ? t("Could not load event chat")
            : t("This event chat is unavailable")}
        </EmptyList>
        {access.isError && !communityAccessDenied(access.error) ? (
          <Button variant="outline" onPress={() => void access.refetch()}>
            <Button.Label>{t("Try again")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      className="bg-background"
      testID="event-chat-viewport"
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <FlatList
        testID="event-chat-messages"
        ref={list}
        data={rows}
        inverted={rows.length > 0}
        keyExtractor={(row) => row.id}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={7}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={messageVisibility}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 64 }}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        renderItem={({ item }) => {
          const mine = item.author.id === options.userId;
          const name = formatUsername(
            item.author.username,
            mine ? t("You") : t("Username unavailable"),
          );
          return (
            <View
              style={{
                width: "100%",
                flexDirection: "row",
                justifyContent: mine ? "flex-end" : "flex-start",
                alignItems: "flex-start",
                gap: 6,
              }}
            >
              {!mine && (
                <Avatar alt={name} size="sm" style={{ width: 24, height: 24 }}>
                  {item.author.avatarUrl ? (
                    <Avatar.Image source={{ uri: item.author.avatarUrl }} />
                  ) : null}
                  <Avatar.Fallback>{name.replace(/^@/, "").charAt(0)}</Avatar.Fallback>
                </Avatar>
              )}
              <View
                accessibilityState={{ busy: item.pending === true }}
                className={mine ? "bg-accent-soft" : "bg-surface"}
                style={{
                  flexShrink: 1,
                  maxWidth: "85%",
                  gap: 1,
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                  borderRadius: 14,
                  opacity: item.pending ? 0.55 : 1,
                  ...(mine ? { borderTopRightRadius: 3 } : { borderTopLeftRadius: 3 }),
                }}
              >
                <Typography className="text-sm font-semibold text-foreground">{name}</Typography>
                <Typography
                  className={mine ? "text-accent-soft-foreground" : "text-surface-foreground"}
                >
                  {item.text}
                </Typography>
                <Typography className="text-xs text-muted" style={{ alignSelf: "flex-end" }}>
                  {clock.format(new Date(item.createdAt))}
                </Typography>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          chat.isError ? null : (
            <EmptyList icon={<MessageCircle size={28} color={muted} />}>
              {t("No messages yet")}
            </EmptyList>
          )
        }
        ListFooterComponent={
          chat.hasOlder ? (
            <Button
              variant="ghost"
              size="sm"
              testID="event-chat-older"
              isDisabled={chat.loadingOlder}
              onPress={() => void chat.loadOlder()}
            >
              <Button.Label>
                {chat.olderError ? t("Try again") : t("Earlier messages")}
              </Button.Label>
            </Button>
          ) : null
        }
      />
      <View
        className="bg-surface"
        style={{ gap: 6, padding: 12, paddingBottom: Math.max(12, insets.bottom) }}
      >
        {chat.isError ? (
          <View style={{ gap: 6 }}>
            <Typography className="text-danger" accessibilityRole="alert">
              {t("Could not load event chat")}
            </Typography>
            <Button size="sm" variant="outline" onPress={() => void chat.refetch()}>
              <Button.Label>{t("Try again")}</Button.Label>
            </Button>
          </View>
        ) : null}
        {chat.send.isError ? (
          <Typography className="text-danger" accessibilityRole="alert">
            {t("Could not send message")}
          </Typography>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
          <TextField style={{ flex: 1 }}>
            <Input
              testID="event-chat-input"
              accessibilityLabel={t("Write a message")}
              placeholder={t("Write a message")}
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={EVENT_CHAT_TEXT_LIMIT}
              style={{ maxHeight: 100, minHeight: 44 }}
            />
          </TextField>
          <Button
            testID="event-chat-send"
            isIconOnly
            accessibilityLabel={t("Send message")}
            size="sm"
            style={{ minHeight: 44, minWidth: 44 }}
            isDisabled={!text || chat.send.isPending}
            onPress={send}
          >
            <Send size={18} color={accentForeground} accessible={false} />
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
