import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import {
  DEFAULT_CONFIG,
  buildChildEnv,
  copyLegacyDatabase,
  createRedactor,
  ensureDefaultConfig,
  prepareDataDir,
  readConfig,
  readTelegramSettings,
  resolveLayout,
} from "./config.mjs";

const SCRIPT = join("C:\\", "pkg", "resources", "server.mjs");
const TOKEN = "123456:TEST-super-secret-token";

/** Loads the project's better-sqlite3, or null when the ABI does not match. */
function loadSqlite() {
  try {
    return createRequire(import.meta.url)("better-sqlite3");
  } catch {
    return null;
  }
}

let workspace;
before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "habit-desktop-config-"));
});
after(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function layoutFor(env = {}) {
  return resolveLayout({
    scriptFile: SCRIPT,
    env: { APPDATA: join(workspace, "appdata"), ...env },
  });
}

describe("resolveLayout", () => {
  it("derives every path from the script location and the environment", () => {
    const layout = layoutFor({ PORT: "4517", HABIT_DESKTOP_STARTUP_TOKEN: "probe-1" });
    const dataDir = join(workspace, "appdata", "HabitTracker");

    assert.deepEqual(layout, {
      resourceDir: join("C:\\", "pkg", "resources"),
      dataDir,
      legacyDataDir: null,
      port: 4517,
      hostname: "127.0.0.1",
      startupToken: "probe-1",
      dbPath: join(dataDir, "data", "habit-tracker.db"),
      migrationsDir: join("C:\\", "pkg", "resources", "drizzle"),
      appServer: join("C:\\", "pkg", "resources", "app", "server.js"),
      botBundle: join("C:\\", "pkg", "resources", "app", "bot.mjs"),
      configFile: join(dataDir, "config.json"),
      envFile: join(dataDir, ".env"),
      logDir: join(dataDir, "logs"),
      logFile: join(dataDir, "logs", "app.log"),
    });
  });

  it("defaults the port and generates a probe token", () => {
    const layout = layoutFor();
    assert.equal(layout.port, 3000);
    assert.ok(layout.startupToken.length >= 8);
    assert.notEqual(layoutFor().startupToken, layout.startupToken);
  });

  it("honours an absolute legacy data directory", () => {
    const legacy = join(workspace, "legacy");
    assert.equal(layoutFor({ HABIT_LEGACY_DATA_DIR: legacy }).legacyDataDir, legacy);
  });
});

describe("prepareDataDir", () => {
  it("creates the layout and writes the default config once", async () => {
    const dataDir = join(workspace, "first-run");
    const layout = layoutFor({ HABIT_DATA_DIR: dataDir });

    const first = await prepareDataDir({ layout });
    assert.equal(first.configCreated, true);
    for (const dir of ["data", "backups", "logs"]) {
      assert.ok(existsSync(join(dataDir, dir)), `${dir} should exist`);
    }
    assert.deepEqual(JSON.parse(readFileSync(layout.configFile, "utf8")), DEFAULT_CONFIG);
    assert.equal(DEFAULT_CONFIG.telegramBot, false);
    assert.equal(DEFAULT_CONFIG.autostart, true);

    const edited = { telegramBot: true, autostart: false, telegramBotToken: TOKEN };
    writeFileSync(layout.configFile, JSON.stringify(edited));
    const second = await prepareDataDir({ layout });
    assert.equal(second.configCreated, false);
    assert.deepEqual(readConfig(layout), edited);
  });

  it("keeps a corrupt config file instead of replacing it", () => {
    const dataDir = join(workspace, "corrupt");
    const layout = layoutFor({ HABIT_DATA_DIR: dataDir });
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(layout.configFile, "{not json");
    assert.equal(ensureDefaultConfig(layout), false);
    assert.equal(readFileSync(layout.configFile, "utf8"), "{not json");
  });
});

describe("readTelegramSettings", () => {
  it("stays disabled by default even when a parent token exists", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "telegram-off") });
    mkdirSync(layout.dataDir, { recursive: true });
    writeFileSync(layout.configFile, JSON.stringify(DEFAULT_CONFIG));
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    try {
      assert.deepEqual(readTelegramSettings(layout), { enabled: false, token: "" });
    } finally {
      delete process.env.TELEGRAM_BOT_TOKEN;
    }
  });

  it("reads the token from config.json when enabled", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "telegram-config") });
    mkdirSync(layout.dataDir, { recursive: true });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: true, telegramBotToken: TOKEN }));
    assert.deepEqual(readTelegramSettings(layout), { enabled: true, token: TOKEN });
  });

  it("parses the data-root .env when enabled", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "telegram-env") });
    mkdirSync(layout.dataDir, { recursive: true });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: true }));
    writeFileSync(layout.envFile, `# comment\nTELEGRAM_BOT_TOKEN="${TOKEN}"\n`);
    assert.deepEqual(readTelegramSettings(layout), { enabled: true, token: TOKEN });
  });

  it("falls back to the data-root .env when the config token is blank", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "telegram-blank-config") });
    mkdirSync(layout.dataDir, { recursive: true });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: true, telegramBotToken: "  " }));
    writeFileSync(layout.envFile, `TELEGRAM_BOT_TOKEN=${TOKEN}\n`);
    assert.deepEqual(readTelegramSettings(layout), { enabled: true, token: TOKEN });

    const web = buildChildEnv(layout, {
      kind: "web",
      telegram: { enabled: false, token: "" },
      baseEnv: {},
    });
    assert.deepEqual(JSON.parse(web.HABIT_DESKTOP_STARTUP_TELEGRAM), {
      telegramBot: true,
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
    });
  });

  it("stays disabled without a token", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "telegram-notoken") });
    mkdirSync(layout.dataDir, { recursive: true });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: true, telegramBotToken: "  " }));
    assert.deepEqual(readTelegramSettings(layout), { enabled: false, token: "" });
  });
});

describe("buildChildEnv", () => {
  const baseEnv = {
    PATH: "C:\\Windows",
    PORT: "9999",
    TELEGRAM_BOT_TOKEN: "legacy-token",
    HABIT_LEGACY_DATA_DIR: "C:\\legacy",
  };

  it("prepares the shared desktop environment for Next", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "env-web"), PORT: "4517" });
    const env = buildChildEnv(layout, { kind: "web", telegram: { enabled: false, token: "" }, baseEnv });

    assert.equal(env.DATABASE_URL, layout.dbPath);
    assert.equal(env.MIGRATIONS_DIR, layout.migrationsDir);
    assert.equal(env.RUN_MIGRATIONS, "1");
    assert.equal(env.HABIT_DESKTOP, "1");
    assert.equal(env.HABIT_DATA_DIR, layout.dataDir);
    assert.equal(env.NODE_ENV, "production");
    assert.equal(env.PORT, "4517");
    assert.equal(env.HOSTNAME, "127.0.0.1");
    assert.equal(env.HABIT_DESKTOP_STARTUP_TOKEN, layout.startupToken);
    assert.equal("TELEGRAM_BOT_TOKEN" in env, false);
    assert.equal("HABIT_LEGACY_DATA_DIR" in env, false);
    assert.equal(env.PATH, baseEnv.PATH);
  });

  it("passes the configured token to both children when the bot is enabled", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "env-on") });
    const telegram = { enabled: true, token: TOKEN };
    assert.equal(buildChildEnv(layout, { kind: "web", telegram, baseEnv }).TELEGRAM_BOT_TOKEN, TOKEN);
    const bot = buildChildEnv(layout, { kind: "bot", telegram, baseEnv });
    assert.equal(bot.TELEGRAM_BOT_TOKEN, TOKEN);
    assert.equal(bot.HOSTNAME, undefined);
  });

  it("lets only Next run Drizzle migrations", () => {
    const layout = layoutFor({ HABIT_DATA_DIR: join(workspace, "env-migrate") });
    const telegram = { enabled: true, token: TOKEN };
    assert.equal(buildChildEnv(layout, { kind: "web", telegram, baseEnv }).RUN_MIGRATIONS, "1");
    assert.equal(buildChildEnv(layout, { kind: "bot", telegram, baseEnv }).RUN_MIGRATIONS, "0");
  });

  it("passes a hashed startup Telegram snapshot to the web child only", () => {
    const dataDir = join(workspace, "env-snapshot");
    mkdirSync(dataDir, { recursive: true });
    const layout = layoutFor({ HABIT_DATA_DIR: dataDir });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: false, telegramBotToken: TOKEN }));

    const web = buildChildEnv(layout, {
      kind: "web",
      telegram: { enabled: false, token: "" },
      baseEnv,
    });
    const snapshot = JSON.parse(web.HABIT_DESKTOP_STARTUP_TELEGRAM);
    assert.deepEqual(snapshot, {
      telegramBot: false,
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
    });
    assert.equal(web.HABIT_DESKTOP_STARTUP_TELEGRAM.includes(TOKEN), false);

    const bot = buildChildEnv(layout, {
      kind: "bot",
      telegram: { enabled: false, token: "" },
      baseEnv,
    });
    assert.equal(bot.HABIT_DESKTOP_STARTUP_TELEGRAM, undefined);
  });

  it("includes a legacy .env token in the startup snapshot hash", () => {
    const dataDir = join(workspace, "env-snapshot-legacy");
    mkdirSync(dataDir, { recursive: true });
    const layout = layoutFor({ HABIT_DATA_DIR: dataDir });
    writeFileSync(layout.configFile, JSON.stringify({ telegramBot: false }));
    writeFileSync(layout.envFile, `TELEGRAM_BOT_TOKEN=${TOKEN}\n`);

    const web = buildChildEnv(layout, {
      kind: "web",
      telegram: { enabled: false, token: "" },
      baseEnv,
    });
    assert.deepEqual(JSON.parse(web.HABIT_DESKTOP_STARTUP_TELEGRAM), {
      telegramBot: false,
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
    });
  });
});

describe("copyLegacyDatabase", () => {
  it("copies an installed database once and leaves the source intact", async () => {
    const resourceDir = join(workspace, "pkg-installed");
    const sourceDir = join(resourceDir, "data");
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(join(sourceDir, "habit-tracker.db"), "SQLite-ish bytes");

    const layout = layoutFor({
      HABIT_DATA_DIR: join(workspace, "install-target"),
      HABIT_RESOURCE_DIR: resourceDir,
    });
    const first = await copyLegacyDatabase({ layout });
    assert.equal(first.copied, true);
    assert.equal(readFileSync(layout.dbPath, "utf8"), "SQLite-ish bytes");
    assert.ok(existsSync(join(sourceDir, "habit-tracker.db")));

    writeFileSync(join(sourceDir, "habit-tracker.db"), "newer bytes");
    const second = await copyLegacyDatabase({ layout });
    assert.equal(second.copied, false);
    assert.equal(readFileSync(layout.dbPath, "utf8"), "SQLite-ish bytes");
  });

  it("prefers the explicit legacy directory over the installed data", async () => {
    const resourceDir = join(workspace, "pkg-priority");
    mkdirSync(join(resourceDir, "data"), { recursive: true });
    writeFileSync(join(resourceDir, "data", "habit-tracker.db"), "installed");
    const legacyDir = join(workspace, "legacy-priority");
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(join(legacyDir, "habit-tracker.db"), "legacy");

    const layout = layoutFor({
      HABIT_DATA_DIR: join(workspace, "priority-target"),
      HABIT_RESOURCE_DIR: resourceDir,
      HABIT_LEGACY_DATA_DIR: legacyDir,
    });
    await copyLegacyDatabase({ layout });
    assert.equal(readFileSync(layout.dbPath, "utf8"), "legacy");
  });

  it("does nothing when neither source exists", async () => {
    const layout = layoutFor({
      HABIT_DATA_DIR: join(workspace, "nothing"),
      HABIT_RESOURCE_DIR: join(workspace, "pkg-empty"),
    });
    const result = await copyLegacyDatabase({ layout });
    assert.deepEqual(result, { copied: false, source: null });
    assert.equal(existsSync(layout.dbPath), false);
  });

  const Database = loadSqlite();
  it(
    "copies committed WAL rows through the online backup API",
    { skip: Database === null && "better-sqlite3 ABI does not match this Node" },
    async () => {
      const resourceDir = join(workspace, "pkg-wal");
      const sourceDir = join(resourceDir, "data");
      mkdirSync(sourceDir, { recursive: true });
      const sourcePath = join(sourceDir, "habit-tracker.db");

      const source = new Database(sourcePath);
      source.pragma("journal_mode = WAL");
      source.exec("CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT)");
      source.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      // Rows below stay in the WAL until a checkpoint; keep the handle open.
      source.prepare("INSERT INTO habits (name) VALUES (?)").run("wal-only");

      const layout = layoutFor({
        HABIT_DATA_DIR: join(workspace, "wal-target"),
        HABIT_RESOURCE_DIR: resourceDir,
      });
      try {
        const result = await copyLegacyDatabase({ layout, loadDatabase: () => Database });
        assert.equal(result.copied, true);

        const copied = new Database(layout.dbPath, { readonly: true });
        try {
          assert.deepEqual(copied.prepare("SELECT name FROM habits").all(), [{ name: "wal-only" }]);
        } finally {
          copied.close();
        }

        // The source keeps its rows: the copy is not a move.
        assert.deepEqual(source.prepare("SELECT name FROM habits").all(), [{ name: "wal-only" }]);
      } finally {
        source.close();
      }
    },
  );
});

describe("createRedactor", () => {
  it("redacts secrets split across chunks and untouched text", () => {
    const redactor = createRedactor([TOKEN]);
    const output = [
      redactor.feed("token=123456:TEST-"),
      redactor.feed("super-secret-token ok"),
      redactor.feed(" plain"),
      redactor.flush(),
    ].join("");

    assert.equal(output, "token=[redacted] ok plain");
    assert.equal(output.includes(TOKEN), false);
  });

  it("passes text through when there is no secret", () => {
    const redactor = createRedactor([undefined, ""]);
    assert.equal(redactor.feed("anything"), "anything");
    assert.equal(redactor.flush(), "");
  });
});
