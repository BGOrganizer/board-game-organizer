import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
} from "@board-game-organizer/schemas";
import type { useEventWall } from "@board-game-organizer/shared";
import * as ImagePicker from "expo-image-picker";
import { BottomSheet } from "heroui-native/bottom-sheet";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Label } from "heroui-native/label";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { ImagePlus, Trash2 } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Image, Keyboard, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormInteractionScope } from "@/components/common/ui/FormInteractionScope";
import { Input } from "@/components/common/ui/Input";
import { InputField } from "@/components/common/ui/InputField";
import { InputScrollView } from "@/components/common/ui/InputScrollView";
import { useT } from "@/lib/i18n";

type DraftPhoto = { uri: string; base64: string; uploadedId?: string };

export function EventWallComposer({
  wall,
  onClose,
}: {
  wall: ReturnType<typeof useEventWall>;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [foreground, danger] = useThemeColor(["foreground", "danger-soft-foreground"]);
  const [caption, setCaption] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const pickPhotos = async () => {
    if (busy.current || photos.length >= EVENT_WALL_POST_PHOTOS) return;
    const remaining = EVENT_WALL_POST_PHOTOS - photos.length;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      // The system picker grants access to the chosen files without a library-wide permission.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: remaining > 1,
        selectionLimit: remaining,
        quality: 0.65,
        base64: true,
        exif: false,
      });
      if (result.canceled || !mounted.current) return;
      const next = new Map(photos.map((photo) => [photo.uri, photo]));
      for (const asset of result.assets) {
        const bytes = asset.base64?.replace(/=+$/, "").length ?? 0;
        if (!asset.base64 || Math.floor((bytes * 3) / 4) > EVENT_WALL_PHOTO_BYTES) {
          setError(t("Choose a supported photo up to 2 MB"));
          continue;
        }
        if (!next.has(asset.uri) && next.size < EVENT_WALL_POST_PHOTOS) {
          next.set(asset.uri, { uri: asset.uri, base64: asset.base64 });
        }
      }
      setPhotos([...next.values()]);
    } catch {
      if (mounted.current) setError(t("Could not select photos"));
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  const publish = async () => {
    if (busy.current || !photos.length) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const photoIds: string[] = [];
      for (const photo of photos) {
        if (!mounted.current) return;
        const id = photo.uploadedId ?? (await wall.uploadPhoto.mutateAsync(photo.base64)).id;
        photoIds.push(id);
        if (mounted.current && !photo.uploadedId) {
          setPhotos((current) =>
            current.map((entry) =>
              entry.uri === photo.uri ? { ...entry, uploadedId: id } : entry,
            ),
          );
        }
      }
      if (!mounted.current) return;
      await wall.publish.mutateAsync({ caption: caption.trim(), photoIds });
      if (mounted.current) {
        Keyboard.dismiss();
        onClose();
      }
    } catch {
      if (mounted.current) setError(t("Could not publish event post"));
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  return (
    <BottomSheet
      isOpen
      onOpenChange={() => {
        if (!busy.current) onClose();
      }}
    >
      <BottomSheet.Portal unstable_accessibilityContainerViewIsModal>
        <BottomSheet.Overlay testID="event-wall-composer-overlay" isCloseOnPress={!pending} />
        <BottomSheet.Content
          enablePanDownToClose={!pending}
          keyboardBehavior="extend"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          topInset={insets.top}
        >
          <BottomSheet.Title>{t("New post")}</BottomSheet.Title>
          <FormInteractionScope>
            <InputScrollView
              sizing="content"
              contentContainerStyle={{ gap: 12, paddingBottom: Math.max(12, insets.bottom) }}
            >
              <InputField>
                <TextField>
                  <Label>{t("Caption")}</Label>
                  <Input
                    multiline
                    maxLength={EVENT_WALL_TEXT_LIMIT}
                    accessibilityLabel={t("Caption")}
                    testID="event-wall-caption"
                    placeholder={t("Write a caption")}
                    value={caption}
                    onChangeText={setCaption}
                    editable={!pending}
                  />
                </TextField>
              </InputField>
              {photos.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {photos.map((photo) => (
                    <View key={photo.uri} style={{ gap: 4 }}>
                      <Image
                        source={{ uri: photo.uri }}
                        accessibilityLabel={t("Selected photo")}
                        style={{ width: 72, height: 72, borderRadius: 8 }}
                      />
                      <Button
                        isIconOnly
                        size="sm"
                        variant="danger-soft"
                        style={{ minWidth: 44, minHeight: 44 }}
                        accessibilityLabel={t("Remove photo")}
                        isDisabled={pending}
                        onPress={() =>
                          setPhotos((current) => current.filter((entry) => entry.uri !== photo.uri))
                        }
                      >
                        <Trash2 size={18} color={danger} accessible={false} />
                      </Button>
                    </View>
                  ))}
                </View>
              ) : null}
              {error ? (
                <Typography accessibilityRole="alert" className="text-danger">
                  {error}
                </Typography>
              ) : null}
              <Button
                variant="secondary"
                isDisabled={pending || photos.length >= EVENT_WALL_POST_PHOTOS}
                onPress={() => void pickPhotos()}
                testID="event-wall-choose-photos"
              >
                <ImagePlus size={18} color={foreground} accessible={false} />
                <Button.Label>{t("Add photos")}</Button.Label>
              </Button>
              <Button
                testID="event-wall-publish"
                isDisabled={pending || !photos.length}
                onPress={() => void publish()}
              >
                <Button.Label>{t("Publish post")}</Button.Label>
              </Button>
              <Button variant="ghost" isDisabled={pending} onPress={onClose}>
                <Button.Label>{t("Cancel")}</Button.Label>
              </Button>
            </InputScrollView>
          </FormInteractionScope>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
