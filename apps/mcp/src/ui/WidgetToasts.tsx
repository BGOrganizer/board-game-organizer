import { Toast, type ToastContentValue, ToastQueue } from "@heroui/react/toast";
import { useLingui } from "@lingui/react/macro";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { RejectedToolCall } from "./protocol";

function createToastScope() {
  const queue = new ToastQueue<ToastContentValue>();
  let generation = 0;
  return {
    queue,
    capture() {
      const current = generation;
      return (content: ToastContentValue) => {
        if (current === generation) queue.add(content, { timeout: 4000 });
      };
    },
    reset() {
      generation++;
      queue.clear();
    },
  };
}

function ignoreToast() {}

const ToastScope = createContext<Pick<ReturnType<typeof createToastScope>, "capture" | "reset">>({
  capture: () => ignoreToast,
  reset: ignoreToast,
});

export function WidgetToastProvider({ children }: { children: ReactNode }) {
  const { t } = useLingui();
  const [scope] = useState(createToastScope);
  useEffect(() => scope.reset, [scope]);
  return (
    <ToastScope.Provider value={scope}>
      {children}
      <Toast.Provider queue={scope.queue} placement="top end">
        {({ toast }) => (
          <Toast toast={toast} variant={toast.content.variant}>
            <Toast.Indicator variant={toast.content.variant} />
            <Toast.Content>
              <Toast.Title>{toast.content.title}</Toast.Title>
              {toast.content.description ? (
                <Toast.Description>{toast.content.description}</Toast.Description>
              ) : null}
            </Toast.Content>
            <Toast.CloseButton aria-label={t`Dismiss notification`} />
          </Toast>
        )}
      </Toast.Provider>
    </ToastScope.Provider>
  );
}

export function useResetWidgetToasts() {
  return useContext(ToastScope).reset;
}

export function useWidgetToast() {
  const { t } = useLingui();
  const show = useContext(ToastScope).capture();
  const failure = (title: string, restored = false) =>
    show({
      title,
      description: restored ? t`Previous state restored.` : undefined,
      variant: "danger",
    });
  return {
    optimistic: () => show({ title: t`Change applied`, variant: "success" }),
    success: (title: string) => show({ title, variant: "success" }),
    failure,
    failedWrite: (error: Error, title: string, restored = false) =>
      error instanceof RejectedToolCall && error.status !== 408
        ? failure(title, restored)
        : failure(
            t`Could not verify whether this action was saved. Check the current state before retrying.`,
          ),
  };
}
