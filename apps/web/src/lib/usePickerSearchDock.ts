"use client";

import { type FocusEvent, useState } from "react";

export function usePickerSearchDock(enabled = true) {
  const [top, setTop] = useState<number | null>(null);
  return {
    active: top !== null,
    reset: () => setTop(null),
    style:
      top === null
        ? undefined
        : {
            position: "fixed" as const,
            top,
            bottom: "auto",
            maxHeight: `calc(var(--app-visible-height, 100dvh) - ${top}px - 8px)`,
          },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (!enabled || !(event.target instanceof HTMLInputElement)) return;
      const header = document.querySelector("[data-app-header]");
      if (header) setTop(header.getBoundingClientRect().bottom + 8);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setTop(null);
    },
  };
}
