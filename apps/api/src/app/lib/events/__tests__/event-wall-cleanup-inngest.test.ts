import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanEventWallMedia } from "../event-wall-cleanup-inngest";

const { cleanExpired, storageConfigured } = vi.hoisted(() => ({
  cleanExpired: vi.fn(),
  storageConfigured: vi.fn(),
}));

vi.mock("../event-reminder-inngest", () => ({
  inngest: {
    createFunction: (config: unknown, handler: unknown) => ({ config, handler }),
  },
}));
vi.mock("../event-wall-cleanup", () => ({ cleanExpiredEventWallPhotos: cleanExpired }));
vi.mock("../event-wall-storage", () => ({
  eventWallStorageConfigured: storageConfigured,
}));

type Step = { run: (id: string, callback: () => Promise<unknown>) => Promise<unknown> };
const scheduled = cleanEventWallMedia as unknown as {
  config: { id: string; triggers: { cron: string }[] };
  handler: ({ step }: { step: Step }) => Promise<unknown>;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("scheduled event wall photo cleanup", () => {
  it.each([
    { signingKey: "", databaseName: "event-wall", configured: true },
    { signingKey: "signing-key", databaseName: "", configured: true },
    { signingKey: "signing-key", databaseName: "event-wall", configured: false },
  ])("stays disabled without working runtime configuration", async (env) => {
    vi.stubEnv("INNGEST_SIGNING_KEY", env.signingKey);
    vi.stubEnv("MONGODB_DB_NAME", env.databaseName);
    storageConfigured.mockReturnValue(env.configured);
    const step = { run: vi.fn() };

    await expect(scheduled.handler({ step })).resolves.toEqual({ disabled: true });
    expect(step.run).not.toHaveBeenCalled();
    expect(cleanExpired).not.toHaveBeenCalled();
  });

  it("runs a checkpointed maintenance scan every six hours", async () => {
    vi.stubEnv("INNGEST_SIGNING_KEY", "signing-key");
    vi.stubEnv("MONGODB_DB_NAME", "event-wall");
    storageConfigured.mockReturnValue(true);
    cleanExpired.mockResolvedValue({ checked: 5, removed: 3 });
    const step = { run: vi.fn((_id: string, callback: () => Promise<unknown>) => callback()) };

    expect(scheduled.config.triggers).toEqual([{ cron: "0 */6 * * *" }]);
    await expect(scheduled.handler({ step })).resolves.toEqual({ checked: 5, removed: 3 });
    expect(step.run).toHaveBeenCalledWith("delete-expired-wall-photos", expect.any(Function));
    expect(cleanExpired).toHaveBeenCalledWith();
  });
});
