import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bot } from "grammy";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lifecycle checks for `startBot`/`waitForBotStart`.
 *
 * The Telegram client is replaced at the grammy prototype level, so no request
 * ever leaves the machine and no real token is needed.
 */

const originalToken = process.env.TELEGRAM_BOT_TOKEN;
const originalDatabaseUrl = process.env.DATABASE_URL;
const dataDir = mkdtempSync(join(tmpdir(), "habit-bot-lifecycle-"));

let originalInit: typeof Bot.prototype.init;
let originalStart: typeof Bot.prototype.start;

beforeAll(() => {
  process.env.DATABASE_URL = join(dataDir, "test.db");
});

afterAll(() => {
  if (originalToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = originalToken;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // An open SQLite handle on Windows keeps the file; temp dir is disposable.
  }
});

/** Replaces `init` with a deferred promise and `start` with a no-op. */
function stubClient() {
  originalInit = Bot.prototype.init;
  originalStart = Bot.prototype.start;

  let settle: { resolve: () => void; reject: (error: Error) => void };
  const auth = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const init = vi.fn(() => auth);
  const start = vi.fn(() => Promise.resolve());
  Bot.prototype.init = init as unknown as typeof Bot.prototype.init;
  Bot.prototype.start = start as unknown as typeof Bot.prototype.start;

  return {
    init,
    start,
    auth,
    resolveAuth: () => settle.resolve(),
    rejectAuth: () => settle.reject(new Error("401: Unauthorized")),
    restore: () => {
      Bot.prototype.init = originalInit;
      Bot.prototype.start = originalStart;
    },
  };
}

describe("startBot", () => {
  it("starts initialization without awaiting it and resolves after authentication", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123456:TEST-synthetic-token";
    const stub = stubClient();
    vi.resetModules();

    try {
      const bot = await import("./index");

      expect(bot.startBot()).toBe(true);
      expect(bot.startBot()).toBe(true);
      expect(stub.init).toHaveBeenCalledTimes(1);

      let settled = false;
      const waiting = bot.waitForBotStart().then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      stub.resolveAuth();
      await waiting;
      expect(settled).toBe(true);
      expect(stub.start).toHaveBeenCalledTimes(1);
    } finally {
      stub.restore();
    }
  });

  it("propagates an authentication failure instead of polling with a dead token", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123456:TEST-synthetic-token";
    const stub = stubClient();
    vi.resetModules();

    try {
      const bot = await import("./index");
      expect(bot.startBot()).toBe(true);
      stub.rejectAuth();

      await expect(bot.waitForBotStart()).rejects.toThrow(/401/);
      expect(stub.start).not.toHaveBeenCalled();
    } finally {
      stub.restore();
    }
  });

  it("hands a long-polling failure to onFailure instead of exiting", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123456:TEST-synthetic-token";
    const stub = stubClient();
    stub.start.mockImplementation(() =>
      Promise.reject(new Error("Call to 'getUpdates' failed! (401: Unauthorized)"))
    );
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const onFailure = vi.fn();
    vi.resetModules();

    try {
      const bot = await import("./index");
      expect(bot.startBot({ onFailure })).toBe(true);
      stub.resolveAuth();
      await vi.waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1));
      expect(onFailure.mock.calls[0]?.[0]).toBeInstanceOf(Error);
      expect((onFailure.mock.calls[0]?.[0] as Error).message).toMatch(/401/);
      expect(exit).not.toHaveBeenCalled();
    } finally {
      exit.mockRestore();
      stub.restore();
    }
  });
});