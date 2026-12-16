import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
  type EventWallPhoto,
  type EventWallPost,
} from "@board-game-organizer/schemas";
import { bytesToBase64 } from "@board-game-organizer/shared";
import { Button, Card, Input, Label, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { type QueryKey, useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { callTool } from "./protocol";
import type { McpEventSocialProps } from "./useMcpEventSocial";
import { useWidgetToast } from "./WidgetToasts";

function PendingWallPhoto({ file }: { file: File }) {
  const { t } = useLingui();
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPreview(reader.result);
    };
    reader.readAsDataURL(file);
    return () => {
      reader.onload = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [file]);
  return preview ? (
    <img
      src={preview}
      alt={t`From the event wall`}
      width={96}
      height={96}
      className="aspect-square size-24 rounded-lg object-cover"
    />
  ) : null;
}

export function McpEventWallComposer({
  app,
  eventId,
  viewerUserId,
  canUploadPhotos,
  mutationKey,
  onPublished,
}: Pick<McpEventSocialProps, "app" | "eventId" | "viewerUserId"> & {
  canUploadPhotos: boolean;
  mutationKey: QueryKey;
  onPublished: (post: EventWallPost) => Promise<void>;
}) {
  const { t } = useLingui();
  const toast = useWidgetToast();
  const [files, setFiles] = useState<File[]>([]);
  const uploaded = useRef(new Map<File, string>());
  const [caption, setCaption] = useState("");
  const publish = useMutation({
    mutationKey,
    onMutate: toast.optimistic,
    onError: (error) => toast.failedWrite(error, t`Could not publish event post`, true),
    mutationFn: async () => {
      const photoIds = [];
      for (const file of files) {
        const existing = uploaded.current.get(file);
        if (existing) {
          photoIds.push(existing);
          continue;
        }
        const base64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
        const photo = (await callTool(
          app,
          "upload_event_wall_photo",
          {
            params: { eventId },
            body: { base64 },
          },
          undefined,
          viewerUserId,
        )) as EventWallPhoto;
        uploaded.current.set(file, photo.id);
        photoIds.push(photo.id);
      }
      return (await callTool(
        app,
        "publish_event_wall_post",
        {
          params: { eventId },
          body: { caption: caption.trim(), photoIds },
        },
        undefined,
        viewerUserId,
      )) as EventWallPost;
    },
    onSuccess: async (receipt) => {
      await onPublished(receipt);
      uploaded.current.clear();
      setFiles([]);
      setCaption("");
    },
  });
  const invalid =
    files.length > EVENT_WALL_POST_PHOTOS ||
    files.some((file) => file.size > EVENT_WALL_PHOTO_BYTES);
  const canPublish =
    !publish.isPending && !invalid && (files.length ? canUploadPhotos : Boolean(caption.trim()));
  return (
    <>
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
      {publish.isPending && (caption.trim() || files.length > 0) && (
        <Card aria-busy="true" className="opacity-55">
          <Card.Content className="space-y-2">
            <p className="whitespace-pre-wrap break-words">{caption.trim()}</p>
            <div className="flex flex-wrap gap-2">
              {files.map((file) => (
                <PendingWallPhoto
                  key={`${file.name}:${file.lastModified}:${file.size}`}
                  file={file}
                />
              ))}
            </div>
          </Card.Content>
        </Card>
      )}
    </>
  );
}
