import { ListGroup } from "heroui-native/list-group";
import type { ReactNode } from "react";

export function GroupedRow({
  children,
  testID,
  pending = false,
}: {
  children: ReactNode;
  testID?: string;
  pending?: boolean;
}) {
  return (
    <ListGroup.Item
      testID={testID}
      accessible={false}
      style={{ padding: 12, paddingLeft: 16, gap: 8, opacity: pending ? 0.55 : undefined }}
      pointerEvents={pending ? "none" : undefined}
      accessibilityState={pending ? { disabled: true } : undefined}
    >
      {children}
    </ListGroup.Item>
  );
}
