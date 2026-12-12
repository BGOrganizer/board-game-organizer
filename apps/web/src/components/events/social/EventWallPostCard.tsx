"use client";

import type { EventWallReaction } from "@board-game-organizer/schemas";
import type { CommunityApiOptions, useEventWall } from "@board-game-organizer/shared";
import { Button, Card, Drawer, ToggleButton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeft, ArrowRight, MessageCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { ContactConfirmDialog } from "@/components/common/ui/ContactConfirmDialog";
import { EventSocialIdentity } from "./EventSocialIdentity";
import { EventWallComments } from "./EventWallComments";
import { EventWallImage } from "./EventWallImage";

type Wall = ReturnType<typeof useEventWall>;

export function EventWallPostCard({
  options,
  eventId,
  post,
  reactToPost,
  deletePost,
}: {
  options: CommunityApiOptions;
  eventId: string;
  post: Wall["posts"][number];
  reactToPost: Wall["reactToPost"];
  deletePost?: Wall["deletePost"];
}) {
  const { t } = useLingui();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [photo, setPhoto] = useState<number>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selectedPhoto = photo === undefined ? undefined : post.photos[photo];
  const reactions = [
    { id: "like", icon: "👍", label: t`Like` },
    { id: "love", icon: "❤️", label: t`Love` },
    { id: "celebrate", icon: "🎉", label: t`Celebrate` },
    { id: "trophy", icon: "🏆", label: t`Trophy` },
  ] satisfies { id: EventWallReaction; icon: string; label: string }[];
  const reactionBusy = reactToPost.isPending && reactToPost.variables?.postId === post.id;

  return (
    <Card>
      <Card.Header className="flex-row items-start justify-between gap-2">
        <EventSocialIdentity author={post.author} createdAt={post.createdAt} stackRole />
        {deletePost && !post.pending ? (
          <Button
            size="sm"
            isIconOnly
            variant="ghost"
            aria-label={t`Delete post`}
            onPress={() => setConfirmDelete(true)}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        ) : null}
      </Card.Header>
      <Card.Content className="space-y-3">
        {post.caption ? (
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{post.caption}</p>
        ) : null}
        {!post.pending && post.photos.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {post.photos.map((item, index) => (
              <Button
                key={item.id}
                variant="ghost"
                className="aspect-square size-full overflow-hidden rounded-xl p-0"
                aria-label={t`Open photo ${index + 1}`}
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
                isDisabled={reactionBusy || post.pending}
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
            isDisabled={post.pending}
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
          <EventWallComments options={options} eventId={eventId} postId={post.id} />
        ) : null}
      </Card.Content>
      {confirmDelete && deletePost ? (
        <ContactConfirmDialog
          title={t`Delete post`}
          description={t`The post and its comments will be removed from the event wall.`}
          busy={deletePost.isPending}
          onCancel={() => setConfirmDelete(false)}
          actions={[
            {
              label: t`Delete`,
              variant: "danger",
              onPress: () =>
                deletePost.mutate(post.id, { onSuccess: () => setConfirmDelete(false) }),
            },
          ]}
        >
          {deletePost.isError ? (
            <p
              role="alert"
              className="text-sm text-danger"
            >{t`Could not delete post. Try again.`}</p>
          ) : null}
        </ContactConfirmDialog>
      ) : null}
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
                  isDisabled={photo === 0}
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
                  isDisabled={photo + 1 === post.photos.length}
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
