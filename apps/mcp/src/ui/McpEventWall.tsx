import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
  type EventWallComment,
  type EventWallPhoto,
  type EventWallPost,
  type EventWallReaction,
} from "@board-game-organizer/schemas";
import { bytesToBase64 } from "@board-game-organizer/shared";
import {
  Button,
  Card,
  Input,
  Label,
  Skeleton,
  TextArea,
  TextField,
  ToggleButton,
} from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ContactConfirmDialog } from "@/components/common/ui/ContactConfirmDialog";
import { EventSocialIdentity } from "@/components/events/social/EventSocialIdentity";
import { McpSocialTextComposer } from "./McpSocialTextComposer";
import { callTool, callToolResult, record } from "./protocol";
import { type McpEventSocialProps, usePanelList, useSocialAccess } from "./useMcpEventSocial";

const reactions = {
  like: "👍",
  love: "❤️",
  celebrate: "🎉",
  trophy: "🏆",
} satisfies Record<EventWallReaction, string>;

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

function McpPostComments({ postId, ...props }: McpEventSocialProps & { postId: string }) {
  const { t } = useLingui();
  const client = useQueryClient();
  const { app, eventId, viewerUserId } = props;
  const list = usePanelList<EventWallComment>(props, "list_event_wall_comments", true, postId);
  const add = useMutation({
    mutationFn: (text: string) =>
      callTool(app, "add_event_wall_comment", { params: { eventId, postId }, body: { text } }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["mcp-event-social", viewerUserId, eventId] }),
  });
  return (
    <div className="space-y-2">
      {list.isError && <p role="alert">{t`Could not load comments.`}</p>}
      {list.items.map((row) => (
        <div key={row.id} className="space-y-1">
          <EventSocialIdentity author={row.author} createdAt={row.createdAt} stackRole />
          <p className="whitespace-pre-wrap break-words">{row.text}</p>
        </div>
      ))}
      {list.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          onPress={() => void list.fetchNextPage({ cancelRefetch: false })}
        >{t`Load more`}</Button>
      )}
      <McpSocialTextComposer
        label={t`Write a comment`}
        length={EVENT_WALL_TEXT_LIMIT}
        send={add.mutateAsync}
        pending={add.isPending}
        error={add.isError}
      />
    </div>
  );
}

function WallComposer({
  app,
  eventId,
  viewerUserId,
  canUploadPhotos,
}: McpEventSocialProps & { canUploadPhotos: boolean }) {
  const { t } = useLingui();
  const client = useQueryClient();
  const [files, setFiles] = useState<File[]>([]);
  const uploaded = useRef(new Map<File, string>());
  const [caption, setCaption] = useState("");
  const publish = useMutation({
    mutationFn: async () => {
      const photoIds = [];
      for (const file of files) {
        const existing = uploaded.current.get(file);
        if (existing) {
          photoIds.push(existing);
          continue;
        }
        const base64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
        const photo = (await callTool(app, "upload_event_wall_photo", {
          params: { eventId },
          body: { base64 },
        })) as EventWallPhoto;
        uploaded.current.set(file, photo.id);
        photoIds.push(photo.id);
      }
      return callTool(app, "publish_event_wall_post", {
        params: { eventId },
        body: { caption: caption.trim(), photoIds },
      });
    },
    onSuccess: () => {
      uploaded.current.clear();
      setFiles([]);
      setCaption("");
      return client.invalidateQueries({ queryKey: ["mcp-event-social", viewerUserId, eventId] });
    },
  });
  const invalid =
    files.length > EVENT_WALL_POST_PHOTOS ||
    files.some((file) => file.size > EVENT_WALL_PHOTO_BYTES);
  const canPublish =
    !publish.isPending && !invalid && (files.length ? canUploadPhotos : Boolean(caption.trim()));
  return (
    <Card>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (canPublish) publish.mutate();
        }}
      >
        {canUploadPhotos && (
          <Label>
            {t`Photos`}
            <Input
              key={publish.isSuccess ? "uploaded" : "choose"}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              disabled={publish.isPending}
              onChange={(event) => {
                uploaded.current.clear();
                setFiles(Array.from(event.currentTarget.files ?? []));
              }}
            />
          </Label>
        )}
        <TextField
          fullWidth
          aria-label={t`Caption`}
          value={caption}
          onChange={setCaption}
          isDisabled={publish.isPending}
        >
          <TextArea maxLength={EVENT_WALL_TEXT_LIMIT} placeholder={t`Write a caption`} />
        </TextField>
        <Button type="submit" isDisabled={!canPublish}>{t`Publish post`}</Button>
        {invalid && <p role="alert">{t`Choose up to eight photos, at most 2 MB each.`}</p>}
        {publish.isError && <p role="alert">{t`Could not publish the post.`}</p>}
      </form>
    </Card>
  );
}

export function McpEventWall(props: McpEventSocialProps) {
  const { app, eventId } = props;
  const { t } = useLingui();
  const client = useQueryClient();
  const [thread, setThread] = useState<string>();
  const [deleteCandidate, setDeleteCandidate] = useState<string>();
  const access = useSocialAccess(props);
  const list = usePanelList<EventWallPost>(
    props,
    "list_event_wall_posts",
    access.data?.canReadWall === true,
  );
  const react = useMutation({
    mutationFn: ({ postId, emoji }: { postId: string; emoji: EventWallReaction | null }) =>
      callTool(app, "set_event_wall_reaction", { params: { eventId, postId }, body: { emoji } }),
    onSuccess: () => client.invalidateQueries({ queryKey: list.queryKey, exact: true }),
  });
  const remove = useMutation({
    mutationFn: (postId: string) =>
      callTool(app, "delete_event_wall_post", { params: { eventId, postId } }),
    onSuccess: () => {
      setDeleteCandidate(undefined);
      return client.invalidateQueries({ queryKey: list.queryKey, exact: true });
    },
  });
  if (access.isPending || (access.data?.canReadWall && list.isPending))
    return <Skeleton className="h-24 w-full" />;
  if (!access.data?.canReadWall || access.isError) return <p>{t`Event wall is unavailable.`}</p>;
  const labels = { like: t`Like`, love: t`Love`, celebrate: t`Celebrate`, trophy: t`Trophy` };
  return (
    <section className="space-y-3" aria-label={t`Event wall`}>
      {access.data.canPost && (
        <WallComposer {...props} canUploadPhotos={access.data.photoUploadsAvailable} />
      )}
      {list.isError && <p role="alert">{t`Could not load posts.`}</p>}
      {!list.isError && !list.items.length && <p>{t`No posts yet`}</p>}
      {list.items.map((post) => (
        <Card key={post.id}>
          <Card.Header className="flex-row items-start justify-between gap-2">
            <EventSocialIdentity author={post.author} createdAt={post.createdAt} stackRole />
            {access.data.canPost && (
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label={t`Delete post`}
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
                isDisabled={react.isPending}
                isSelected={post.viewerReaction === emoji}
                onChange={(selected) =>
                  react.mutate({ postId: post.id, emoji: selected ? emoji : null })
                }
              >
                {reactions[emoji]} {post.reactions[emoji] || null}
              </ToggleButton>
            ))}
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={thread === post.id}
              onPress={() => setThread(thread === post.id ? undefined : post.id)}
            >
              {t`Comments`} {post.commentCount}
            </Button>
          </Card.Footer>
          {thread === post.id && <McpPostComments {...props} postId={post.id} />}
        </Card>
      ))}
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
