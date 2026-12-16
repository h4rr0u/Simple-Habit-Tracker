/**
 * Layout, config and data-migration helpers for the Windows desktop supervisor.
 *
 * The packaged app is laid out as:
 *
 *   <resourceDir>/
 *     server.mjs            <- this supervisor (spawned by the Tauri shell)
 *     app/server.js         <- Next.js standalone server
 *     app/bot.mjs           <- optional Telegram bot bundle
 *     app/node_modules/     <- dependencies, including better-sqlite3
 *     drizzle/              <- runtime migrations
 *     data/habit-tracker.db <- optional first-run database copied from install
 *
 *   <dataDir>/              <- %APPDATA%/HabitTracker, overridable for tests
 *     config.json
 *     .env
 *     data/habit-tracker.db
 *     backups/
 *     logs/app.log
 *
 * No third-party dependencies: only node:* modules. better-sqlite3 is loaded
 * lazily from the packaged app so the online backup uses the shipped addon.
 */

import { createHash, randomUUID } from "node:crypto";
import {
  constants as fsConstants,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";

/** First-run configuration; the physical autostart plugin stays off by default. */
export const DEFAULT_CONFIG = Object.freeze({
  telegramBot: false,
  autostart: true,
});

const ENV_FILE = ".env";
const LEGACY_DB_NAME = "habit-tracker.db";

/**
 * Derives every path the supervisor needs.
 *
 * `resourceDir` defaults to the directory holding `server.mjs`, which is how
 * the Tauri shell spawns it (`node.exe <resourceDir>/server.mjs`).
 *
 * @param {{ scriptFile: string, env?: NodeJS.ProcessEnv }} options
 */
export function resolveLayout({ scriptFile, env = process.env }) {
  const resourceDir = env.HABIT_RESOURCE_DIR
    ? resolve(env.HABIT_RESOURCE_DIR)
    : dirname(resolve(scriptFile));
  const dataDir = env.HABIT_DATA_DIR
    ? resolve(env.HABIT_DATA_DIR)
    : join(env.APPDATA || homedir(), "HabitTracker");
  const logDir = env.HABIT_LOG_DIR ? resolve(env.HABIT_LOG_DIR) : join(dataDir, "logs");
  const port = Number.parseInt(env.PORT ?? "3000", 10) || 3000;

  return {
    resourceDir,
    dataDir,
    legacyDataDir: env.HABIT_LEGACY_DATA_DIR ? resolve(env.HABIT_LEGACY_DATA_DIR) : null,
    port,
    hostname: "127.0.0.1",
    startupToken: (env.HABIT_DESKTOP_STARTUP_TOKEN ?? "").trim() || randomUUID(),
    dbPath: join(dataDir, "data", LEGACY_DB_NAME),
    migrationsDir: join(resourceDir, "drizzle"),
    appServer: join(resourceDir, "app", "server.js"),
    botBundle: join(resourceDir, "app", "bot.mjs"),
    configFile: join(dataDir, "config.json"),
    envFile: join(dataDir, ENV_FILE),
    logDir,
    logFile: join(logDir, "app.log"),
  };
}

/** Creates `<dataDir>/{data,backups,logs}` and the log directory. */
export function ensureLayout(layout) {
  const dirs = [
    layout.dataDir,
    join(layout.dataDir, "data"),
    join(layout.dataDir, "backups"),
    join(layout.dataDir, "logs"),
    layout.logDir,
  ];
  const created = [];
  for (const dir of new Set(dirs)) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
      created.push(dir);
    }
  }
  return created;
}

/** Reads config.json without letting a broken file abort startup. */
export function readConfig(layout) {
  try {
    const parsed = JSON.parse(readFileSync(layout.configFile, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Writes the first-run config only when it is missing; never overrides users. */
export function ensureDefaultConfig(layout) {
  try {
    writeFileSync(layout.configFile, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
    });
    return true;
  } catch (error) {
    if (error && error.code === "EEXIST") return false;
    throw error;
  }
}

/** Parses the data-root `.env` with Node's own parser; never logs its contents. */
export function readEnvFile(layout) {
  try {
    return parseEnv(readFileSync(layout.envFile, "utf8"));
  } catch {
    return {};
  }
}

/** Token from config.json when non-empty, otherwise from the data-root `.env`. */
function resolveSavedTelegramToken(layout, config) {
  const configToken =
    typeof config.telegramBotToken === "string" ? config.telegramBotToken.trim() : "";
  if (configToken !== "") return configToken;
  return String(readEnvFile(layout).TELEGRAM_BOT_TOKEN ?? "").trim();
}

/**
 * Resolves Telegram activation.
 *
 * Enabled only when `telegramBot === true` in config.json and a non-empty token
 * is available from `telegramBotToken` or the data-root `.env`. Parent-process
 * tokens are ignored on purpose.
 */
export function readTelegramSettings(layout) {
  const config = readConfig(layout);
  const token = resolveSavedTelegramToken(layout, config);
  return {
    enabled: config.telegramBot === true && token !== "",
    token: config.telegramBot === true ? token : "",
  };
}

/**
 * Non-secret snapshot of the saved Telegram config taken at app startup. The
 * web child compares it with the current config to detect pending restarts;
 * only a one-way hash of the token leaves the supervisor.
 */
export function readTelegramSnapshot(layout) {
  const config = readConfig(layout);
  const token = resolveSavedTelegramToken(layout, config);
  return {
    telegramBot: config.telegramBot === true,
    tokenHash: token ? createHash("sha256").update(token).digest("hex") : "",
  };
}

/**
 * Builds the child environment. The inherited `TELEGRAM_BOT_TOKEN` is always
 * dropped so a legacy shell token cannot leak into the app or the bot.
 */
export function buildChildEnv(layout, { kind, telegram, baseEnv = process.env }) {
  const env = { ...baseEnv };
  delete env.TELEGRAM_BOT_TOKEN;
  delete env.HABIT_LEGACY_DATA_DIR;

  env.NODE_ENV = "production";
  env.HABIT_DESKTOP = "1";
  env.HABIT_DATA_DIR = layout.dataDir;
  env.DATABASE_URL = layout.dbPath;
  env.MIGRATIONS_DIR = layout.migrationsDir;
  // Next migrates on startup. The bot is forked only after the web server is
  // ready, so it shares an already-migrated database and must not migrate too.
  env.RUN_MIGRATIONS = kind === "bot" ? "0" : "1";
  env.PORT = String(layout.port);

  if (kind === "web") {
    env.HOSTNAME = layout.hostname;
    env.HABIT_DESKTOP_STARTUP_TOKEN = layout.startupToken;
    env.HABIT_DESKTOP_STARTUP_TELEGRAM = JSON.stringify(readTelegramSnapshot(layout));
    // The settings page still uses its existing chat-binding action, so the web
    // process only sees the token when the bot is actually enabled.
    if (telegram.enabled) env.TELEGRAM_BOT_TOKEN = telegram.token;
  } else if (kind === "bot") {
    if (telegram.enabled) env.TELEGRAM_BOT_TOKEN = telegram.token;
  }

  return env;
}

/** Loads better-sqlite3 through the packaged app so the addon matches Node. */
export function loadBundledDatabase(layout) {
  const requireFromApp = createRequire(layout.appServer);
  return requireFromApp("better-sqlite3");
}

/** Publishes a staged file without ever replacing an existing destination. */
function publishStaged(stage, destination) {
  try {
    linkSync(stage, destination);
    return;
  } catch (error) {
    if (error && error.code === "EEXIST") return;
    // Filesystems without hard links fall back to an exclusive copy.
    try {
      copyFileSync(stage, destination, fsConstants.COPYFILE_EXCL);
    } catch (copyError) {
      if (!copyError || copyError.code !== "EEXIST") throw copyError;
    }
  } finally {
    rmSync(stage, { force: true });
  }
}

/** Copies a committed database snapshot through SQLite's online backup API. */
async function backupDatabase(sourcePath, destination, Database) {
  const source = new Database(sourcePath, { fileMustExist: true });
  try {
    await source.backup(destination);
  } finally {
    source.close();
  }
}

function firstLegacySource(layout) {
  const candidates = [
    layout.legacyDataDir ? join(layout.legacyDataDir, LEGACY_DB_NAME) : "",
    join(layout.resourceDir, "data", LEGACY_DB_NAME),
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

/**
 * Copies the first legacy database into the data root, only when it is missing.
 *
 * The source is never modified. The online backup includes rows that are still
 * in the WAL, and the copy is staged next to the destination so a crash cannot
 * leave a half-written database in place.
 *
 * @param {{
 *   layout: ReturnType<typeof resolveLayout>,
 *   loadDatabase?: (layout: ReturnType<typeof resolveLayout>) => unknown,
 *   logger?: (message: string) => void,
 * }} options
 */
export async function copyLegacyDatabase({
  layout,
  loadDatabase = loadBundledDatabase,
  logger = () => {},
}) {
  if (existsSync(layout.dbPath)) return { copied: false, source: null };

  const source = firstLegacySource(layout);
  if (!source) return { copied: false, source: null };

  mkdirSync(dirname(layout.dbPath), { recursive: true });
  const stage = join(
    dirname(layout.dbPath),
    `${LEGACY_DB_NAME}.import-${process.pid}-${randomUUID()}.tmp`,
  );

  try {
    const Database = loadDatabase(layout);
    await backupDatabase(source, stage, Database);
    if (!existsSync(stage) || statSync(stage).size === 0) {
      throw new Error("empty backup");
    }
  } catch {
    // No usable addon: fall back to a plain copy (committed WAL rows may be
    // missing) rather than losing the database.
    rmSync(stage, { force: true });
    copyFileSync(source, stage, fsConstants.COPYFILE_EXCL);
  }

  publishStaged(stage, layout.dbPath);
  logger("[supervisor] first-run legacy database copied");
  return { copied: true, source };
}

/** Full first-run preparation: directories, default config, legacy database. */
export async function prepareDataDir({
  layout,
  loadDatabase,
  logger = () => {},
}) {
  ensureLayout(layout);
  const configCreated = ensureDefaultConfig(layout);
  const legacy = await copyLegacyDatabase({ layout, loadDatabase, logger });
  return { configCreated, legacy };
}

/**
 * Streaming redactor for a secret that may arrive split across chunks.
 * Complete occurrences are replaced; a tail of `maxSecretLength - 1` bytes is
 * held back until more input or `flush()`.
 *
 * @param {Array<string | undefined | null>} secrets
 */
export function createRedactor(secrets) {
  const list = [...new Set(secrets.filter((value) => typeof value === "string" && value !== ""))].sort(
    (a, b) => b.length - a.length,
  );
  const maxLength = list.length > 0 ? list[0].length : 0;
  let pending = "";

  const replaceAll = (text) => {
    let result = text;
    for (const secret of list) result = result.split(secret).join("[redacted]");
    return result;
  };

  return {
    feed(chunk) {
      if (list.length === 0) return chunk;
      pending += chunk;
      let output = "";
      for (;;) {
        let index = -1;
        let length = 0;
        for (const secret of list) {
          const found = pending.indexOf(secret);
          if (found !== -1 && (index === -1 || found < index)) {
            index = found;
            length = secret.length;
          }
        }
        if (index !== -1) {
          output += `${pending.slice(0, index)}[redacted]`;
          pending = pending.slice(index + length);
          continue;
        }
        const keep = Math.max(0, maxLength - 1);
        if (pending.length > keep) {
          const cut = pending.length - keep;
          output += pending.slice(0, cut);
          pending = pending.slice(cut);
        }
        return output;
      }
    },
    flush() {
      const output = replaceAll(pending);
      pending = "";
      return output;
    },
  };
}
