import {
  EVENT_WALL_PHOTO_BYTES,
  EVENT_WALL_POST_PHOTOS,
  EVENT_WALL_TEXT_LIMIT,
  type EventWallPhoto,
} from "@board-game-organizer/schemas";
import type { useEventWall } from "@board-game-organizer/shared";
import * as ImagePicker from "expo-image-picker";
import { BottomSheet } from "heroui-native/bottom-sheet";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { Camera, Image as ImageIcon, Trash2 } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { AppState, Image, Keyboard, Linking, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormInteractionScope } from "@/components/common/ui/FormInteractionScope";
import { Input } from "@/components/common/ui/Input";
import { InputField } from "@/components/common/ui/InputField";
import { InputScrollView } from "@/components/common/ui/InputScrollView";
import { useT } from "@/lib/i18n";

type DraftPhoto = { uri: string; base64: string; uploaded?: EventWallPhoto };

export function EventWallComposer({
  wall,
  photoUploadsAvailable,
  onClose,
}: {
  wall: ReturnType<typeof useEventWall>;
  photoUploadsAvailable: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [foreground, dangerForeground] = useThemeColor(["foreground", "danger-foreground"]);
  const [caption, setCaption] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [pending, setPending] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [cameraSettings, setCameraSettings] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!cameraSettings) return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void ImagePicker.getCameraPermissionsAsync()
        .then((permission) => {
          if (!mounted.current || !permission.granted) return;
          setCameraSettings(false);
          setError((message) => (message === t("Camera permission is required") ? "" : message));
        })
        .catch(() => {
          if (mounted.current) setError(t("Could not read photo permissions"));
        });
    });
    return () => listener.remove();
  }, [cameraSettings, t]);

  const canAddPhoto = photoUploadsAvailable && photos.length < EVENT_WALL_POST_PHOTOS;
  const canPublish =
    Boolean(caption.trim() || photos.length) && (photoUploadsAvailable || !photos.length);

  function close() {
    Keyboard.dismiss();
    onClose();
  }

  const pickPhoto = async (source: "camera" | "library") => {
    if (busy.current || !canAddPhoto) return;
    busy.current = true;
    setPending(true);
    setError("");
    Keyboard.dismiss();
    try {
      if (source === "camera") {
        let permission = await ImagePicker.getCameraPermissionsAsync();
        if (!permission.granted && permission.canAskAgain && mounted.current) {
          await ImagePicker.requestCameraPermissionsAsync();
          permission = await ImagePicker.getCameraPermissionsAsync();
        }
        if (!mounted.current) return;
        setCameraSettings(!permission.granted && !permission.canAskAgain);
        if (!permission.granted) {
          setError(t("Camera permission is required"));
          return;
        }
      }
      // The system picker grants access to the chosen files without a library-wide permission.
      const result = await (source === "camera"
        ? ImagePicker.launchCameraAsync
        : ImagePicker.launchImageLibraryAsync)({
        mediaTypes: ["images"],
        allowsMultipleSelection: false,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.65,
        base64: true,
        exif: false,
      });
      if (result.canceled || !mounted.current) return;
      const asset = result.assets[0];
      const base64 = asset?.base64;
      if (
        !asset ||
        !base64 ||
        Math.floor((base64.replace(/=+$/, "").length * 3) / 4) > EVENT_WALL_PHOTO_BYTES
      ) {
        setError(t("Choose a supported photo up to 2 MB"));
        return;
      }
      setPhotos((current) =>
        current.length < EVENT_WALL_POST_PHOTOS && !current.some((photo) => photo.uri === asset.uri)
          ? [...current, { uri: asset.uri, base64 }]
          : current,
      );
    } catch {
      if (mounted.current) setError(t("Could not select photos"));
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  const publish = async () => {
    if (busy.current || !canPublish) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      Keyboard.dismiss();
      setPublishing(true);
      await wall.publish.mutateAsync({
        caption: caption.trim(),
        isActive: () => mounted.current,
        draftPhotos: photos.map((photo) => ({
          key: photo.uri,
          uri: photo.uri,
          upload: async (send) => {
            if (photo.uploaded) return photo.uploaded;
            const uploaded = await send(photo.base64);
            if (mounted.current) {
              setPhotos((current) =>
                current.map((entry) => (entry.uri === photo.uri ? { ...entry, uploaded } : entry)),
              );
            }
            return uploaded;
          },
        })),
      });
      if (mounted.current) onClose();
    } catch {
      if (mounted.current) {
        setError(t("Could not publish event post"));
        setPublishing(false);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  if (publishing) return null;

  return (
    <BottomSheet
      isOpen
      onOpenChange={(open) => {
        if (!open && !busy.current) close();
      }}
    >
      <BottomSheet.Portal disableFullWindowOverlay unstable_accessibilityContainerViewIsModal>
        <BottomSheet.Overlay testID="event-wall-composer-overlay" isCloseOnPress={!pending} />
        <BottomSheet.Content
          enablePanDownToClose={!pending}
          keyboardBehavior="interactive"
          keyboardBlurBehavior="restore"
          android_keyboardInputMode="adjustResize"
          topInset={insets.top}
          bottomInset={insets.bottom}
        >
          <BottomSheet.Title>{t("New post")}</BottomSheet.Title>
          <FormInteractionScope>
            <InputScrollView
              sizing="content"
              contentContainerStyle={{ gap: 12, paddingBottom: Math.max(12, insets.bottom) }}
            >
              <InputField>
                <TextField>
                  <Input
                    multiline
                    maxLength={EVENT_WALL_TEXT_LIMIT}
                    accessibilityLabel={t("Caption")}
                    testID="event-wall-caption"
                    placeholder={t("Write a caption")}
                    value={caption}
                    onChangeText={setCaption}
                    onBlur={Keyboard.dismiss}
                    editable={!pending}
                  />
                </TextField>
              </InputField>
              {photos.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {photos.map((photo) => (
                    <View key={photo.uri} style={{ position: "relative" }}>
                      <Image
                        source={{ uri: photo.uri }}
                        accessibilityLabel={t("Selected photo")}
                        style={{ width: 72, height: 72, borderRadius: 8 }}
                      />
                      <Button
                        isIconOnly
                        size="sm"
                        variant="danger"
                        hitSlop={{ top: 0, right: 0, bottom: 12, left: 12 }}
                        style={{
                          position: "absolute",
                          top: 0,
                          right: 0,
                          width: 32,
                          height: 32,
                        }}
                        accessibilityLabel={t("Remove photo")}
                        isDisabled={pending}
                        onPress={() =>
                          setPhotos((current) => current.filter((entry) => entry.uri !== photo.uri))
                        }
                      >
                        <Trash2 size={14} color={dangerForeground} accessible={false} />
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
              {photoUploadsAvailable ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button
                    variant="secondary"
                    style={{ flex: 1 }}
                    isDisabled={pending || !canAddPhoto}
                    onPress={() => void pickPhoto("camera")}
                    testID="event-wall-take-photo"
                  >
                    <Camera size={18} color={foreground} accessible={false} />
                    <Button.Label>{t("Camera")}</Button.Label>
                  </Button>
                  <Button
                    variant="secondary"
                    style={{ flex: 1 }}
                    isDisabled={pending || !canAddPhoto}
                    onPress={() => void pickPhoto("library")}
                    testID="event-wall-choose-photos"
                  >
                    <ImageIcon size={18} color={foreground} accessible={false} />
                    <Button.Label>{t("Photo library")}</Button.Label>
                  </Button>
                </View>
              ) : null}
              {photoUploadsAvailable && cameraSettings ? (
                <Button
                  variant="outline"
                  isDisabled={pending}
                  onPress={() =>
                    void Linking.openSettings().catch(() => {
                      if (mounted.current) setError(t("Could not open settings"));
                    })
                  }
                >
                  <Button.Label>{t("Open settings")}</Button.Label>
                </Button>
              ) : null}
              <Button
                testID="event-wall-publish"
                isDisabled={pending || !canPublish}
                onPress={() => void publish()}
              >
                <Button.Label>{t("Publish post")}</Button.Label>
              </Button>
              <Button
                testID="event-wall-cancel-post"
                variant="outline"
                isDisabled={pending}
                onPress={close}
              >
                <Button.Label>{t("Cancel")}</Button.Label>
              </Button>
            </InputScrollView>
          </FormInteractionScope>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
