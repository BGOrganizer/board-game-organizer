"use client";

import { type CommunityApiOptions, eventWallPhotoRequest } from "@board-game-organizer/shared";
import { Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";

export function EventWallImage({
  options,
  eventId,
  photoId,
  size,
}: {
  options: CommunityApiOptions;
  eventId: string;
  photoId: string;
  size: "thumbnail" | "full";
}) {
  const { t } = useLingui();
  const blob = useQuery({
    queryKey: ["event-wall-photo", options.apiUrl, options.userId, eventId, photoId, size],
    enabled: Boolean(options.userId) && options.enabled !== false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const { url, headers } = await eventWallPhotoRequest(options, eventId, photoId, size);
      const response = await fetch(url, { headers, signal });
      if (!response.ok) throw new Error("Event photo unavailable");
      return response.blob();
    },
  });
  const [source, setSource] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob.data) return;
    const url = URL.createObjectURL(blob.data);
    setSource({ blob: blob.data, url });
    return () => URL.revokeObjectURL(url);
  }, [blob.data]);

  if (blob.isError) {
    return (
      <span
        className="flex aspect-square size-full items-center justify-center bg-surface-secondary text-muted"
        role="img"
        aria-label={t`Photo unavailable`}
      >
        <ImageOff className="size-6" aria-hidden />
      </span>
    );
  }
  if (!source || source.blob !== blob.data) return <Skeleton className="aspect-square size-full" />;
  return (
    // biome-ignore lint/performance/noImgElement: authenticated images use locally authorized object URLs.
    <img
      alt={size === "full" ? t`Event photo` : ""}
      src={source.url}
      className={
        size === "full"
          ? "max-h-[70dvh] w-full object-contain"
          : "aspect-square size-full object-cover"
      }
    />
  );
}
