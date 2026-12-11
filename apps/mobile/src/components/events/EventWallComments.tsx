import { EVENT_WALL_TEXT_LIMIT } from "@board-game-organizer/schemas";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  useEventWallComments,
} from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { BottomSheet } from "heroui-native/bottom-sheet";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { MessageCircle, Send } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { Input } from "@/components/common/ui/Input";
import { InputFlatList } from "@/components/common/ui/InputFlatList";
import { useT } from "@/lib/i18n";
import { EventSocialAuthor } from "./EventSocialAuthor";

export function EventWallComments({
  options,
  eventId,
  postId,
  onClose,
}: {
  options: CommunityApiOptions;
  eventId: string;
  postId: string;
  onClose: () => void;
}) {
  const t = useT();
  const { i18n } = useLingui();
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.locale, {
        dateStyle: "short",
        timeStyle: "short",
      }),
    [i18n.locale],
  );
  const insets = useSafeAreaInsets();
  const [muted, accentForeground] = useThemeColor(["muted", "accent-foreground"]);
  const { comments, list, addComment } = useEventWallComments(options, eventId, postId, true);
  const [draft, setDraft] = useState("");
  const text = draft.trim();
  const denied = communityAccessDenied(list.error);
  const more = () => {
    if (list.hasNextPage && (!list.isFetching || list.cachedMore)) void list.fetchNextPage();
  };
  return (
    <BottomSheet
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <BottomSheet.Portal unstable_accessibilityContainerViewIsModal>
        <BottomSheet.Overlay />
        <BottomSheet.Content
          snapPoints={["80%"]}
          enableDynamicSizing={false}
          keyboardBehavior="interactive"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          topInset={insets.top}
          contentContainerProps={{ style: { flex: 1 } }}
        >
          <View style={{ paddingHorizontal: 16, gap: 8, flex: 1, paddingBottom: insets.bottom }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <BottomSheet.Title>{t("Comments")}</BottomSheet.Title>
              <BottomSheet.Close
                accessibilityLabel={t("Close")}
                style={{ minWidth: 44, minHeight: 44 }}
              />
            </View>
            <InputFlatList
              data={comments}
              keyExtractor={(row) => row.id}
              contentContainerStyle={{ gap: 12, paddingVertical: 8 }}
              onEndReached={!list.isFetchNextPageError ? more : undefined}
              onEndReachedThreshold={0.5}
              renderItem={({ item }) => (
                <View style={{ gap: 4 }}>
                  <EventSocialAuthor
                    author={item.author}
                    time={clock.format(new Date(item.createdAt))}
                  />
                  <Typography className="text-foreground">{item.text}</Typography>
                </View>
              )}
              ListEmptyComponent={
                list.isPending ? (
                  <Skeleton style={{ height: 68, borderRadius: 12 }} />
                ) : list.isError ? null : (
                  <EmptyList icon={<MessageCircle size={28} color={muted} />}>
                    {t("No comments yet")}
                  </EmptyList>
                )
              }
              ListFooterComponent={
                list.isError ? (
                  <View style={{ gap: 8 }}>
                    <Typography accessibilityRole="alert" className="text-danger">
                      {t("Could not load comments")}
                    </Typography>
                    {!denied ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => {
                          if (list.isFetchNextPageError) more();
                          else void list.refetch();
                        }}
                      >
                        <Button.Label>{t("Try again")}</Button.Label>
                      </Button>
                    ) : null}
                  </View>
                ) : list.isFetchingNextPage ? (
                  <Skeleton style={{ height: 48, borderRadius: 12 }} />
                ) : null
              }
            />
            {denied ? null : (
              <>
                {addComment.isError ? (
                  <Typography accessibilityRole="alert" className="text-danger">
                    {t("Could not send comment")}
                  </Typography>
                ) : null}
                <View
                  style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", paddingBottom: 8 }}
                >
                  <TextField style={{ flex: 1 }}>
                    <Input
                      multiline
                      maxLength={EVENT_WALL_TEXT_LIMIT}
                      value={draft}
                      onChangeText={setDraft}
                      testID="event-wall-comment-input"
                      accessibilityLabel={t("Write a comment")}
                      placeholder={t("Write a comment")}
                      style={{ minHeight: 44, maxHeight: 96 }}
                    />
                  </TextField>
                  <Button
                    isIconOnly
                    size="sm"
                    style={{ minWidth: 44, minHeight: 44 }}
                    isDisabled={!text || addComment.isPending}
                    accessibilityLabel={t("Send comment")}
                    testID="event-wall-send-comment"
                    onPress={() =>
                      addComment.mutate(text, {
                        onSuccess: () =>
                          setDraft((current) => (current.trim() === text ? "" : current)),
                      })
                    }
                  >
                    <Send size={18} color={accentForeground} accessible={false} />
                  </Button>
                </View>
              </>
            )}
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
