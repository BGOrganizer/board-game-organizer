import {
  EVENT_WALL_TEXT_LIMIT,
  type EventWallComment,
  type EventWallPhoto,
  type EventWallPost,
  type EventWallReaction,
} from "@board-game-organizer/schemas";
import {
  insertWallReceipt,
  postChange,
  removeWallPost,
  setViewerReaction,
  updatePages,
  useWallCommentCooldown,
} from "@board-game-organizer/shared";
import { Button, Card, Skeleton, ToggleButton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import {
  type QueryKey,
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { ContactConfirmDialog } from "@/components/common/ui/ContactConfirmDialog";
import { EventSocialIdentity } from "@/components/events/social/EventSocialIdentity";
import { McpEventWallComposer } from "./McpEventWallComposer";
import { McpSocialTextComposer } from "./McpSocialTextComposer";
import { callTool, callToolResult, record } from "./protocol";
import {
  applySocialReceipt,
  eventSocialKey,
  type McpEventSocialProps,
  socialReadDenied,
  usePanelList,
  useSocialAccess,
} from "./useMcpEventSocial";

import { useWidgetToast } from "./WidgetToasts";

const reactions = {
  like: "👍",
  love: "❤️",
  celebrate: "🎉",
  trophy: "🏆",
} satisfies Record<EventWallReaction, string>;

type CommentWrite = { postId: string; text: string; commentCount: number };
type PendingComment = CommentWrite & { mutationId: number };
type ReactionWrite = { postId: string; emoji: EventWallReaction | null };

function wallWriteKey(props: McpEventSocialProps, action: "comment" | "publish") {
  return [...eventSocialKey(props), action];
}

function WallPhoto({
  app,
  eventId,
  viewerUserId,
  photo,
}: McpEventSocialProps & { photo: EventWallPhoto }) {
  const { t } = useLingui();
  const q = useQuery({
    queryKey: ["mcp-event-wall-photo", viewerUserId, eventId, photo.id],
    queryFn: async ({ signal }) => {
      const result = await callToolResult(
        app,
        "read_event_wall_photo",
        {
          params: { eventId, photoId: photo.id },
          query: { size: "thumbnail" },
        },
        signal,
      );
      const value = record(result.widgetView)?.base64;
      if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
        throw new Error("Invalid photo response");
      return `data:image/webp;base64,${value}`;
    },
    gcTime: 0,
    retry: false,
  });
  if (q.isError) return <span className="text-muted">{t`Photo unavailable`}</span>;
  if (!q.data) return <Skeleton className="h-20 w-20" />;
  return (
    <img
      src={q.data}
      alt={t`From the event wall`}
      width={96}
      height={96}
      className="aspect-square size-24 rounded-lg object-cover"
    />
  );
}

function McpPostComments({
  postId,
  commentCount,
  postsKey,
  pendingComments,
  postBusy,
  ...props
}: McpEventSocialProps & {
  postId: string;
  commentCount: number;
  postsKey: QueryKey;
  pendingComments: PendingComment[];
  postBusy: boolean;
}) {
  const { t } = useLingui();
  const toast = useWidgetToast();
  const client = useQueryClient();
  const { app, eventId } = props;
  const list = usePanelList<EventWallComment>(props, "list_event_wall_comments", true, postId);
  const { coolingDown, startCooldown } = useWallCommentCooldown();
  const add = useMutation({
    mutationKey: wallWriteKey(props, "comment"),
    onMutate: toast.optimistic,
    onError: (error) => toast.failedWrite(error, t`Could not send comment`, true),
    gcTime: 0,
    mutationFn: async ({ text }: CommentWrite) =>
      (await callTool(
        app,
        "add_event_wall_comment",
        {
          params: { eventId, postId },
          body: { text },
        },
        undefined,
        props.viewerUserId,
      )) as EventWallComment,
    onSuccess: async (receipt) => {
      startCooldown();
      await applySocialReceipt<EventWallComment>(client, list.queryKey, (data) => {
        if (data?.pages.some((page) => page.items.some(({ id }) => id === receipt.id))) return data;
        return updatePages<EventWallComment>(data, (items, index) =>
          index === (data?.pages.length ?? 0) - 1 ? [...items, receipt] : items,
        );
      });
      void client.invalidateQueries({ queryKey: postsKey, exact: true });
    },
  });
  // The next page can contain the same confirmed comment if older pages were still unseen.
  const comments = [...new Map(list.items.map((row) => [row.id, row])).values()];
  comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <div className="space-y-2">
      {list.isError && <p role="alert">{t`Could not load comments.`}</p>}
      {comments.map((row) => (
        <div key={row.id} className="space-y-1">
          <EventSocialIdentity author={row.author} createdAt={row.createdAt} />
          <p className="whitespace-pre-wrap break-words">{row.text}</p>
        </div>
      ))}
      {pendingComments.map(({ text, mutationId }) => (
        <div key={mutationId} aria-busy="true" className="opacity-55">
          <p className="whitespace-pre-wrap break-words">{text}</p>
        </div>
      ))}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          isDisabled={postBusy || pendingComments.length > 0}
          onPress={() => void list.fetchNextPage({ cancelRefetch: false })}
        >{t`Load more`}</Button>
      )}
      <McpSocialTextComposer
        label={t`Write a comment`}
        length={EVENT_WALL_TEXT_LIMIT}
        send={(text) => add.mutateAsync({ text, postId, commentCount })}
        pending={pendingComments.length > 0 || coolingDown}
        disabled={postBusy}
        error={add.isError}
      />
    </div>
  );
}

export function McpEventWall(props: McpEventSocialProps) {
  return <ScopedEventWall key={JSON.stringify(eventSocialKey(props))} {...props} />;
}

function ScopedEventWall(props: McpEventSocialProps) {
  const { app, eventId } = props;
  const { t } = useLingui();
  const toast = useWidgetToast();
  const client = useQueryClient();
  const [thread, setThread] = useState<string>();
  const [deleteCandidate, setDeleteCandidate] = useState<string>();
  const access = useSocialAccess(props);
  const list = usePanelList<EventWallPost>(
    props,
    "list_event_wall_posts",
    access.data?.canReadWall === true,
  );
  const publicationKey = wallWriteKey(props, "publish");
  const publishing = useIsMutating({ mutationKey: publicationKey, exact: true });
  const pendingComments = useMutationState({
    filters: { mutationKey: wallWriteKey(props, "comment"), exact: true, status: "pending" },
    select: (mutation): PendingComment => ({
      ...(mutation.state.variables as CommentWrite),
      mutationId: mutation.mutationId,
    }),
  });
  const reactionKey = [...eventSocialKey(props), "react"] as const;
  const reactionsInProgress = useMutationState({
    filters: { mutationKey: reactionKey, exact: true, status: "pending" },
    select: (mutation) => mutation.state.variables as ReactionWrite,
  });
  const react = useMutation({
    mutationKey: reactionKey,
    onMutate: toast.optimistic,
    onError: (error) => toast.failedWrite(error, t`Could not update reaction`, true),
    mutationFn: async ({ postId, emoji }: ReactionWrite) =>
      (await callTool(
        app,
        "set_event_wall_reaction",
        {
          params: { eventId, postId },
          body: { emoji },
        },
        undefined,
        props.viewerUserId,
      )) as EventWallPost,
    onSuccess: (receipt, { postId }) =>
      applySocialReceipt(
        client,
        list.queryKey,
        postChange(postId, (post) => ({
          ...post,
          viewerReaction: receipt.viewerReaction,
          reactions: receipt.reactions,
        })),
      ),
  });
  const remove = useMutation({
    onMutate: toast.optimistic,
    onError: (error) => toast.failedWrite(error, t`Could not delete post`, true),
    mutationFn: (postId: string) =>
      callTool(
        app,
        "delete_event_wall_post",
        { params: { eventId, postId } },
        undefined,
        props.viewerUserId,
      ),
    onSuccess: async (_, postId) => {
      await applySocialReceipt(client, list.queryKey, (data) => removeWallPost(data, postId));
      setDeleteCandidate(undefined);
      setThread((current) => (current === postId ? undefined : current));
    },
  });
  if (access.isPending || (access.data?.canReadWall && list.isPending))
    return <Skeleton className="h-24 w-full" />;
  if (!access.data?.canReadWall || socialReadDenied(access.error))
    return <p>{t`Event wall is unavailable.`}</p>;
  const labels = { like: t`Like`, love: t`Love`, celebrate: t`Celebrate`, trophy: t`Trophy` };
  return (
    <section className="space-y-3" aria-label={t`Event wall`}>
      {access.data.canPost && (
        <McpEventWallComposer
          {...props}
          canUploadPhotos={access.data.photoUploadsAvailable}
          mutationKey={publicationKey}
          onPublished={(receipt) =>
            applySocialReceipt<EventWallPost>(client, list.queryKey, (data) =>
              insertWallReceipt(data, receipt),
            )
          }
        />
      )}
      {list.isError && <p role="alert">{t`Could not load posts.`}</p>}
      {!list.isError && !list.items.length && !publishing && <p>{t`No posts yet`}</p>}
      {list.items.map((row) => {
        const reaction = reactionsInProgress.find(({ postId }) => postId === row.id);
        const post = reaction ? setViewerReaction(row, reaction.emoji) : row;
        const comments = pendingComments.filter(({ postId }) => postId === post.id);
        const commentCount = Math.max(
          post.commentCount,
          ...comments.map((draft) => draft.commentCount + 1),
        );
        const busy = Boolean(reaction);
        return (
          <div key={post.id} hidden={remove.isPending && remove.variables === post.id}>
            <Card aria-busy={busy || undefined} className={busy ? "opacity-55" : undefined}>
              <Card.Header className="flex-row items-start justify-between gap-2">
                <EventSocialIdentity author={post.author} createdAt={post.createdAt} />
                {access.data.canPost && (
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    aria-label={t`Delete post`}
                    isDisabled={busy}
                    onPress={() => {
                      remove.reset();
                      setDeleteCandidate(post.id);
                    }}
                  >
                    <Trash2 size={16} aria-hidden />
                  </Button>
                )}
              </Card.Header>
              <Card.Content>
                <p className="whitespace-pre-wrap break-words">{post.caption}</p>
                <div className="flex flex-wrap gap-2">
                  {post.photos.map((photo) => (
                    <WallPhoto key={photo.id} {...props} photo={photo} />
                  ))}
                </div>
              </Card.Content>
              <Card.Footer className="flex flex-wrap gap-2">
                {(Object.keys(reactions) as EventWallReaction[]).map((emoji) => (
                  <ToggleButton
                    key={emoji}
                    size="sm"
                    aria-label={labels[emoji]}
                    isDisabled={busy}
                    isSelected={post.viewerReaction === emoji}
                    onChange={(selected) => {
                      if (
                        client.isMutating({
                          mutationKey: reactionKey,
                          exact: true,
                          predicate: (mutation) =>
                            (mutation.state.variables as ReactionWrite).postId === post.id,
                        })
                      )
                        return;
                      react.mutate({ postId: post.id, emoji: selected ? emoji : null });
                    }}
                  >
                    {reactions[emoji]} {post.reactions[emoji] || null}
                  </ToggleButton>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={thread === post.id}
                  isDisabled={busy}
                  onPress={() => setThread(thread === post.id ? undefined : post.id)}
                >
                  {t`Comments`} {commentCount}
                </Button>
              </Card.Footer>
              {thread === post.id && (
                <McpPostComments
                  {...props}
                  postId={post.id}
                  commentCount={post.commentCount}
                  pendingComments={comments}
                  postBusy={Boolean(reaction)}
                  postsKey={list.queryKey}
                />
              )}
            </Card>
          </div>
        );
      })}
      {deleteCandidate && (
        <ContactConfirmDialog
          title={t`Delete post`}
          description={t`The post and its comments will be removed from the event wall.`}
          busy={remove.isPending}
          onCancel={() => setDeleteCandidate(undefined)}
          actions={[
            { label: t`Delete`, variant: "danger", onPress: () => remove.mutate(deleteCandidate) },
          ]}
        >
          {remove.isError && <p role="alert">{t`Could not delete post. Try again.`}</p>}
        </ContactConfirmDialog>
      )}
      {react.isError && <p role="alert">{t`Could not save your reaction.`}</p>}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          onPress={() => void list.fetchNextPage({ cancelRefetch: false })}
        >{t`Load more`}</Button>
      )}
    </section>
  );
}
