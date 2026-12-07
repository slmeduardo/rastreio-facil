import { clearLocalUserData, LOCAL_DATA_CLEANERS, type LocalDataCleaner } from "./local-data";

jest.mock("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

function recorder() {
  const order: string[] = [];
  const cleaner = (
    name: string,
    scope: LocalDataCleaner["scope"],
    options: { stop?: boolean; fail?: boolean } = {},
  ): LocalDataCleaner => ({
    name,
    scope,
    ...(options.stop
      ? {
          stop: async () => {
            order.push(`stop ${name}`);
          },
        }
      : {}),
    clear: async () => {
      order.push(`clear ${name}`);
      if (options.fail) {
        throw new Error(`/private/path/${name} secret-value`);
      }
    },
  });
  return { order, cleaner };
}

describe("clearLocalUserData", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it("credential scope runs only the credential cleaners", async () => {
    const { order, cleaner } = recorder();
    const result = await clearLocalUserData({
      scope: "credential",
      cleaners: [cleaner("session", "credential"), cleaner("queue", "account", { stop: true })],
    });
    expect(order).toEqual(["clear session"]);
    expect(result).toEqual({ failed: [] });
  });

  it("account scope runs every cleaner, all stops before any clear", async () => {
    const { order, cleaner } = recorder();
    await clearLocalUserData({
      scope: "account",
      cleaners: [
        cleaner("session", "credential"),
        cleaner("queue", "account", { stop: true }),
        cleaner("photos", "account", { stop: true }),
      ],
    });
    expect(order).toEqual([
      "stop queue",
      "stop photos",
      "clear session",
      "clear queue",
      "clear photos",
    ]);
  });

  it("a failing cleaner does not stop the others and is reported by name only", async () => {
    const { order, cleaner } = recorder();
    const syncThrow: LocalDataCleaner = {
      name: "sync",
      scope: "account",
      clear: () => {
        throw new Error("sync secret");
      },
    };
    const result = await clearLocalUserData({
      scope: "account",
      cleaners: [
        cleaner("session", "credential", { fail: true }),
        syncThrow,
        cleaner("queue", "account"),
      ],
    });
    expect(order).toEqual(["clear session", "clear queue"]);
    expect(result).toEqual({ failed: ["session", "sync"] });
    expect(warn.mock.calls).toEqual([
      ["local data cleanup failed: session"],
      ["local data cleanup failed: sync"],
    ]);
  });

  it("has the session, the account owner and the tracking cleaners", () => {
    expect(LOCAL_DATA_CLEANERS.map(({ name, scope }) => [name, scope])).toEqual([
      ["session", "credential"],
      ["account-owner", "account"],
      ["tracking-task", "credential"],
      ["tracking-queue", "account"],
    ]);
  });
});
