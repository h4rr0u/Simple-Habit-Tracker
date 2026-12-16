import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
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

/** Settings the UI is allowed to toggle; null removes a stored key. */
export interface DesktopConfigPatch {
  telegramBot?: boolean;
  autostart?: boolean;
  telegramBotToken?: string | null;
  telegramBotId?: number | null;
  telegramBotUsername?: string | null;
}

/** Parsed config; unknown keys (including the token) are preserved verbatim. */
export interface DesktopConfig {
  telegramBot: boolean;
  autostart: boolean;
  telegramBotToken?: string;
  telegramBotId?: number;
  telegramBotUsername?: string;
  [key: string]: unknown;
}

/** Non-secret fingerprint of the bot configuration captured at app start. */
export interface DesktopTelegramSnapshot {
  telegramBot: boolean;
  tokenHash: string;
}

export type DesktopBotFailureKind = "auth" | "other";

/** Runtime status published by the bot child; never contains the token. */
export type DesktopBotRuntimeStatus =
  | { state: "running" }
  | { state: "failed"; failureKind: DesktopBotFailureKind };

const ENV_FILE = ".env";
const BOT_STATUS_FILE = "bot-status.json";
const STARTUP_SNAPSHOT_ENV = "HABIT_DESKTOP_STARTUP_TELEGRAM";

/** Stable one-way fingerprint used to compare tokens without storing them. */
export function hashTelegramToken(token: string | null): string {
  if (!token) return "";
  return createHash("sha256").update(token).digest("hex");
}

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
  if (patch.telegramBotToken !== undefined) {
    if (patch.telegramBotToken === null) delete next.telegramBotToken;
    else next.telegramBotToken = patch.telegramBotToken;
  }
  if (patch.telegramBotId !== undefined) {
    if (patch.telegramBotId === null) delete next.telegramBotId;
    else next.telegramBotId = patch.telegramBotId;
  }
  if (patch.telegramBotUsername !== undefined) {
    if (patch.telegramBotUsername === null) delete next.telegramBotUsername;
    else next.telegramBotUsername = patch.telegramBotUsername;
  }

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
 * Reads the bot token from `config.json`, then from `<dataDir>/.env`, and
 * tells which source supplied it. Only server-side callers ever see it.
 */
export function readDesktopTelegramTokenWithSource(): {
  token: string;
  source: "config" | "env";
} | null {
  if (!isDesktopManaged()) return null;

  const config = readDesktopConfig();
  if (typeof config.telegramBotToken === "string") {
    const fromConfig = config.telegramBotToken.trim();
    if (fromConfig !== "") return { token: fromConfig, source: "config" };
  }

  const dir = dataRoot();
  if (!dir) return null;
  try {
    const env = parseEnv(readFileSync(join(dir, ENV_FILE), "utf8"));
    const fromEnv = env.TELEGRAM_BOT_TOKEN;
    return typeof fromEnv === "string" && fromEnv.trim() !== ""
      ? { token: fromEnv.trim(), source: "env" }
      : null;
  } catch {
    return null;
  }
}

/** Reads the bot token from `config.json`, then from `<dataDir>/.env`. */
export function readDesktopTelegramToken(): string | null {
  return readDesktopTelegramTokenWithSource()?.token ?? null;
}

/**
 * Removes only the `TELEGRAM_BOT_TOKEN` line from `<dataDir>/.env`, keeping
 * every other line and key intact. No-op when the file or line is missing.
 */
export function removeLegacyTelegramToken(): void {
  const dir = dataRoot();
  if (!dir) return;
  const file = join(dir, ENV_FILE);
  let content: string;
  try {
    content = readFileSync(file, "utf8");
  } catch {
    return;
  }

  const parts = content.split(/(\r?\n)/);
  let changed = false;
  const kept: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const line = parts[index] ?? "";
    const separator = parts[index + 1] ?? "";
    if (/^\s*(?:export\s+)?TELEGRAM_BOT_TOKEN\s*=/.test(line)) {
      changed = true;
      continue;
    }
    kept.push(line, separator);
  }
  if (!changed) return;
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const mode = statSync(file).mode & 0o777;
    writeFileSync(temp, kept.join(""), { encoding: "utf8", mode });
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/** Snapshot cache for processes without a supervisor-provided snapshot. */
const snapshotStore = globalThis as {
  __habitStartupSnapshots?: Map<string, DesktopTelegramSnapshot>;
};
const fallbackSnapshots =
  snapshotStore.__habitStartupSnapshots ??
  (snapshotStore.__habitStartupSnapshots = new Map<
    string,
    DesktopTelegramSnapshot
  >());

/**
 * The bot configuration captured when the desktop process started. The
 * supervisor passes it (fingerprinted, no raw token) in the child env; when
 * absent, the first observation is kept for the lifetime of this process.
 */
export function readDesktopTelegramSnapshot(): DesktopTelegramSnapshot | null {
  if (!isDesktopManaged()) return null;

  const fromEnv = process.env[STARTUP_SNAPSHOT_ENV];
  if (fromEnv) {
    try {
      const parsed = JSON.parse(fromEnv) as Partial<DesktopTelegramSnapshot>;
      if (
        typeof parsed.telegramBot === "boolean" &&
        typeof parsed.tokenHash === "string"
      ) {
        return { telegramBot: parsed.telegramBot, tokenHash: parsed.tokenHash };
      }
    } catch {
      /* fall back to the in-process snapshot */
    }
  }

  const key = dataRoot();
  if (!key) return null;
  const existing = fallbackSnapshots.get(key);
  if (existing) return existing;

  const config = readDesktopConfig();
  const snapshot: DesktopTelegramSnapshot = {
    telegramBot: config.telegramBot === true,
    tokenHash: hashTelegramToken(readDesktopTelegramToken()),
  };
  fallbackSnapshots.set(key, snapshot);
  return snapshot;
}

/**
 * Bot child runtime status from `<dataDir>/bot-status.json`, or null when it
 * is missing, malformed, or not desktop-managed. Only fixed fields are read.
 */
export function readDesktopBotStatus(): DesktopBotRuntimeStatus | null {
  const dir = dataRoot();
  if (!dir) return null;
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(join(dir, BOT_STATUS_FILE), "utf8")
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.state === "running") return { state: "running" };
    if (
      record.state === "failed" &&
      (record.failureKind === "auth" || record.failureKind === "other")
    ) {
      return { state: "failed", failureKind: record.failureKind };
    }
    return null;
  } catch {
    return null;
  }
}

/** Token for the settings actions: config/.env on desktop, env elsewhere. */
export function resolveTelegramBotToken(): string | null {
  if (isDesktopManaged()) return readDesktopTelegramToken();
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}
