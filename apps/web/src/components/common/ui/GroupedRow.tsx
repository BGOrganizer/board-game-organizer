import type { CSSProperties, ReactNode } from "react";

export function GroupedRow({
  children,
  className = "",
  style,
  as: Element = "li",
  pending = false,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  as?: "li" | "div";
  pending?: boolean;
}) {
  return (
    <Element
      style={style}
      aria-disabled={pending || undefined}
      className={`relative flex min-w-0 items-center gap-2 p-3 pl-4 ${className} ${pending ? "opacity-55" : ""}`}
    >
      {children}
    </Element>
  );
}
