"use client";

import type { EventSocialAccess } from "@board-game-organizer/schemas";
import { type CommunityApiOptions, useEventWall } from "@board-game-organizer/shared";
import { Button, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { ImagePlus, MessagesSquare } from "lucide-react";
import { useState } from "react";
import { ContactConfirmDialog } from "@/components/common/ui/ContactConfirmDialog";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { WindowedList } from "@/components/common/ui/WindowedList";
import { EventWallComposer } from "./EventWallComposer";
import { EventWallPostCard } from "./EventWallPostCard";

export function EventWall({
  options,
  eventId,
  access,
}: {
  options: CommunityApiOptions;
  eventId: string;
  access: EventSocialAccess;
}) {
  const { t } = useLingui();
  const wall = useEventWall(options, eventId, true);
  const posts = access.canPost ? wall.posts : wall.posts.filter((post) => !post.pending);
  const [composing, setComposing] = useState(false);
  const [deleting, setDeleting] = useState<string>();
  const more = () => {
    if (wall.list.hasNextPage && !wall.list.isFetchingNextPage && !wall.list.isFetchNextPageError)
      void wall.list.fetchNextPage();
  };
  return (
    <section className="space-y-4" aria-label={t`Event wall`}>
      {access.canPost ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!access.photoUploadsAvailable ? (
            <p className="text-sm text-muted">{t`Photo uploads are unavailable`}</p>
          ) : null}
          <Button
            size="sm"
            isDisabled={wall.publish.isPending}
            aria-expanded={composing}
            onPress={() => setComposing(!composing)}
          >
            <ImagePlus className="size-4" aria-hidden />
            {t`New post`}
          </Button>
        </div>
      ) : null}
      {access.canPost ? (
        <EventWallComposer
          wall={wall}
          isOpen={composing}
          allowPhotos={access.photoUploadsAvailable}
          onClose={() => setComposing(false)}
          onOpen={() => setComposing(true)}
        />
      ) : null}
      {wall.list.isPending ? <Skeleton className="h-40 w-full rounded-xl" /> : null}
      {wall.list.isError && !posts.length ? (
        <div role="alert" className="space-y-2">
          <p>{t`Could not load posts`}</p>
          <Button
            size="sm"
            variant="outline"
            onPress={() => void wall.list.refetch()}
          >{t`Try again`}</Button>
        </div>
      ) : null}
      {!wall.list.isError && !wall.list.isPending && !posts.length ? (
        <EmptyList icon={<MessagesSquare className="size-7" />}>{t`No posts yet`}</EmptyList>
      ) : null}
      {posts.length ? (
        <WindowedList
          items={posts}
          label={t`Event posts`}
          itemKey={(post) => post.id}
          estimatedRowHeight={260}
          gap={12}
          onEndReached={more}
          renderItem={(post) => (
            <EventWallPostCard
              options={options}
              eventId={eventId}
              post={post}
              reactToPost={wall.reactToPost}
              locked={wall.lockedPostIds.has(post.id)}
              onDelete={
                access.canPost && !wall.deletePost.isPending
                  ? () => {
                      wall.deletePost.reset();
                      setDeleting(post.id);
                    }
                  : undefined
              }
            />
          )}
        />
      ) : null}
      {wall.list.isFetchNextPageError ? (
        <Button
          variant="outline"
          onPress={() => void wall.list.fetchNextPage()}
        >{t`Could not load posts. Try again`}</Button>
      ) : null}
      {access.canPost && deleting ? (
        <ContactConfirmDialog
          title={t`Delete post`}
          description={t`The post and its comments will be removed from the event wall.`}
          busy={wall.deletePost.isPending}
          onCancel={() => setDeleting(undefined)}
          actions={[
            {
              label: t`Delete`,
              variant: "danger",
              onPress: () =>
                wall.deletePost.mutate(deleting, { onSuccess: () => setDeleting(undefined) }),
            },
          ]}
        >
          {wall.deletePost.isError ? (
            <p
              role="alert"
              className="text-sm text-danger"
            >{t`Could not delete post. Try again.`}</p>
          ) : null}
        </ContactConfirmDialog>
      ) : null}
    </section>
  );
}
