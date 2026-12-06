import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DESKTOP_CONFIG_DEFAULTS,
  desktopConfigFile,
  isDesktopManaged,
  readDesktopConfig,
  readDesktopPublicSettings,
  readDesktopTelegramToken,
  resolveTelegramBotToken,
  updateDesktopConfig,
} from "./desktop-config";

/**
 * Desktop config contract: a missing file defaults to bot off / autostart on,
 * writes preserve every other key (token included), and a plain browser
 * deployment never reads or writes the desktop data root.
 */

const saved = {
  desktop: process.env.HABIT_DESKTOP,
  dataDir: process.env.HABIT_DATA_DIR,
  token: process.env.TELEGRAM_BOT_TOKEN,
};

let dir: string;

function enterDesktop(): void {
  process.env.HABIT_DESKTOP = "1";
  process.env.HABIT_DATA_DIR = dir;
}

beforeEach(() => {
  dir = join(tmpdir(), `habit-desktop-config-${process.pid}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  delete process.env.HABIT_DESKTOP;
  delete process.env.HABIT_DATA_DIR;
  delete process.env.TELEGRAM_BOT_TOKEN;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of [
    ["HABIT_DESKTOP", saved.desktop],
    ["HABIT_DATA_DIR", saved.dataDir],
    ["TELEGRAM_BOT_TOKEN", saved.token],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("browser fallback", () => {
  it("is inert without HABIT_DESKTOP", () => {
    process.env.HABIT_DATA_DIR = dir;
    expect(isDesktopManaged()).toBe(false);
    expect(desktopConfigFile()).toBeNull();
    expect(readDesktopConfig()).toMatchObject(DESKTOP_CONFIG_DEFAULTS);
    expect(readDesktopPublicSettings()).toBeNull();
    expect(readDesktopTelegramToken()).toBeNull();
  });

  it("ignores a relative HABIT_DATA_DIR", () => {
    process.env.HABIT_DESKTOP = "1";
    process.env.HABIT_DATA_DIR = "relative/data";
    expect(isDesktopManaged()).toBe(false);
  });

  it("does not write a config when not desktop-managed", () => {
    const next = updateDesktopConfig({ telegramBot: true });
    expect(next.telegramBot).toBe(true);
    expect(desktopConfigFile()).toBeNull();
  });
});

describe("desktop config", () => {
  it("defaults to bot off and the legacy autostart default", () => {
    enterDesktop();
    expect(readDesktopConfig()).toEqual({ ...DESKTOP_CONFIG_DEFAULTS });
    expect(existsSync(desktopConfigFile()!)).toBe(false);
  });

  it("toggles telegramBot and autostart while preserving the token and other keys", () => {
    enterDesktop();
    const file = join(dir, "config.json");
    writeFileSync(
      file,
      JSON.stringify({
        telegramBot: false,
        autostart: true,
        telegramBotToken: "123456:secret-token",
        custom: { keep: true },
      }),
    );

    updateDesktopConfig({ telegramBot: true });
    updateDesktopConfig({ autostart: false });

    const onDisk = JSON.parse(readFileSync(file, "utf8"));
    expect(onDisk).toEqual({
      telegramBot: true,
      autostart: false,
      telegramBotToken: "123456:secret-token",
      custom: { keep: true },
    });
    // The public projection never exposes the token.
    expect(readDesktopPublicSettings()).toEqual({
      telegramBot: true,
      autostart: false,
    });
    expect(readDesktopConfig().telegramBotToken).toBe("123456:secret-token");
  });

  it("keeps autostart enabled unless explicitly disabled", () => {
    enterDesktop();
    expect(readDesktopConfig().autostart).toBe(true);
    writeFileSync(join(dir, "config.json"), JSON.stringify({ autostart: false }));
    expect(readDesktopConfig().autostart).toBe(false);
  });

  it("reads the token from config.json, then from the data-root .env", () => {
    enterDesktop();
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ telegramBotToken: " 111:config-token " }),
    );
    expect(readDesktopTelegramToken()).toBe("111:config-token");
    expect(resolveTelegramBotToken()).toBe("111:config-token");

    writeFileSync(join(dir, "config.json"), JSON.stringify({}));
    writeFileSync(join(dir, ".env"), "TELEGRAM_BOT_TOKEN=222:env-token\n");
    expect(readDesktopTelegramToken()).toBe("222:env-token");
  });

  it("treats a corrupt config file as defaults", () => {
    enterDesktop();
    writeFileSync(join(dir, "config.json"), "{ not json");
    expect(readDesktopConfig()).toMatchObject(DESKTOP_CONFIG_DEFAULTS);
  });
});