import { EVENT_WALL_TEXT_LIMIT } from "@board-game-organizer/schemas";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  useEventWallComments,
} from "@board-game-organizer/shared";
import { BottomSheetFlatList } from "@gorhom/bottom-sheet";
import { useLingui } from "@lingui/react";
import { BottomSheet } from "heroui-native/bottom-sheet";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { MessageCircle, Send } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Keyboard, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { Input } from "@/components/common/ui/Input";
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
  const { comments, list, addComment, coolingDown } = useEventWallComments(
    options,
    eventId,
    postId,
    true,
  );
  const [draft, setDraft] = useState("");
  const text = draft.trim();
  const denied = communityAccessDenied(list.error);
  const canSend = Boolean(text) && !addComment.isPending && !coolingDown;
  const more = () => {
    if (list.hasNextPage && (!list.isFetching || list.cachedMore)) void list.fetchNextPage();
  };
  return (
    <BottomSheet
      isOpen
      onOpenChange={(open) => {
        if (!open) {
          Keyboard.dismiss();
          onClose();
        }
      }}
    >
      <BottomSheet.Portal disableFullWindowOverlay unstable_accessibilityContainerViewIsModal>
        <BottomSheet.Overlay />
        <BottomSheet.Content
          snapPoints={["80%"]}
          enableDynamicSizing={false}
          keyboardBehavior="fillParent"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          topInset={insets.top}
          bottomInset={insets.bottom}
          contentContainerProps={{ style: { flex: 1, minHeight: 0, padding: 0 } }}
        >
          <View
            style={{
              paddingHorizontal: 16,
              gap: 8,
              flex: 1,
              minHeight: 0,
            }}
          >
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
                testID="event-wall-close-comments"
                style={{ minWidth: 44, minHeight: 44 }}
              />
            </View>
            <BottomSheetFlatList
              testID="event-wall-comments-list"
              data={comments}
              keyExtractor={(row) => row.id}
              style={{ flex: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={8}
              maxToRenderPerBatch={6}
              windowSize={7}
              contentContainerStyle={{ gap: 12, paddingVertical: 8 }}
              onEndReached={!list.isFetchNextPageError ? more : undefined}
              onEndReachedThreshold={0.5}
              renderItem={({ item }) => (
                <View style={{ gap: 4 }}>
                  <EventSocialAuthor
                    author={item.author}
                    mine={item.pending}
                    stackRole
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
                {coolingDown ? (
                  <Typography accessibilityLiveRegion="polite" className="text-sm text-muted">
                    {t("Wait a moment before commenting again.")}
                  </Typography>
                ) : null}
                <View
                  style={{
                    flexDirection: "row",
                    gap: 8,
                    alignItems: "flex-end",
                    flexShrink: 0,
                    paddingBottom: 8,
                  }}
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
                    isDisabled={!canSend}
                    accessibilityLabel={t("Send comment")}
                    testID="event-wall-send-comment"
                    onPress={() => {
                      if (!canSend) return;
                      const submittedDraft = draft;
                      setDraft("");
                      addComment.mutate(text, {
                        onError: () => setDraft((current) => current || submittedDraft),
                      });
                    }}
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
