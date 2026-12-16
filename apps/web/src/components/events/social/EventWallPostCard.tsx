"use client";

import type { EventWallReaction } from "@board-game-organizer/schemas";
import type { CommunityApiOptions, useEventWall } from "@board-game-organizer/shared";
import { Button, Card, Drawer, Skeleton, ToggleButton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeft, ArrowRight, MessageCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { EventSocialIdentity } from "./EventSocialIdentity";
import { EventWallComments } from "./EventWallComments";
import { EventWallImage } from "./EventWallImage";

type Wall = ReturnType<typeof useEventWall>;

export function EventWallPostCard({
  options,
  eventId,
  post,
  reactToPost,
  locked,
  onDelete,
}: {
  options: CommunityApiOptions;
  eventId: string;
  post: Wall["posts"][number];
  reactToPost: Wall["reactToPost"];
  locked: boolean;
  onDelete?: () => void;
}) {
  const { t } = useLingui();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [photo, setPhoto] = useState<number>();
  const selectedPhoto = photo === undefined ? undefined : post.photos[photo];
  const blocked = post.pending || locked;
  const reactions = [
    { id: "like", icon: "👍", label: t`Like` },
    { id: "love", icon: "❤️", label: t`Love` },
    { id: "celebrate", icon: "🎉", label: t`Celebrate` },
    { id: "trophy", icon: "🏆", label: t`Trophy` },
  ] satisfies { id: EventWallReaction; icon: string; label: string }[];

  return (
    <Card aria-busy={blocked} className={blocked ? "pointer-events-none opacity-55" : undefined}>
      <Card.Header className="flex-row items-start justify-between gap-2">
        <EventSocialIdentity author={post.author} createdAt={post.createdAt} />
        {onDelete && !post.pending ? (
          <Button
            size="sm"
            isIconOnly
            variant="ghost"
            aria-label={t`Delete post`}
            isDisabled={blocked}
            onPress={onDelete}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        ) : null}
      </Card.Header>
      <Card.Content className="space-y-3">
        {post.caption ? (
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{post.caption}</p>
        ) : null}
        {post.pending && post.localPhotos?.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {post.localPhotos.map(({ key, uri }) => (
              <div
                key={key}
                aria-label={t`Selected photo`}
                role="img"
                className="aspect-square overflow-hidden rounded-xl"
              >
                {uri ? (
                  // biome-ignore lint/performance/noImgElement: this is a local object URL, outside the image optimizer.
                  <img src={uri} alt="" className="size-full object-cover" />
                ) : (
                  <Skeleton className="size-full" />
                )}
              </div>
            ))}
          </div>
        ) : null}
        {post.photos.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {post.photos.map((item, index) => (
              <Button
                key={item.id}
                variant="ghost"
                className="aspect-square size-full overflow-hidden rounded-xl p-0"
                aria-label={t`Open photo ${index + 1}`}
                isDisabled={blocked}
                onPress={() => setPhoto(index)}
              >
                <EventWallImage
                  options={options}
                  eventId={eventId}
                  photoId={item.id}
                  size="thumbnail"
                />
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset className="flex flex-wrap gap-1" aria-label={t`Reactions`}>
            {reactions.map(({ id, icon, label }) => (
              <ToggleButton
                key={id}
                size="sm"
                aria-label={label}
                isSelected={post.viewerReaction === id}
                isDisabled={blocked}
                onChange={(selected) =>
                  reactToPost.mutate({ postId: post.id, emoji: selected ? id : null })
                }
              >
                <span aria-hidden>{icon}</span>
                {post.reactions[id] || null}
              </ToggleButton>
            ))}
          </fieldset>
          <Button
            size="sm"
            variant="ghost"
            isDisabled={blocked}
            aria-expanded={commentsOpen}
            onPress={() => setCommentsOpen(!commentsOpen)}
          >
            <MessageCircle className="size-4" aria-hidden />
            {t`Comments`} ({post.commentCount})
          </Button>
        </div>
        {reactToPost.isError && reactToPost.variables?.postId === post.id ? (
          <p
            role="alert"
            className="text-sm text-danger"
          >{t`Could not update reaction. Try again.`}</p>
        ) : null}
        {commentsOpen ? (
          <EventWallComments
            options={options}
            eventId={eventId}
            postId={post.id}
            disabled={blocked}
          />
        ) : null}
      </Card.Content>
      {selectedPhoto && photo !== undefined ? (
        <Drawer.Backdrop
          isOpen
          onOpenChange={(open) => {
            if (!open) setPhoto(undefined);
          }}
        >
          <Drawer.Content placement="bottom">
            <Drawer.Dialog className="mx-auto w-full max-w-3xl">
              <Drawer.CloseTrigger aria-label={t`Close`} />
              <Drawer.Header className="pr-10">
                <Drawer.Heading>{t`Event photo`}</Drawer.Heading>
              </Drawer.Header>
              <Drawer.Body className="min-h-0 overflow-y-auto">
                <EventWallImage
                  options={options}
                  eventId={eventId}
                  photoId={selectedPhoto.id}
                  size="full"
                />
              </Drawer.Body>
              <Drawer.Footer className="flex justify-between">
                <Button
                  isIconOnly
                  size="sm"
                  variant="outline"
                  aria-label={t`Previous photo`}
                  isDisabled={blocked || photo === 0}
                  onPress={() => setPhoto(photo - 1)}
                >
                  <ArrowLeft className="size-4" aria-hidden />
                </Button>
                <span className="text-sm text-muted" aria-live="polite">
                  {photo + 1} / {post.photos.length}
                </span>
                <Button
                  isIconOnly
                  size="sm"
                  variant="outline"
                  aria-label={t`Next photo`}
                  isDisabled={blocked || photo + 1 === post.photos.length}
                  onPress={() => setPhoto(photo + 1)}
                >
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              </Drawer.Footer>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      ) : null}
    </Card>
  );
}
