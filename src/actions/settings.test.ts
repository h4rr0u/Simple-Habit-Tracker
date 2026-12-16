import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/db/queries", () => ({
  clearTelegramChatId: vi.fn(),
  createReminder: vi.fn(),
  deleteReminder: vi.fn(),
  getBotLanguage: vi.fn(),
  getHabitById: vi.fn(),
  getTelegramChatId: vi.fn(),
  setTelegramChatId: vi.fn(),
  updateReminderEnabled: vi.fn(),
}));

import { readTelegramConnectionStatus } from "@/lib/telegram-connection";
import {
  deleteTelegramConnectionAction,
  enableTelegramBotAction,
  getTelegramConnectionStatusAction,
  replaceTelegramTokenAction,
  saveTelegramTokenAction,
  setDesktopAutostartAction,
} from "./settings";
import { hashTelegramToken } from "@/lib/desktop-config";

/**
 * Desktop-only settings actions: a plain browser deployment is rejected, token
 * validation happens before anything is saved, and every config write merges
 * with the file instead of replacing it.
 */

const saved = {
  desktop: process.env.HABIT_DESKTOP,
  dataDir: process.env.HABIT_DATA_DIR,
  startup: process.env.HABIT_DESKTOP_STARTUP_TELEGRAM,
};

let dir: string;
let configFile: string;
let envFile: string;
let fetchMock: ReturnType<typeof vi.fn>;

function enterDesktop(): void {
  process.env.HABIT_DESKTOP = "1";
  process.env.HABIT_DATA_DIR = dir;
}

/** Parses the on-disk config, or null when it was never written. */
function readConfig(): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(configFile, "utf8"));
  } catch {
    return null;
  }
}

function getMeResponse(username = "my_bot", id = 123): unknown {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      result: { id, is_bot: true, first_name: "Bot", username },
    }),
  };
}

function telegramRejectedResponse(): unknown {
  return {
    ok: false,
    status: 401,
    json: async () => ({
      ok: false,
      error_code: 401,
      description: "Unauthorized",
    }),
  };
}

beforeEach(() => {
  dir = join(
    tmpdir(),
    `habit-settings-action-${process.pid}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
  configFile = join(dir, "config.json");
  envFile = join(dir, ".env");
  delete process.env.HABIT_DESKTOP;
  delete process.env.HABIT_DATA_DIR;
  delete process.env.HABIT_DESKTOP_STARTUP_TELEGRAM;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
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

describe("desktop-only gating", () => {
  it("rejects saving a token outside the desktop app", async () => {
    const result = await saveTelegramTokenAction({ token: "123:secret" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readConfig()).toBeNull();
  });

  it("rejects enabling the bot outside the desktop app", async () => {
    const result = await enableTelegramBotAction({});

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readConfig()).toBeNull();
  });

  it("rejects replacing a token outside the desktop app", async () => {
    const result = await replaceTelegramTokenAction({ token: "123:secret" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readConfig()).toBeNull();
  });

  it("rejects deleting the connection outside the desktop app", async () => {
    const result = await deleteTelegramConnectionAction({});

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    expect(readConfig()).toBeNull();
  });

  it("rejects the autostart sync outside the desktop app", async () => {
    const result = await setDesktopAutostartAction({ enabled: true });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    expect(readConfig()).toBeNull();
  });

  it("rejects reading the connection status outside the desktop app", async () => {
    const result = await getTelegramConnectionStatusAction({});

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/desktop/i);
    const queries = await import("@/db/queries");
    expect(queries.getTelegramChatId).not.toHaveBeenCalled();
  });
});

describe("connection status read", () => {
  it("returns the derived state from saved config, startup snapshot and chat binding without the token", async () => {
    enterDesktop();
    const token = "777:running-secret";
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "my_bot",
        telegramBotId: 777,
      }),
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValueOnce(undefined);

    const awaiting = await getTelegramConnectionStatusAction({});

    expect(awaiting).toEqual({
      ok: true,
      data: {
        state: "awaitingBinding",
        botUsername: "my_bot",
        botId: 777,
        chatId: null,
      },
    });
    expect(JSON.stringify(awaiting)).not.toContain(token);

    vi.mocked(queries.getTelegramChatId).mockResolvedValueOnce(555);
    const connected = await getTelegramConnectionStatusAction({});

    expect(connected).toEqual({
      ok: true,
      data: {
        state: "connected",
        botUsername: "my_bot",
        botId: 777,
        chatId: 555,
      },
    });
    expect(JSON.stringify(connected)).not.toContain(token);
  });

  it("reports a running-bot failure noticed on a later status read", async () => {
    enterDesktop();
    const token = "778:crash-secret";
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: token,
        telegramBotUsername: "crash_bot",
        telegramBotId: 778,
      }),
    );
    process.env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify({
      telegramBot: true,
      tokenHash: hashTelegramToken(token),
    });
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(undefined);

    const before = await getTelegramConnectionStatusAction({});
    expect(before.ok && before.data.state).toBe("awaitingBinding");

    writeFileSync(
      join(dir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "auth" }),
    );
    const after = await getTelegramConnectionStatusAction({});

    expect(after).toEqual({
      ok: true,
      data: {
        state: "failedToStart",
        failureKind: "auth",
        botUsername: "crash_bot",
        botId: 778,
        chatId: null,
      },
    });
    expect(JSON.stringify(after)).not.toContain(token);
  });
});

describe("save token", () => {
  it("validates a trimmed token, saves it enabled, and returns only safe fields", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({ autostart: false, custom: { keep: true } }),
    );
    writeFileSync(
      envFile,
      "# keep\nOTHER=1\nTELEGRAM_BOT_TOKEN=old-token\nKEEP=2\n",
    );
    fetchMock.mockResolvedValueOnce(getMeResponse("my_bot", 777));

    const result = await saveTelegramTokenAction({
      token: "  777:VALID-secret  ",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "my_bot",
        botId: 777,
        chatId: null,
      },
    });
    expect(JSON.stringify(result)).not.toContain("VALID-secret");
    expect(readConfig()).toEqual({
      autostart: false,
      custom: { keep: true },
      telegramBot: true,
      telegramBotToken: "777:VALID-secret",
      telegramBotId: 777,
      telegramBotUsername: "my_bot",
    });
    expect(readFileSync(envFile, "utf8")).toBe("# keep\nOTHER=1\nKEEP=2\n");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.telegram.org/bot777:VALID-secret/getMe",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);

    // Reloading the settings page before restarting still sees pending restart.
    expect(readTelegramConnectionStatus(null)).toEqual({
      state: "pendingRestart",
      botUsername: "my_bot",
      botId: 777,
      chatId: null,
    });
    expect(readTelegramConnectionStatus(null)?.state).toBe("pendingRestart");
  });

  it("classifies a Telegram rejection and saves nothing", async () => {
    enterDesktop();
    fetchMock.mockResolvedValueOnce(telegramRejectedResponse());

    const result = await saveTelegramTokenAction({ token: "123:bad-token" });

    expect(result).toEqual({
      ok: false,
      error: "Telegram rejected the bot token",
    });
    expect(JSON.stringify(result)).not.toContain("bad-token");
    expect(readConfig()).toBeNull();
  });

  it("treats a non-Telegram proxy 404 as unreachable and saves nothing", async () => {
    enterDesktop();
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    });

    const result = await saveTelegramTokenAction({ token: "123:bad-token" });

    expect(result).toEqual({
      ok: false,
      error: "Could not reach Telegram to validate the bot token",
    });
    expect(readConfig()).toBeNull();
  });

  it("keeps an already bound chat when saving a token", async () => {
    enterDesktop();
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValueOnce(555);
    fetchMock.mockResolvedValueOnce(getMeResponse("my_bot", 777));

    const result = await saveTelegramTokenAction({ token: "777:VALID-secret" });

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "my_bot",
        botId: 777,
        chatId: 555,
      },
    });
  });

  it("classifies network failures separately and saves nothing", async () => {
    enterDesktop();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const result = await saveTelegramTokenAction({ token: "123:bad-token" });

    expect(result).toEqual({
      ok: false,
      error: "Could not reach Telegram to validate the bot token",
    });
    expect(readConfig()).toBeNull();
  });

  it("classifies timeouts as unreachable and keeps the rejected message distinct", async () => {
    enterDesktop();
    fetchMock.mockRejectedValueOnce(
      new DOMException("The operation was aborted due to timeout", "TimeoutError"),
    );

    const unreachable = await saveTelegramTokenAction({ token: "123:slow" });

    expect(unreachable.ok).toBe(false);
    if (!unreachable.ok) {
      expect(unreachable.error).toMatch(/reach telegram/i);
      expect(unreachable.error).not.toContain("rejected");
    }
    expect(readConfig()).toBeNull();
  });
});

describe("enable bot", () => {
  it("re-validates a disabled saved config token and enables the bot", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: false,
        telegramBotToken: "123:secret-token",
        autostart: false,
        custom: { keep: true },
      }),
    );
    fetchMock.mockResolvedValueOnce(getMeResponse("my_bot", 123));

    const result = await enableTelegramBotAction({});

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "my_bot",
        botId: 123,
        chatId: null,
      },
    });
    expect(JSON.stringify(result)).not.toContain("secret-token");
    expect(readConfig()).toEqual({
      telegramBot: true,
      telegramBotToken: "123:secret-token",
      telegramBotId: 123,
      telegramBotUsername: "my_bot",
      autostart: false,
      custom: { keep: true },
    });
  });

  it("removes a stale legacy env token line even when config already has a token", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: false,
        telegramBotToken: "123:config-token",
      }),
    );
    writeFileSync(
      envFile,
      "# keep\nOTHER=1\nTELEGRAM_BOT_TOKEN=123:stale\nKEEP=2\n",
    );
    fetchMock.mockResolvedValueOnce(getMeResponse("my_bot", 123));

    const result = await enableTelegramBotAction({});

    expect(result.ok).toBe(true);
    expect(readConfig()).toMatchObject({
      telegramBot: true,
      telegramBotToken: "123:config-token",
    });
    expect(readFileSync(envFile, "utf8")).toBe("# keep\nOTHER=1\nKEEP=2\n");
  });

  it("migrates a legacy .env token into config and removes only its line", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({ telegramBot: false, autostart: false }),
    );
    writeFileSync(
      envFile,
      "# comment\nOTHER=1\nTELEGRAM_BOT_TOKEN=123:legacy\nKEEP=2\n",
    );
    fetchMock.mockResolvedValueOnce(getMeResponse("legacy_bot", 555));

    const result = await enableTelegramBotAction({});

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "legacy_bot",
        botId: 555,
        chatId: null,
      },
    });
    expect(readConfig()).toEqual({
      telegramBot: true,
      telegramBotToken: "123:legacy",
      telegramBotId: 555,
      telegramBotUsername: "legacy_bot",
      autostart: false,
    });
    expect(readFileSync(envFile, "utf8")).toBe(
      "# comment\nOTHER=1\nKEEP=2\n",
    );
  });

  it("changes nothing when Telegram rejects the saved token", async () => {
    enterDesktop();
    const originalConfig = {
      telegramBot: false,
      telegramBotToken: "123:secret-token",
      autostart: false,
    };
    const originalEnv = "TELEGRAM_BOT_TOKEN=unused\nKEEP=1\n";
    writeFileSync(configFile, JSON.stringify(originalConfig));
    writeFileSync(envFile, originalEnv);
    fetchMock.mockResolvedValueOnce(telegramRejectedResponse());

    const result = await enableTelegramBotAction({});

    expect(result).toEqual({
      ok: false,
      error: "Telegram rejected the bot token",
    });
    expect(readConfig()).toEqual(originalConfig);
    expect(readFileSync(envFile, "utf8")).toBe(originalEnv);
  });

  it("changes nothing when Telegram is unreachable", async () => {
    enterDesktop();
    const originalConfig = {
      telegramBot: false,
      telegramBotToken: "123:secret-token",
      autostart: false,
    };
    writeFileSync(configFile, JSON.stringify(originalConfig));
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const result = await enableTelegramBotAction({});

    expect(result).toEqual({
      ok: false,
      error: "Could not reach Telegram to validate the bot token",
    });
    expect(readConfig()).toEqual(originalConfig);
  });
});

describe("replace token", () => {
  it("leaves the existing connection untouched when the new token is rejected", async () => {
    enterDesktop();
    const originalConfig = {
      telegramBot: true,
      telegramBotToken: "123:old-token",
      telegramBotId: 123,
      telegramBotUsername: "old_bot",
      autostart: false,
    };
    const originalEnv = "# keep\nOTHER=1\nTELEGRAM_BOT_TOKEN=123:legacy\n";
    writeFileSync(configFile, JSON.stringify(originalConfig));
    writeFileSync(envFile, originalEnv);
    fetchMock.mockResolvedValueOnce(telegramRejectedResponse());

    const result = await replaceTelegramTokenAction({ token: "999:new-token" });

    expect(result).toEqual({
      ok: false,
      error: "Telegram rejected the bot token",
    });
    expect(JSON.stringify(result)).not.toContain("new-token");
    expect(readConfig()).toEqual(originalConfig);
    expect(readFileSync(envFile, "utf8")).toBe(originalEnv);
    const queries = await import("@/db/queries");
    expect(queries.clearTelegramChatId).not.toHaveBeenCalled();
    expect(queries.setTelegramChatId).not.toHaveBeenCalled();
  });

  it("leaves the existing connection untouched when Telegram is unreachable", async () => {
    enterDesktop();
    const originalConfig = {
      telegramBot: true,
      telegramBotToken: "123:old-token",
      telegramBotId: 123,
      telegramBotUsername: "old_bot",
    };
    writeFileSync(configFile, JSON.stringify(originalConfig));
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const result = await replaceTelegramTokenAction({ token: "999:new-token" });

    expect(result).toEqual({
      ok: false,
      error: "Could not reach Telegram to validate the bot token",
    });
    expect(readConfig()).toEqual(originalConfig);
  });

  it("rejects a same-bot replacement when the old token is no longer valid", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: "123:old-token",
        telegramBotId: 123,
        telegramBotUsername: "my_bot",
      })
    );
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(555);
    fetchMock
      .mockResolvedValueOnce(getMeResponse("my_bot", 123))
      .mockResolvedValueOnce(telegramRejectedResponse());

    const result = await replaceTelegramTokenAction({ token: "123:new-token" });

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "my_bot",
        botId: 123,
        chatId: null,
      },
    });
    expect(queries.clearTelegramChatId).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("new-token");
    expect(readConfig()).toEqual({
      telegramBot: true,
      autostart: true,
      telegramBotToken: "123:new-token",
      telegramBotId: 123,
      telegramBotUsername: "my_bot",
    });
  });

  it("leaves the connection untouched when the old token cannot be reached", async () => {
    enterDesktop();
    const originalConfig = {
      telegramBot: true,
      telegramBotToken: "123:old-token",
      telegramBotId: 123,
      telegramBotUsername: "my_bot",
    };
    writeFileSync(configFile, JSON.stringify(originalConfig));
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(555);
    fetchMock
      .mockResolvedValueOnce(getMeResponse("my_bot", 123))
      .mockRejectedValueOnce(new TypeError("fetch failed"));

    const result = await replaceTelegramTokenAction({ token: "123:new-token" });

    expect(result).toEqual({
      ok: false,
      error: "Could not reach Telegram to validate the bot token",
    });
    expect(readConfig()).toEqual(originalConfig);
    expect(queries.clearTelegramChatId).not.toHaveBeenCalled();
  });

  it("keeps the bound chat when the replacement is for the same bot", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: "123:old-token",
        telegramBotId: 123,
        telegramBotUsername: "my_bot",
        custom: { keep: true },
      })
    );
    writeFileSync(
      envFile,
      "# keep\nOTHER=1\nTELEGRAM_BOT_TOKEN=123:legacy\nKEEP=2\n",
    );
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(555);
    fetchMock
      .mockResolvedValueOnce(getMeResponse("my_bot", 123))
      .mockResolvedValueOnce(getMeResponse("my_bot", 123));

    const result = await replaceTelegramTokenAction({
      token: "  123:new-token  ",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "my_bot",
        botId: 123,
        chatId: 555,
      },
    });
    expect(queries.clearTelegramChatId).not.toHaveBeenCalled();
    expect(readConfig()).toEqual({
      telegramBot: true,
      autostart: true,
      telegramBotToken: "123:new-token",
      telegramBotId: 123,
      telegramBotUsername: "my_bot",
      custom: { keep: true },
    });
    expect(readFileSync(envFile, "utf8")).toBe("# keep\nOTHER=1\nKEEP=2\n");
    expect(JSON.stringify(result)).not.toContain("new-token");
  });

  it("unbinds the chat when the replacement belongs to a different bot", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        telegramBotToken: "123:old-token",
        telegramBotId: 123,
        telegramBotUsername: "old_bot",
      })
    );
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(555);
    fetchMock
      .mockResolvedValueOnce(getMeResponse("new_bot", 999))
      .mockResolvedValueOnce(getMeResponse("old_bot", 123));

    const result = await replaceTelegramTokenAction({ token: "999:new-token" });

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: "new_bot",
        botId: 999,
        chatId: null,
      },
    });
    expect(queries.clearTelegramChatId).toHaveBeenCalledTimes(1);
    expect(readConfig()).toEqual({
      telegramBot: true,
      autostart: true,
      telegramBotToken: "999:new-token",
      telegramBotId: 999,
      telegramBotUsername: "new_bot",
    });
  });
});

describe("delete connection", () => {
  it("removes the token, disables the bot and unbinds the chat without touching habits or reminders", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({
        telegramBot: true,
        autostart: false,
        telegramBotToken: "123:old-token",
        telegramBotId: 123,
        telegramBotUsername: "my_bot",
        custom: { keep: true },
      })
    );
    writeFileSync(
      envFile,
      "# keep\nOTHER=1\nTELEGRAM_BOT_TOKEN=123:legacy\nKEEP=2\n",
    );
    const queries = await import("@/db/queries");
    vi.mocked(queries.getTelegramChatId).mockResolvedValue(555);

    const result = await deleteTelegramConnectionAction({});

    expect(result).toEqual({
      ok: true,
      data: {
        state: "pendingRestart",
        botUsername: null,
        botId: null,
        chatId: null,
      },
    });
    expect(JSON.stringify(result)).not.toContain("old-token");
    expect(readConfig()).toEqual({
      telegramBot: false,
      autostart: false,
      custom: { keep: true },
    });
    expect(readFileSync(envFile, "utf8")).toBe("# keep\nOTHER=1\nKEEP=2\n");
    expect(queries.clearTelegramChatId).toHaveBeenCalledTimes(1);
    expect(queries.deleteReminder).not.toHaveBeenCalled();
    expect(queries.updateReminderEnabled).not.toHaveBeenCalled();
  });
});

describe("desktop config writes", () => {
  it("keeps an existing token when only autostart changes", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({ telegramBot: true, telegramBotToken: "123456:secret" })
    );

    const result = await setDesktopAutostartAction({ enabled: false });

    expect(result).toEqual({ ok: true, data: { autostart: false } });
    expect(readConfig()).toEqual({
      telegramBot: true,
      autostart: false,
      telegramBotToken: "123456:secret",
    });
  });
});
