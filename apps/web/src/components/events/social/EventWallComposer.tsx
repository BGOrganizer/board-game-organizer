"use client";

import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
  type EventWallPhoto,
} from "@board-game-organizer/schemas";

import type { useEventWall } from "@board-game-organizer/shared";
import { Button, Card, Input, Label, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Wall = ReturnType<typeof useEventWall>;

const formats = new Set(["image/jpeg", "image/png", "image/webp"]);
const fileKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

function SelectedPhoto({
  file,
  busy,
  onRemove,
}: {
  file: File;
  busy: boolean;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <li className="relative aspect-square overflow-hidden rounded-xl bg-surface-secondary">
      {preview ? (
        // biome-ignore lint/performance/noImgElement: this is a local object URL, outside the image optimizer.
        <img src={preview} alt={file.name} className="size-full object-cover" />
      ) : (
        <span>{file.name}</span>
      )}
      <Button
        aria-label={t`Remove photo`}
        className="absolute right-1 top-1 size-6 min-w-0 p-0 after:absolute after:-bottom-4 after:-left-4 after:-right-1 after:-top-1"
        isDisabled={busy}
        isIconOnly
        onPress={onRemove}
        size="sm"
        variant="danger"
      >
        <Trash2 className="size-3!" aria-hidden />
      </Button>
    </li>
  );
}

function encodePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener(
      "load",
      () => {
        const encoded = String(reader.result).split(",")[1];
        if (encoded) resolve(encoded);
        else reject(new Error("Empty photo upload"));
      },
      { once: true },
    );
    reader.addEventListener("error", () => reject(reader.error), { once: true });
    reader.readAsDataURL(file);
  });
}

export function EventWallComposer({
  wall,
  onClose,
  onOpen,
  isOpen,
  allowPhotos,
}: {
  wall: Pick<Wall, "publish">;
  onClose: () => void;
  onOpen: () => void;
  isOpen: boolean;
  allowPhotos: boolean;
}) {
  const { t } = useLingui();
  const maxPhotos = EVENT_WALL_POST_PHOTOS;
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [validation, setValidation] = useState<"count" | "file" | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const mounted = useRef(false);
  const uploaded = useRef(new Map<File, EventWallPhoto>());
  const canPublish = Boolean(caption.trim() || (allowPhotos && files.length));

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function selectFiles(input: HTMLInputElement) {
    const picked = Array.from(input.files ?? []);
    input.value = "";
    const selected = [
      ...new Map([...picked, ...files].map((file) => [fileKey(file), file])).values(),
    ];
    setFailed(false);
    if (
      selected.length > maxPhotos ||
      picked.some(
        (file) => !formats.has(file.type) || file.size < 1 || file.size > EVENT_WALL_PHOTO_BYTES,
      )
    ) {
      setValidation(selected.length > maxPhotos ? "count" : "file");
      return;
    }
    setValidation(null);
    setFiles(selected);
  }
  function reset() {
    setFiles([]);
    setCaption("");
    setValidation(null);
    setFailed(false);
    uploaded.current.clear();
  }

  async function submit() {
    if (!canPublish || active.current) return;
    active.current = true;
    setBusy(true);
    setFailed(false);
    const previews: string[] = [];
    try {
      const draftPhotos = (allowPhotos ? files : []).map((file) => {
        const uri =
          typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined;
        if (uri) previews.push(uri);
        return {
          key: fileKey(file),
          uri,
          upload: async (send: (base64: string) => Promise<EventWallPhoto>) => {
            const cached = uploaded.current.get(file);
            if (cached) return cached;
            const photo = await send(await encodePhoto(file));
            uploaded.current.set(file, photo);
            return photo;
          },
        };
      });
      onClose();
      await wall.publish.mutateAsync({
        draftPhotos,
        caption: caption.trim(),
        isActive: () => mounted.current,
      });
      if (mounted.current) reset();
    } catch {
      if (mounted.current) {
        setFailed(true);
        onOpen();
      }
    } finally {
      for (const uri of previews) URL.revokeObjectURL?.(uri);
      active.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!isOpen) return null;

  return (
    <Card>
      <Card.Header>
        <Card.Title>{t`New post`}</Card.Title>
      </Card.Header>
      <Card.Content>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {allowPhotos ? (
            <div className="space-y-1">
              <Label htmlFor="event-wall-photos">{t`Photos`}</Label>
              <Input
                id="event-wall-photos"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={busy}
                onChange={(event) => selectFiles(event.currentTarget)}
              />
              <div className="space-y-1 sm:hidden">
                <Label htmlFor="event-wall-camera">{t`Camera`}</Label>
                <Input
                  id="event-wall-camera"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  disabled={busy}
                  onChange={(event) => selectFiles(event.currentTarget)}
                />
              </div>
              {files.length ? (
                <ul
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  aria-label={t`Selected photos`}
                >
                  {files.map((file) => (
                    <SelectedPhoto
                      key={fileKey(file)}
                      file={file}
                      busy={busy}
                      onRemove={() => {
                        uploaded.current.delete(file);
                        setFiles((current) => current.filter((entry) => entry !== file));
                        setValidation(null);
                      }}
                    />
                  ))}
                </ul>
              ) : null}
              {validation ? (
                <p role="alert" className="text-sm text-danger">
                  {validation === "count"
                    ? t`Select up to ${maxPhotos} photos.`
                    : t`Choose a JPEG, PNG or WebP image up to 2 MB.`}
                </p>
              ) : null}
            </div>
          ) : null}
          <TextField fullWidth isDisabled={busy} value={caption} onChange={setCaption}>
            <TextArea
              aria-label={t`Caption`}
              rows={2}
              className="field-sizing-content max-h-36 overflow-y-auto"
              placeholder={t`Write a caption`}
              maxLength={EVENT_WALL_TEXT_LIMIT}
            />
          </TextField>
          {failed ? (
            <p
              role="alert"
              className="text-sm text-danger"
            >{t`Could not publish the post. Try again.`}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" isDisabled={busy || !canPublish}>
              {busy ? t`Publishing…` : t`Publish`}
            </Button>
            <Button
              variant="outline"
              isDisabled={busy}
              onPress={() => {
                reset();
                onClose();
              }}
            >{t`Cancel`}</Button>
          </div>
        </form>
      </Card.Content>
    </Card>
  );
}
