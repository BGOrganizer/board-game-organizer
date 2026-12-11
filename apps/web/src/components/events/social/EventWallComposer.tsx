"use client";

import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
} from "@board-game-organizer/schemas";

import type { useEventWall } from "@board-game-organizer/shared";
import { Button, Card, Input, Label, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";

type Wall = ReturnType<typeof useEventWall>;

const formats = new Set(["image/jpeg", "image/png", "image/webp"]);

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
}: {
  wall: Pick<Wall, "publish" | "uploadPhoto">;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const maxPhotos = EVENT_WALL_POST_PHOTOS;
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [validation, setValidation] = useState<"count" | "file" | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const uploaded = useRef(new Map<File, string>());

  async function submit() {
    if (!files.length || validation || active.current) return;
    active.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const photoIds: string[] = [];
      for (const file of files) {
        let photoId = uploaded.current.get(file);
        if (!photoId) {
          const photo = await wall.uploadPhoto.mutateAsync(await encodePhoto(file));
          photoId = photo.id;
          uploaded.current.set(file, photoId);
        }
        photoIds.push(photoId);
      }
      await wall.publish.mutateAsync({ photoIds, caption: caption.trim() });
      onClose();
    } catch {
      setFailed(true);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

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
          <div className="space-y-1">
            <Label htmlFor="event-wall-photos">{t`Photos`}</Label>
            <Input
              id="event-wall-photos"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              required
              disabled={busy}
              onChange={(event) => {
                const picked = Array.from(event.currentTarget.files ?? []);
                setFailed(false);
                uploaded.current.clear();
                if (
                  picked.length > maxPhotos ||
                  picked.some(
                    (file) =>
                      !formats.has(file.type) ||
                      file.size < 1 ||
                      file.size > EVENT_WALL_PHOTO_BYTES,
                  )
                ) {
                  setValidation(picked.length > maxPhotos ? "count" : "file");
                  setFiles([]);
                  event.currentTarget.value = "";
                  return;
                }
                setValidation(null);
                setFiles(picked);
              }}
            />
            {files.length ? (
              <ul className="space-y-1 text-sm text-muted" aria-label={t`Selected photos`}>
                {files.map((file) => (
                  <li
                    className="[overflow-wrap:anywhere]"
                    key={`${file.name}:${file.size}:${file.lastModified}`}
                  >
                    {file.name}
                  </li>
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
          <TextField fullWidth isDisabled={busy} value={caption} onChange={setCaption}>
            <Label>{t`Caption`}</Label>
            <TextArea rows={2} placeholder={t`Write a caption`} maxLength={EVENT_WALL_TEXT_LIMIT} />
          </TextField>
          {failed ? (
            <p
              role="alert"
              className="text-sm text-danger"
            >{t`Could not publish the post. Try again.`}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" isDisabled={busy || !files.length}>
              {busy ? t`Publishing…` : t`Publish`}
            </Button>
            <Button variant="ghost" isDisabled={busy} onPress={onClose}>{t`Cancel`}</Button>
          </div>
        </form>
      </Card.Content>
    </Card>
  );
}
