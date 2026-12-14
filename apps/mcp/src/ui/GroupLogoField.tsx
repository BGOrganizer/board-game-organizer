import { GROUP_LOGO_CHUNK_BYTES, startGroupLogoSchema } from "@board-game-organizer/schemas";
import { bytesToBase64 } from "@board-game-organizer/shared";
import { Button, Card, Label } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import type { App } from "@modelcontextprotocol/ext-apps";
import { Image as ImageIcon, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { callTool } from "./protocol";
import { useWidgetToast } from "./WidgetToasts";

const logoResult = z.object({ id: z.uuid() });

export function GroupLogoField({
  app,
  viewerUserId,
  value,
  onChange,
  onPendingChange,
  required,
  disabled,
}: {
  app: App;
  viewerUserId?: string;
  value: string | null;
  onChange: (assetId: string | null) => void;
  onPendingChange: (pending: boolean) => void;
  required: boolean;
  disabled: boolean;
}) {
  const { t } = useLingui();
  const toast = useWidgetToast();
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [pendingName, setPendingName] = useState<string>();
  const pending = pendingName !== undefined;
  const [failed, setFailed] = useState(false);
  const [fileName, setFileName] = useState("");

  async function upload(file: File) {
    if (uploading.current || disabled) return;
    const parsed = startGroupLogoSchema.safeParse({ mimeType: file.type, byteLength: file.size });
    if (!parsed.success) {
      setFailed(true);
      return;
    }
    uploading.current = true;
    setPendingName(file.name);
    onPendingChange(true);
    setFailed(false);
    try {
      const asset = logoResult.parse(
        await callTool(app, "start_group_logo", { body: parsed.data }, undefined, viewerUserId),
      );
      const params = { assetId: asset.id };
      for (let offset = 0; offset < file.size; offset += GROUP_LOGO_CHUNK_BYTES) {
        const bytes = new Uint8Array(
          await file.slice(offset, offset + GROUP_LOGO_CHUNK_BYTES).arrayBuffer(),
        );
        await callTool(
          app,
          "upload_group_logo_chunk",
          {
            params,
            body: { offset, base64: bytesToBase64(bytes) },
          },
          undefined,
          viewerUserId,
        );
      }
      const complete = logoResult.parse(
        await callTool(app, "complete_group_logo", { params }, undefined, viewerUserId),
      );
      setFileName(file.name);
      onChange(complete.id);
      toast.success(t`Group logo uploaded`);
    } catch {
      setFailed(true);
      toast.failure(t`Could not upload logo`);
    } finally {
      uploading.current = false;
      setPendingName(undefined);
      onPendingChange(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="group-logo">
        {t`Group logo`}
        {required ? (
          <span aria-hidden className="text-danger">
            {" "}
            *
          </span>
        ) : null}
      </Label>
      <input
        ref={input}
        id="group-logo"
        className="sr-only"
        tabIndex={-1}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void upload(file);
          event.currentTarget.value = "";
        }}
      />
      <Card aria-busy={pending || undefined} className={pending ? "p-0 opacity-55" : "p-0"}>
        <Card.Content className="flex min-w-0 flex-row flex-wrap items-center gap-2 p-3">
          <ImageIcon className="size-5 text-muted" aria-hidden />
          {pending || value ? (
            <span className="min-w-0 flex-1 break-words text-sm">{pendingName ?? fileName}</span>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            isDisabled={disabled || pending}
            onPress={() => input.current?.click()}
          >
            <Upload className="size-4" aria-hidden />
            {t`Upload group logo`}
          </Button>
          {value ? (
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              type="button"
              isDisabled={disabled || pending}
              aria-label={t`Remove logo`}
              onPress={() => onChange(null)}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          ) : null}
        </Card.Content>
      </Card>
      {failed ? (
        <p role="alert" className="text-sm text-danger">{t`Could not upload logo`}</p>
      ) : null}
    </div>
  );
}
