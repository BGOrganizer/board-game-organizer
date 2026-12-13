"use client";

import type { ComponentProps, ReactNode } from "react";
import { GroupedRow } from "./GroupedRow";
import { UserIdentity } from "./UserIdentity";

/** Application user identity and separate actions, shared by lists and pickers. */
export function UserListRow({
  actions,
  className,
  as,
  pending = false,
  ...identity
}: ComponentProps<typeof UserIdentity> & {
  actions?: ReactNode;
  pending?: boolean;
  className?: string;
  as?: "li" | "div";
}) {
  return (
    <GroupedRow as={as} className={className} pending={pending}>
      <UserIdentity
        {...identity}
        onPress={pending ? undefined : identity.onPress}
        badge={pending ? undefined : identity.badge}
        topBadge={pending ? undefined : identity.topBadge}
        titleAccessory={pending ? undefined : identity.titleAccessory}
      />
      {actions && !pending ? (
        <div className="flex max-w-36 shrink-0 empty:hidden flex-wrap items-center justify-end gap-1 sm:max-w-none [&_button]:min-h-11 [&_button]:min-w-11 sm:[&_button]:min-h-0 sm:[&_button]:min-w-0">
          {actions}
        </div>
      ) : null}
    </GroupedRow>
  );
}
