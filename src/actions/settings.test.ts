import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/db/queries", () => ({
  createReminder: vi.fn(),
  deleteReminder: vi.fn(),
  getBotLanguage: vi.fn(),
  getHabitById: vi.fn(),
  setTelegramChatId: vi.fn(),
  updateReminderEnabled: vi.fn(),
}));

import { setDesktopAutostartAction, setTelegramBotAction } from "./settings";

/**
 * Desktop-only settings actions: a plain browser deployment is rejected, and
 * every config write merges with the file instead of replacing it (the bot
 * token must survive).
 */

const saved = {
  desktop: process.env.HABIT_DESKTOP,
  dataDir: process.env.HABIT_DATA_DIR,
};

let dir: string;
let configFile: string;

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

beforeEach(() => {
  dir = join(
    tmpdir(),
    `habit-settings-action-${process.pid}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
  configFile = join(dir, "config.json");
  delete process.env.HABIT_DESKTOP;
  delete process.env.HABIT_DATA_DIR;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of [
    ["HABIT_DESKTOP", saved.desktop],
    ["HABIT_DATA_DIR", saved.dataDir],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("desktop-only gating", () => {
  it("rejects the bot toggle outside the desktop app", async () => {
    const result = await setTelegramBotAction({ enabled: true });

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
});

describe("desktop config writes", () => {
  it("merges the bot patch with the existing config", async () => {
    enterDesktop();
    writeFileSync(configFile, JSON.stringify({ autostart: false }));

    const result = await setTelegramBotAction({ enabled: true });

    expect(result).toEqual({ ok: true, data: { telegramBot: true } });
    expect(readConfig()).toEqual({ autostart: false, telegramBot: true });
  });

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

  it("keeps a replaced token untouched by later non-token writes", async () => {
    enterDesktop();
    writeFileSync(
      configFile,
      JSON.stringify({ telegramBot: false, telegramBotToken: "old" })
    );
    // Only the token changes; the actions below must not resurrect the old one.
    const edited = { ...readConfig(), telegramBotToken: "new" };
    writeFileSync(configFile, JSON.stringify(edited));

    await setTelegramBotAction({ enabled: true });
    await setDesktopAutostartAction({ enabled: false });

    expect(readConfig()).toEqual({
      telegramBot: true,
      autostart: false,
      telegramBotToken: "new",
    });
  });
});