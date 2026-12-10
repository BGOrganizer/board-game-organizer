import { type EventProposalResponse, notificationItemId } from "@board-game-organizer/schemas";
import {
  emptyAttentionSummary,
  NotificationAttentionProvider,
  notificationAttentionQuery,
} from "@board-game-organizer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, userEvent } from "@testing-library/react-native";
import { Button } from "heroui-native/button";
import { Typography } from "heroui-native/text";
import { expect, it, vi } from "vitest";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import {
  optionId,
  plannedEvent,
  plannedTable,
} from "../../../../../web/src/test-fixtures/eventRecords";
import { EventProposalItem } from "../EventProposalItem";

vi.mock("expo-router", () => ({ useLocalSearchParams: () => ({}) }));

it("uses the saved game proposal label before catalog metadata arrives and retains its actual review action", async () => {
  const review = vi.fn();
  const proposal: EventProposalResponse = {
    id: optionId,
    eventId: plannedEvent.id,
    groupId: null,
    userId: "recommender",
    authorName: "Proposing Player",
    clientRequestId: optionId,
    label: "Saved title",
    payload: { kind: "game", gameId: 167791, tableId: plannedTable.id },
    status: "PENDING",
    version: 1,
    submittedEventVersion: 1,
    createdAt: plannedEvent.createdAt,
    updatedAt: plannedEvent.updatedAt,
  };
  const row = (value: EventProposalResponse) => (
    <NativeTestProviders>
      <EventProposalItem
        row={value}
        actions={
          <Button onPress={review}>
            <Button.Label>Review this proposal</Button.Label>
          </Button>
        }
      >
        <Typography>Proposed by @recommender</Typography>
      </EventProposalItem>
    </NativeTestProviders>
  );
  const view = await render(row(proposal));
  expect(screen.getByText("Saved title")).toBeVisible();
  expect(screen.getByText("Proposed by @recommender")).toBeVisible();
  await view.rerender(
    row({ ...proposal, game: { id: 167791, name: "Terraforming Mars", imageUrl: null } }),
  );
  expect(screen.getByText("Terraforming Mars")).toBeVisible();
  expect(screen.queryByText("Saved title")).toBeNull();
  await userEvent.setup().press(screen.getByRole("button", { name: "Review this proposal" }));
  expect(review).toHaveBeenCalledOnce();
});

it("renders the game proposal cover marker from the source and keeps it absent from decisions", async () => {
  const client = new QueryClient();
  const options = {
    apiUrl: "https://proposal.test",
    userId: "manager",
    getToken: async () => "fixture",
  };
  const itemId = notificationItemId(plannedTable.id, "proposal", 167791, "table");
  const target = { kind: "item" as const, id: itemId };
  const proposal: EventProposalResponse = {
    id: optionId,
    eventId: plannedEvent.id,
    groupId: null,
    userId: "player",
    authorName: "Player",
    clientRequestId: optionId,
    label: "Terraforming Mars",
    payload: { kind: "game", gameId: 167791, tableId: plannedTable.id },
    attentionItemId: itemId,
    status: "PENDING",
    version: 1,
    submittedEventVersion: 1,
    createdAt: plannedEvent.createdAt,
    updatedAt: plannedEvent.updatedAt,
  };
  client.setQueryData(notificationAttentionQuery(options, [target]).queryKey, {
    asOf: plannedEvent.updatedAt,
    unreadCount: 1,
    summary: emptyAttentionSummary(),
    targets: [
      {
        target,
        count: 1,
        direct: 0,
        events: 0,
        sections: { connections: 0, requests: 0, search: 0 },
      },
    ],
  });
  const tree = (row: EventProposalResponse) => (
    <NativeTestProviders>
      <QueryClientProvider client={client}>
        <NotificationAttentionProvider options={{ ...options, enabled: false }} targets={[target]}>
          <EventProposalItem row={row} />
        </NotificationAttentionProvider>
      </QueryClientProvider>
    </NativeTestProviders>
  );
  const view = await render(tree(proposal));
  expect(screen.getByRole("image", { name: "Unread updates" })).toBeVisible();
  await view.rerender(tree({ ...proposal, status: "REJECTED" }));
  expect(screen.queryByRole("image", { name: "Unread updates" })).toBeNull();
  await view.unmount();
  client.clear();
});
