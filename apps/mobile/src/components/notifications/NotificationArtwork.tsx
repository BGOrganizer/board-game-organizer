import type { NotificationImage } from "@board-game-organizer/schemas";
import { createResourceArtwork } from "@board-game-organizer/shared/artwork";
import { useThemeColor } from "heroui-native/hooks";
import { ImageOff } from "lucide-react-native";
import { memo, useMemo, useState } from "react";
import { Image, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { UserAvatar } from "@/components/common/ui/UserAvatar";

export const NotificationArtwork = memo(function NotificationArtwork({
  image,
}: {
  image: NotificationImage;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const muted = useThemeColor("muted");
  const variant = image.type === "artwork" ? image.variant : undefined;
  const seed = image.type === "artwork" ? image.seed : undefined;
  const logo = image.type === "artwork" ? image.logo : undefined;
  const generated = useMemo(
    () =>
      variant && seed && (!logo || failedUrl === logo)
        ? createResourceArtwork(variant, seed, "none").svg
        : undefined,
    [variant, seed, logo, failedUrl],
  );
  if (image.type === "person")
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <UserAvatar name={image.name} avatarUrl={image.url} />
      </View>
    );
  const src = image.type === "game" ? image.url : image.logo;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="overflow-hidden rounded-lg bg-default"
      style={{
        width: 40,
        height: 40,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {generated ? (
        <SvgXml xml={generated} width={40} height={40} />
      ) : src && src !== failedUrl ? (
        <Image
          source={{ uri: src }}
          resizeMode="contain"
          accessible={false}
          style={{ width: 40, height: 40 }}
          onError={() => setFailedUrl(src)}
        />
      ) : (
        <ImageOff size={16} color={muted} accessible={false} />
      )}
    </View>
  );
});
