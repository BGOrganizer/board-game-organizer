import { Button, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Send } from "lucide-react";
import { type FormEvent, useState } from "react";

export function McpSocialTextComposer({
  label,
  length,
  send,
  pending,
  disabled = false,
  error,
}: {
  label: string;
  length: number;
  send: (text: string) => Promise<unknown>;
  pending: boolean;
  disabled?: boolean;
  error: boolean;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || pending || disabled) return;
    try {
      await send(text);
      setDraft((current) => (current === draft ? "" : current));
    } catch {
      // The mutation error stays visible and the draft can be retried.
    }
  }
  return (
    <form className="space-y-2" onSubmit={(event) => void submit(event)}>
      <div className="flex items-end gap-2">
        <TextField
          fullWidth
          aria-label={label}
          value={draft}
          onChange={setDraft}
          isDisabled={disabled}
        >
          <TextArea rows={1} placeholder={label} maxLength={length} />
        </TextField>
        <Button
          size="sm"
          isIconOnly
          type="submit"
          aria-label={t`Send`}
          isDisabled={pending || disabled || !draft.trim()}
        >
          <Send size={16} aria-hidden />
        </Button>
      </div>
      {error && <p role="alert">{t`Could not send. Try again.`}</p>}
    </form>
  );
}
