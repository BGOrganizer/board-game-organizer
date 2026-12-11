"use client";

import type { NotificationImage } from "@board-game-organizer/schemas";
import { createResourceArtwork } from "@board-game-organizer/shared/artwork";
import { ImageOff } from "lucide-react";
import { memo, useMemo, useState } from "react";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export const NotificationArtwork = memo(function NotificationArtwork({
  image,
}: {
  image: NotificationImage;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const variant = image.type === "artwork" ? image.variant : undefined;
  const seed = image.type === "artwork" ? image.seed : undefined;
  const logo = image.type === "artwork" ? image.logo : undefined;
  const generated = useMemo(
    () =>
      variant && seed && (!logo || failedUrl === logo)
        ? `data:image/svg+xml,${encodeURIComponent(createResourceArtwork(variant, seed, "none").svg)}`
        : undefined,
    [variant, seed, logo, failedUrl],
  );
  if (image.type === "person")
    return (
      <span className="shrink-0" aria-hidden="true">
        <UserAvatar name={image.name} avatarUrl={image.url} size="md" />
      </span>
    );
  const src = image.type === "game" ? image.url : (generated ?? image.logo);
  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-lg bg-default"
    >
      {src && src !== failedUrl ? (
        // biome-ignore lint/performance/noImgElement: Catalog covers and authorized data URIs do not use the Next.js optimizer.
        <img
          src={src}
          alt=""
          height={40}
          width={40}
          loading="lazy"
          className="size-10 rounded-lg object-contain"
          onError={() => setFailedUrl(src)}
        />
      ) : (
        <ImageOff className="size-4 text-muted" />
      )}
    </span>
  );
});
