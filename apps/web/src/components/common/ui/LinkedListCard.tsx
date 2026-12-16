"use client";

import Link from "next/link";
import {
  type CardNavigation,
  cardNavigationClassName,
  LinkedListCardLayout,
  type LinkedListCardLayoutProps,
} from "./LinkedListCardLayout";

export const renderWebCardNavigation: CardNavigation = ({
  href,
  label,
  description,
  disabled,
  onOpen,
}) =>
  disabled ? (
    // biome-ignore lint/a11y/useSemanticElements: A disabled destination must not have a usable href.
    <span
      role="link"
      aria-label={label}
      aria-description={description}
      aria-disabled="true"
      tabIndex={-1}
      className={cardNavigationClassName}
    />
  ) : (
    <Link
      href={href}
      aria-label={label}
      aria-description={description}
      aria-disabled={disabled}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen?.();
      }}
      className={cardNavigationClassName}
    />
  );

/** Stretched navigation and informational controls stay siblings. */
export function LinkedListCard(props: LinkedListCardLayoutProps) {
  return <LinkedListCardLayout {...props} renderNavigation={renderWebCardNavigation} />;
}
