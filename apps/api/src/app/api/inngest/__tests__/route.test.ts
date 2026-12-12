import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  client: { id: "events" },
  reminders: { id: "send-reminders" },
  cleanup: { id: "clean-photos" },
  handlers: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() },
  serve: vi.fn(),
}));

vi.mock("inngest/next", () => ({
  serve: mocks.serve.mockReturnValue(mocks.handlers),
}));
vi.mock("@/app/lib/events/event-reminder-inngest", () => ({ inngest: mocks.client }));
vi.mock("@/app/lib/events/event-reminders", () => ({ sendEventReminders: mocks.reminders }));
vi.mock("@/app/lib/events/event-wall-cleanup-inngest", () => ({
  cleanEventWallMedia: mocks.cleanup,
}));

import { GET, POST, PUT } from "../route";

it("registers both current workers behind the Inngest Next.js transport", () => {
  expect(mocks.serve).toHaveBeenCalledExactlyOnceWith({
    client: mocks.client,
    functions: [mocks.reminders, mocks.cleanup],
  });
  expect({ GET, POST, PUT }).toEqual(mocks.handlers);
});
