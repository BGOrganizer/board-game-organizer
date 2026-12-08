"use client";

import { Button } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function FilterChips<Key extends string>({
  options,
  selected,
  onToggle,
  children,
}: {
  options: readonly { key: Key; label: string; icon: LucideIcon; disabled?: boolean }[];
  selected: readonly Key[];
  onToggle: (key: Key) => void;
  children?: ReactNode;
}) {
  return options.length ? (
    <div className="flex flex-wrap items-center gap-1">
      {options.map(({ key, label, icon: Icon, disabled }) => {
        const active = selected.includes(key);
        return (
          <Button
            key={key}
            size="sm"
            variant={active ? "primary" : "secondary"}
            isDisabled={disabled}
            aria-pressed={active}
            onPress={() => onToggle(key)}
            className="relative isolate h-7 min-w-11 gap-1 rounded-lg bg-transparent px-1.5 py-0 text-foreground text-xs before:pointer-events-none before:absolute before:inset-x-0 before:top-1/2 before:-z-10 before:h-7 before:-translate-y-1/2 before:rounded-lg before:bg-surface-secondary hover:before:bg-default aria-pressed:text-accent-foreground aria-pressed:before:bg-accent aria-pressed:hover:before:bg-accent [@media(pointer:coarse)]:h-11"
          >
            <Icon className="m-0 size-3.5" aria-hidden="true" />
            {label}
          </Button>
        );
      })}
      {children}
    </div>
  ) : null;
}
