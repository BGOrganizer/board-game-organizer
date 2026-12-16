"use client";

import { formatLocationAddress } from "@board-game-organizer/shared";
import { Button } from "@heroui/react";
import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import {
  ExpandableGroupedRow,
  type GroupedRowDisclosure,
} from "@/components/common/ui/ExpandableGroupedRow";
import { GroupedRow } from "@/components/common/ui/GroupedRow";

export function LocationListRow({
  name,
  address,
  leading,
  titleAccessory,
  actions,
  children,
  onPress,
  label,
  disclosure,
  pending = false,
}: {
  name: string;
  address?: string;
  leading?: ReactNode;
  titleAccessory?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  onPress?: () => void;
  label?: string;
  disclosure?: GroupedRowDisclosure;
  pending?: boolean;
}) {
  const identity = (
    <div className="min-w-0 flex-1 text-left">
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 truncate text-sm font-medium" title={name}>
          {name}
        </p>
        {titleAccessory}
      </div>
      {address ? (
        <p className="truncate text-xs text-muted" title={address}>
          {formatLocationAddress(address)}
        </p>
      ) : null}
      {children}
    </div>
  );
  const marker = leading ?? <MapPin className="size-5 shrink-0 text-muted" aria-hidden />;
  if (disclosure) {
    return (
      <ExpandableGroupedRow
        pending={pending}
        disclosure={{
          ...disclosure,
          label: address
            ? `${disclosure.label}, ${formatLocationAddress(address)}`
            : disclosure.label,
        }}
        summary={
          <>
            {marker}
            {identity}
          </>
        }
        actions={actions}
      />
    );
  }
  return (
    <GroupedRow className="flex-wrap" pending={pending}>
      {marker}
      {onPress && !pending ? (
        <Button
          data-form-control
          variant="ghost"
          className="h-auto min-h-11 min-w-0 flex-1 justify-start px-0"
          aria-label={label ?? name}
          onPress={onPress}
        >
          {identity}
        </Button>
      ) : (
        identity
      )}
      {actions}
    </GroupedRow>
  );
}
