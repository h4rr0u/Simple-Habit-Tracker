import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { parseEnv } from "node:util";

/**
 * Server-side access to the desktop shell's `config.json`.
 *
 * Only active inside the packaged app: `HABIT_DESKTOP === "1"` and an absolute
 * `HABIT_DATA_DIR` (set by the Node supervisor). In a plain browser deployment
 * every read falls back to defaults and every write is a no-op.
 *
 * The file also holds `telegramBotToken`. It is never returned by a
 * client-facing helper and never logged here.
 */

/** First-run values. `autostart` is a legacy serialized default only. */
export const DESKTOP_CONFIG_DEFAULTS = Object.freeze({
  telegramBot: false,
  autostart: true,
});

/** Settings the UI is allowed to toggle. */
export interface DesktopConfigPatch {
  telegramBot?: boolean;
  autostart?: boolean;
}

/** Parsed config; unknown keys (including the token) are preserved verbatim. */
export interface DesktopConfig {
  telegramBot: boolean;
  autostart: boolean;
  telegramBotToken?: string;
  [key: string]: unknown;
}

const ENV_FILE = ".env";

/** Absolute data root, or null when this process is not desktop-managed. */
function dataRoot(): string | null {
  const dir = process.env.HABIT_DATA_DIR;
  if (process.env.HABIT_DESKTOP !== "1") return null;
  if (!dir || !isAbsolute(dir)) return null;
  return dir;
}

/** True when the app runs inside the packaged desktop shell. */
export function isDesktopManaged(): boolean {
  return dataRoot() !== null;
}

/** Absolute path of `config.json`, or null outside the desktop shell. */
export function desktopConfigFile(): string | null {
  const dir = dataRoot();
  return dir ? join(dir, "config.json") : null;
}

/** Defaults merged with an optional parsed file; never throws. */
export function readDesktopConfig(): DesktopConfig {
  const defaults: DesktopConfig = { ...DESKTOP_CONFIG_DEFAULTS };
  const file = desktopConfigFile();
  if (!file) return defaults;

  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return defaults;
    }
    const record = parsed as Record<string, unknown>;
    return {
      ...record,
      telegramBot: record.telegramBot === true,
      // Legacy files serialize autostart; only an explicit false disables it.
      autostart: record.autostart !== false,
    };
  } catch {
    return defaults;
  }
}

/** Writes JSON through a sibling temp file so a crash cannot truncate it. */
function writeAtomically(file: string, value: DesktopConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/**
 * Applies a patch, preserving every other key (token included).
 * Returns the merged config; outside desktop nothing is written.
 */
export function updateDesktopConfig(patch: DesktopConfigPatch): DesktopConfig {
  const next: DesktopConfig = readDesktopConfig();
  if (patch.telegramBot !== undefined) next.telegramBot = patch.telegramBot;
  if (patch.autostart !== undefined) next.autostart = patch.autostart;

  const file = desktopConfigFile();
  if (file) writeAtomically(file, next);
  return next;
}

/** Non-secret settings the settings page may render. */
export function readDesktopPublicSettings(): {
  telegramBot: boolean;
  autostart: boolean;
} | null {
  if (!isDesktopManaged()) return null;
  const config = readDesktopConfig();
  return { telegramBot: config.telegramBot === true, autostart: config.autostart };
}

/**
 * Reads the bot token from `config.json`, then from `<dataDir>/.env`.
 * Only the server-side caller ever sees this value.
 */
export function readDesktopTelegramToken(): string | null {
  if (!isDesktopManaged()) return null;

  const config = readDesktopConfig();
  if (typeof config.telegramBotToken === "string") {
    const fromConfig = config.telegramBotToken.trim();
    if (fromConfig !== "") return fromConfig;
  }

  const dir = dataRoot();
  if (!dir) return null;
  try {
    const env = parseEnv(readFileSync(join(dir, ENV_FILE), "utf8"));
    const fromEnv = env.TELEGRAM_BOT_TOKEN;
    return typeof fromEnv === "string" && fromEnv.trim() !== ""
      ? fromEnv.trim()
      : null;
  } catch {
    return null;
  }
}

/** Token for the settings actions: config/.env on desktop, env elsewhere. */
export function resolveTelegramBotToken(): string | null {
  if (isDesktopManaged()) return readDesktopTelegramToken();
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}