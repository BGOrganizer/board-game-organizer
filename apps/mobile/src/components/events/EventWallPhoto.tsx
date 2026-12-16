import { type CommunityApiOptions, eventWallPhotoRequest } from "@board-game-organizer/shared";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Skeleton } from "heroui-native/skeleton";
import { ImageOff } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Image, type ImageStyle, Pressable, View } from "react-native";
import { useT } from "@/lib/i18n";

export function EventWallPhoto({
  options,
  eventId,
  photoId,
  size,
  style,
  onOpen,
  disabled = false,
}: {
  options: CommunityApiOptions;
  eventId: string;
  photoId: string;
  size: "thumbnail" | "full";
  style: ImageStyle;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const t = useT();
  const muted = useThemeColor("muted");
  const [photo, setPhoto] = useState<{ key: string; uri?: string }>();
  const [attempt, setAttempt] = useState(0);
  const { apiUrl, enabled, getToken, protectionBypass, userId } = options;
  const key = JSON.stringify([apiUrl, userId, eventId, photoId, size, attempt]);

  useEffect(() => {
    if (!userId || enabled === false) return;
    const controller = new AbortController();
    const reader = new FileReader();
    reader.onload = () => {
      if (controller.signal.aborted) return;
      const uri =
        typeof reader.result === "string" && reader.result.startsWith("data:image/")
          ? reader.result
          : undefined;
      setPhoto({ key, uri });
    };
    reader.onerror = () => {
      if (!controller.signal.aborted) setPhoto({ key });
    };
    void (async () => {
      try {
        const { url, headers } = await eventWallPhotoRequest(
          { apiUrl, enabled, getToken, protectionBypass, userId },
          eventId,
          photoId,
          size,
        );
        const response = await fetch(url, {
          headers,
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Image unavailable");
        const blob = await response.blob();
        if (!controller.signal.aborted) reader.readAsDataURL(blob);
      } catch {
        if (!controller.signal.aborted) setPhoto({ key });
      }
    })();
    return () => {
      controller.abort();
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [apiUrl, enabled, eventId, getToken, key, photoId, protectionBypass, size, userId]);

  if (!userId || enabled === false || photo?.key !== key) return <Skeleton style={style} />;
  if (photo.uri) {
    const image = (
      <Image
        source={{ uri: photo.uri }}
        resizeMode={size === "full" ? "contain" : "cover"}
        accessible={!onOpen}
        accessibilityLabel={onOpen ? undefined : t("Event photo")}
        style={style}
      />
    );
    return onOpen ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("Open event photo")}
        testID="event-wall-open-photo"
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={onOpen}
      >
        {image}
      </Pressable>
    ) : (
      image
    );
  }
  return (
    <View
      className="bg-default"
      style={{ alignItems: "center", justifyContent: "center", ...style }}
    >
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        accessibilityLabel={t("Retry loading photo")}
        isDisabled={disabled}
        style={{ minWidth: 44, minHeight: 44 }}
        onPress={() => setAttempt((previous) => previous + 1)}
      >
        <ImageOff color={muted} size={20} accessible={false} />
      </Button>
    </View>
  );
}
