import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { hashTelegramToken } from "./desktop-config";
import { readTelegramConnectionStatus } from "./telegram-connection";

/**
 * Connection state derivation: maps saved desktop config and the startup
 * snapshot to the state the settings card renders.
 */

const saved = {
  desktop: process.env.HABIT_DESKTOP,
  dataDir: process.env.HABIT_DATA_DIR,
  startup: process.env.HABIT_DESKTOP_STARTUP_TELEGRAM,
};

let dir: string;

function enterDesktop(): void {
  process.env.HABIT_DESKTOP = "1";
  process.env.HABIT_DATA_DIR = dir;
}

beforeEach(() => {
  dir = join(
    tmpdir(),
    `habit-telegram-connection-${process.pid}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
  delete process.env.HABIT_DESKTOP;
  delete process.env.HABIT_DATA_DIR;
  delete process.env.HABIT_DESKTOP_STARTUP_TELEGRAM;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of [
    ["HABIT_DESKTOP", saved.desktop],
    ["HABIT_DATA_DIR", saved.dataDir],
    ["HABIT_DESKTOP_STARTUP_TELEGRAM", saved.startup],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("telegram connection state", () => {
  it("is inert outside the desktop app", () => {
    expect(readTelegramConnectionStatus(null)).toBeNull();
  });

  it("reports noToken when neither config nor env has a token", () => {
    enterDesktop();
    expect(readTelegramConnectionStatus(null)).toEqual({
      state: "noToken",
      botUsername: null,
      botId: null,
      chatId: null,
    });
  });

  it("reports pendingRestart when a running bot connection was deleted", () => {
    enterDesktop();
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken("old-token"),
    });
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ telegramBot: false }),
    );

    expect(readTelegramConnectionStatus(null)).toEqual({
      state: "pendingRestart",
      botUsername: null,
      botId: null,
      chatId: null,
    });
  });

  it("reports savedTokenDisabled for a disabled legacy env token", () => {
    enterDesktop();
    writeFileSync(join(dir, "config.json"), JSON.stringify({ telegramBot: false }));
    writeFileSync(join(dir, ".env"), "TELEGRAM_BOT_TOKEN=111:env-token\n");

    expect(readTelegramConnectionStatus(null)?.state).toBe("savedTokenDisabled");
  });

  it("reports savedTokenDisabled with the stored bot identity from config", () => {
    enterDesktop();
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: false,
        telegramBotToken: "222:config-token",
        telegramBotUsername: "my_bot",
        telegramBotId: 222,
      })
    );
    expect(readTelegramConnectionStatus(null)).toEqual({
      state: "savedTokenDisabled",
      botUsername: "my_bot",
      botId: 222,
      chatId: null,
    });
  });

  it("keeps pendingRestart across repeated reads until the app restarts", () => {
    enterDesktop();
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: "new-token",
        telegramBotUsername: "my_bot",
        telegramBotId: 7,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: false,
      tokenHash: hashTelegramToken(null),
    });
    expect(readTelegramConnectionStatus(null)?.state).toBe("pendingRestart");
    // Reloading the page asks the server again; still pending.
    expect(readTelegramConnectionStatus(null)?.state).toBe("pendingRestart");
  });

  it("derives awaitingBinding and connected once the saved config matches startup", () => {
    enterDesktop();
    const token = "333:running-token";
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "running_bot",
        telegramBotId: 333,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    expect(readTelegramConnectionStatus(null)?.state).toBe("awaitingBinding");
    expect(readTelegramConnectionStatus(555)).toEqual({
      state: "connected",
      botUsername: "running_bot",
      botId: 333,
      chatId: 555,
    });
  });

  it("reports failedToStart with the auth cause from the runtime status", () => {
    enterDesktop();
    const token = "444:rejected-token";
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "failed_bot",
        telegramBotId: 444,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    writeFileSync(
      join(dir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "auth" })
    );

    const status = readTelegramConnectionStatus(555);
    expect(status).toEqual({
      state: "failedToStart",
      failureKind: "auth",
      botUsername: "failed_bot",
      botId: 444,
      chatId: 555,
    });
    expect(JSON.stringify(status)).not.toContain(token);
  });

  it("reports failedToStart with the non-auth cause from the runtime status", () => {
    enterDesktop();
    const token = "445:crashed-token";
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "crashed_bot",
        telegramBotId: 445,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    writeFileSync(
      join(dir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "other" })
    );

    expect(readTelegramConnectionStatus(null)).toEqual({
      state: "failedToStart",
      failureKind: "other",
      botUsername: "crashed_bot",
      botId: 445,
      chatId: null,
    });
  });

  it("keeps pendingRestart ahead of a stale runtime failure", () => {
    enterDesktop();
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: "new-token",
        telegramBotUsername: "my_bot",
        telegramBotId: 7,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: false,
      tokenHash: hashTelegramToken(null),
    });
    writeFileSync(
      join(dir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "auth" })
    );

    expect(readTelegramConnectionStatus(null)?.state).toBe("pendingRestart");
  });

  it("ignores malformed runtime status data", () => {
    enterDesktop();
    const token = "446:running-token";
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "running_bot",
        telegramBotId: 446,
      })
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    writeFileSync(
      join(dir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "weird", token })
    );

    expect(readTelegramConnectionStatus(null)?.state).toBe("awaitingBinding");
  });
});
