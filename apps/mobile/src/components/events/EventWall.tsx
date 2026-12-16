import type { EventSocialAccess } from "@board-game-organizer/schemas";
import {
  type CommunityApiOptions,
  communityAccessDenied,
  useEventWall,
} from "@board-game-organizer/shared";
import { useLingui } from "@lingui/react";
import { Button } from "heroui-native/button";
import { Card } from "heroui-native/card";
import { Dialog } from "heroui-native/dialog";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { Typography } from "heroui-native/text";
import { MessageCircle, MessagesSquare, SquarePen, Trash2 } from "lucide-react-native";
import { type ReactNode, useMemo, useState } from "react";
import { Image, View } from "react-native";
import { ConfirmDialog } from "@/components/common/ui/ConfirmDialog";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { FormInteractionScope } from "@/components/common/ui/FormInteractionScope";
import { InputFlatList } from "@/components/common/ui/InputFlatList";
import { useT } from "@/lib/i18n";
import { useFloatingActionLayout } from "@/lib/useFloatingActionLayout";
import { EventSocialAuthor } from "./EventSocialAuthor";
import { EventWallComments } from "./EventWallComments";
import { EventWallComposer } from "./EventWallComposer";
import { EventWallPhoto } from "./EventWallPhoto";

const reactions = [
  ["like", "👍", "Like"],
  ["love", "❤️", "Love"],
  ["celebrate", "🎉", "Celebrate"],
  ["trophy", "🏆", "Trophy"],
] as const;

export function EventWall({
  options,
  eventId,
  access,
  active,
  header,
}: {
  options: CommunityApiOptions;
  eventId: string;
  access: EventSocialAccess;
  active: boolean;
  header: ReactNode;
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
  const layout = useFloatingActionLayout(false);
  const [muted, foreground, accentForeground, danger] = useThemeColor([
    "muted",
    "foreground",
    "accent-foreground",
    "danger-soft-foreground",
  ]);
  const wall = useEventWall(options, eventId, active);
  const [compose, setCompose] = useState(false);
  const [comments, setComments] = useState<string>();
  const [photo, setPhoto] = useState<{ id: string; ratio: number }>();
  const [deleting, setDeleting] = useState<string>();
  const denied = communityAccessDenied(wall.list.error);
  const canWrite = active && !denied && access.canPost;
  const posts = canWrite ? wall.posts : wall.posts.filter((post) => !post.pending);
  const more = () => {
    if (wall.list.hasNextPage && (!wall.list.isFetching || wall.list.cachedMore))
      void wall.list.fetchNextPage();
  };

  function renderPost(post: ReturnType<typeof useEventWall>["posts"][number]) {
    const blocked = post.pending || wall.lockedPostIds.has(post.id);
    return (
      <Card
        accessibilityState={{ busy: blocked }}
        pointerEvents={blocked ? "none" : "auto"}
        style={{ padding: 12, opacity: blocked ? 0.55 : 1 }}
      >
        <Card.Body style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: "row",
              gap: 8,
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1 }}>
              <EventSocialAuthor
                author={post.author}
                mine={post.pending}
                time={clock.format(new Date(post.createdAt))}
              />
            </View>
            {canWrite && !post.pending ? (
              <Button
                variant="danger-soft"
                size="sm"
                isIconOnly
                accessibilityLabel={t("Delete post")}
                isDisabled={blocked}
                style={{ minWidth: 44, minHeight: 44 }}
                onPress={() => setDeleting(post.id)}
              >
                <Trash2 size={18} color={danger} accessible={false} />
              </Button>
            ) : null}
          </View>
          {post.caption ? (
            <Typography className="text-foreground">{post.caption}</Typography>
          ) : null}
          {post.pending && post.localPhotos?.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {post.localPhotos.map(({ key, uri }) => (
                <View key={key} style={{ width: "48%", flexGrow: 1 }}>
                  {uri ? (
                    <Image
                      source={{ uri }}
                      accessibilityLabel={t("Selected photo")}
                      style={{ width: "100%", aspectRatio: 1, borderRadius: 10 }}
                    />
                  ) : (
                    <Skeleton style={{ width: "100%", aspectRatio: 1, borderRadius: 10 }} />
                  )}
                </View>
              ))}
            </View>
          ) : null}
          {post.photos.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {post.photos.map((item) => (
                <View key={item.id} style={{ width: "48%", flexGrow: 1 }}>
                  <EventWallPhoto
                    options={options}
                    eventId={eventId}
                    photoId={item.id}
                    size="thumbnail"
                    disabled={blocked}
                    style={{ width: "100%", aspectRatio: 1, borderRadius: 10 }}
                    onOpen={() => setPhoto({ id: item.id, ratio: item.width / item.height })}
                  />
                </View>
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
            {reactions.map(([key, symbol, label]) => {
              const selected = post.viewerReaction === key;
              const count = post.reactions[key];
              return (
                <Button
                  key={key}
                  variant={selected ? "primary" : "ghost"}
                  size="sm"
                  style={{ minWidth: 44, minHeight: 44 }}
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${t(label)} (${count})`}
                  isDisabled={blocked}
                  testID={`event-wall-reaction-${key}`}
                  onPress={() =>
                    wall.reactToPost.mutate({ postId: post.id, emoji: selected ? null : key })
                  }
                >
                  <Button.Label>
                    {symbol}
                    {count ? ` ${count}` : ""}
                  </Button.Label>
                </Button>
              );
            })}
            <Button
              variant="ghost"
              size="sm"
              style={{ minHeight: 44 }}
              testID="event-wall-open-comments"
              isDisabled={blocked}
              accessibilityLabel={`${t("Comments")} (${post.commentCount})`}
              onPress={() => setComments(post.id)}
            >
              <MessageCircle size={18} color={foreground} accessible={false} />
              <Button.Label>{post.commentCount}</Button.Label>
            </Button>
          </View>
        </Card.Body>
      </Card>
    );
  }

  return (
    <>
      <InputFlatList
        testID="event-wall-posts"
        data={posts}
        keyExtractor={(post) => post.id}
        renderItem={({ item }) => renderPost(item)}
        contentContainerStyle={{
          padding: 20,
          paddingTop: 12,
          paddingBottom: layout.paddingBottom,
          gap: 12,
        }}
        onEndReached={!wall.list.isFetchNextPageError ? more : undefined}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {header}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Typography className="text-lg font-semibold text-foreground">
                {t("Event wall")}
              </Typography>
              {canWrite ? (
                <Button
                  size="sm"
                  style={{ minHeight: 44 }}
                  testID="event-wall-new-post"
                  isDisabled={compose}
                  onPress={() => setCompose(true)}
                >
                  <SquarePen size={18} color={accentForeground} accessible={false} />
                  <Button.Label>{t("New post")}</Button.Label>
                </Button>
              ) : null}
            </View>
            {canWrite && !access.photoUploadsAvailable ? (
              <Typography className="text-muted">{t("Photo uploads are unavailable")}</Typography>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          wall.list.isPending ? (
            <Skeleton style={{ height: 108, borderRadius: 12 }} />
          ) : wall.list.isError ? null : (
            <EmptyList icon={<MessagesSquare size={28} color={muted} />}>
              {t("No posts yet")}
            </EmptyList>
          )
        }
        ListFooterComponent={
          wall.list.isError || wall.reactToPost.isError ? (
            <View style={{ gap: 8 }}>
              {wall.list.isError ? (
                <Typography accessibilityRole="alert" className="text-danger">
                  {t("Could not load event wall")}
                </Typography>
              ) : null}
              {wall.reactToPost.isError ? (
                <Typography accessibilityRole="alert" className="text-danger">
                  {t("Could not update reaction")}
                </Typography>
              ) : null}
              {wall.list.isError && !denied ? (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => {
                    if (wall.list.isFetchNextPageError) more();
                    else void wall.list.refetch();
                  }}
                >
                  <Button.Label>{t("Try again")}</Button.Label>
                </Button>
              ) : null}
            </View>
          ) : wall.list.isFetchingNextPage ? (
            <Skeleton style={{ height: 72, borderRadius: 12 }} />
          ) : null
        }
      />
      {canWrite && compose ? (
        <FormInteractionScope>
          <EventWallComposer
            wall={wall}
            photoUploadsAvailable={access.photoUploadsAvailable}
            onClose={() => setCompose(false)}
          />
        </FormInteractionScope>
      ) : null}
      {active && !denied && comments ? (
        <EventWallComments
          key={comments}
          options={options}
          eventId={eventId}
          postId={comments}
          disabled={wall.lockedPostIds.has(comments)}
          onClose={() => setComments(undefined)}
        />
      ) : null}
      {active && !denied && photo ? (
        <Dialog isOpen onOpenChange={() => setPhoto(undefined)}>
          <Dialog.Portal unstable_accessibilityContainerViewIsModal>
            <Dialog.Overlay />
            <Dialog.Content>
              <Dialog.Close
                accessibilityLabel={t("Close")}
                style={{ alignSelf: "flex-end", minHeight: 44, minWidth: 44 }}
              />
              <Dialog.Title>{t("Event photo")}</Dialog.Title>
              <EventWallPhoto
                options={options}
                eventId={eventId}
                photoId={photo.id}
                size="full"
                style={{ width: "100%", maxHeight: 440, aspectRatio: photo.ratio }}
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog>
      ) : null}
      {canWrite && deleting ? (
        <ConfirmDialog
          title={t("Delete post?")}
          description={t("The post, photos and comments will be removed.")}
          busy={wall.deletePost.isPending}
          onCancel={() => {
            wall.deletePost.reset();
            setDeleting(undefined);
          }}
          actions={[
            {
              label: t("Delete post"),
              variant: "danger",
              onPress: () =>
                wall.deletePost.mutate(deleting, { onSuccess: () => setDeleting(undefined) }),
            },
          ]}
        >
          {wall.deletePost.isError ? (
            <Typography accessibilityRole="alert" className="text-danger">
              {t("Could not delete post")}
            </Typography>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
