import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";

import { DEFAULT_CONFIG, resolveLayout } from "./config.mjs";
import { startSupervisor } from "./server.mjs";

const SERVER_MJS = fileURLToPath(new URL("./server.mjs", import.meta.url));
const TOKEN = "123456:TEST-super-secret-token";
const BOT_EVENT = "HABIT_EVENT bot_error";

let workspace;
before(async () => {
  workspace = await mkdtemp(join(tmpdir(), "habit-desktop-server-"));
});
after(async () => {
  await rm(workspace, { recursive: true, force: true });
});

let counter = 0;
const nextDir = (prefix) => join(workspace, `${prefix}-${(counter += 1)}`);

/** Writes a fake Next standalone server and bot into a resource directory. */
function makeFixture() {
  const resourceDir = nextDir("pkg");
  const appDir = join(resourceDir, "app");
  mkdirSync(appDir, { recursive: true });

  writeFileSync(
    join(appDir, "server.js"),
    `const http = require("node:http");
const { existsSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const port = Number(process.env.PORT || 3000);
const token = process.env.HABIT_DESKTOP_STARTUP_TOKEN || "";
const markers = process.env.HABIT_TEST_MARKERS || "";
const decoy = process.env.HABIT_TEST_DECOY === "1";
const mark = (name) => {
  if (!markers) return;
  const file = join(markers, name);
  if (!existsSync(file)) writeFileSync(file, String(Date.now()));
};
const server = http.createServer((req, res) => {
  const ready =
    !decoy &&
    req.method === "GET" &&
    req.url === "/" &&
    token !== "" &&
    req.headers["x-habit-desktop-probe"] === token &&
    (req.headers.host || "") === "127.0.0.1:" + port;
  if (ready) mark("web-ready");
  res.writeHead(200, ready ? { "x-habit-desktop-ready": "1" } : {});
  res.end("fixture");
});
server.listen(port, "127.0.0.1", () => process.stdout.write("fixture web listening\\n"));
const stop = () => server.close(() => {
  if (markers) writeFileSync(join(markers, "web-exit"), String(Date.now()));
  process.exit(0);
});
process.on("SIGTERM", stop);
process.on("message", (message) => { if (message === "shutdown") stop(); });
process.on("disconnect", stop);
`,
    "utf8",
  );

  writeFileSync(
    join(appDir, "bot.mjs"),
    `import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const markers = process.env.HABIT_TEST_MARKERS || "";
const mark = (name) => {
  if (!markers) return;
  const file = join(markers, name);
  if (!existsSync(file)) writeFileSync(file, String(Date.now()));
};
mark("bot-start");
const token = process.env.TELEGRAM_BOT_TOKEN || "";
const dataDir = process.env.HABIT_DATA_DIR || "";
const writeStatus = (status) => {
  if (dataDir) writeFileSync(join(dataDir, "bot-status.json"), JSON.stringify(status));
};
writeFileSync(
  join(markers, "bot-env.json"),
  JSON.stringify({ runMigrations: process.env.RUN_MIGRATIONS, db: process.env.DATABASE_URL }),
);
process.stdout.write("bot boot " + token.slice(0, 9));
process.stdout.write(token.slice(9) + " RUN_MIGRATIONS=" + process.env.RUN_MIGRATIONS + "\\n");
if (process.env.HABIT_TEST_BOT_AUTH_FAIL === "1") {
  writeStatus({ state: "failed", failureKind: "auth" });
  setTimeout(() => process.exit(3), 120);
} else if (process.env.HABIT_TEST_BOT_FAIL === "1") {
  writeStatus({ state: "running" });
  setTimeout(() => process.exit(3), 120);
} else {
  writeStatus({ state: "running" });
  const stop = () => { mark("bot-exit"); process.exit(0); };
  process.on("message", (message) => { if (message === "shutdown") stop(); });
  process.on("SIGTERM", stop);
  process.on("disconnect", stop);
}
`,
    "utf8",
  );

  return resourceDir;
}

function freePort() {
  return new Promise((resolvePort, rejectPort) => {
    const probe = createServer();
    probe.unref();
    probe.on("error", rejectPort);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

/** Spawns the real supervisor against a fixture resource directory. */
async function launch({ telegram = false, decoy = false, mode = "ok", authFail = false } = {}) {
  const resourceDir = makeFixture();
  const dataDir = nextDir("data");
  const markers = nextDir("markers");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(markers, { recursive: true });
  if (telegram) {
    writeFileSync(
      join(dataDir, "config.json"),
      JSON.stringify({ ...DEFAULT_CONFIG, telegramBot: true, telegramBotToken: TOKEN }),
    );
  }

  const port = await freePort();
  const child = spawn(process.execPath, [SERVER_MJS], {
    env: {
      ...process.env,
      HABIT_RESOURCE_DIR: resourceDir,
      HABIT_DATA_DIR: dataDir,
      HABIT_LOG_DIR: join(dataDir, "logs"),
      PORT: String(port),
      HABIT_DESKTOP_STARTUP_TOKEN: TOKEN,
      HABIT_TEST_MARKERS: markers,
      HABIT_TEST_DECOY: decoy ? "1" : "0",
      HABIT_TEST_BOT_FAIL: mode === "bot-fail" ? "1" : "0",
      HABIT_TEST_BOT_AUTH_FAIL: authFail ? "1" : "0",
      TELEGRAM_BOT_TOKEN: "legacy-shell-token",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const exited = new Promise((resolveExit) => child.once("exit", resolveExit));

  const probe = (path = "/") =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      headers: { "x-habit-desktop-probe": TOKEN },
    });

  const waitForReady = async () => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      try {
        const response = await probe();
        await response.arrayBuffer();
        if (response.headers.get("x-habit-desktop-ready") === "1") return true;
      } catch {
        /* not listening yet */
      }
      await delay(100);
    }
    return false;
  };

  return {
    child,
    port,
    dataDir,
    markers,
    exited,
    probe,
    waitForReady,
    log: () => readFileSync(join(dataDir, "logs", "app.log"), "utf8"),
    getStdout: () => stdout,
    getStderr: () => stderr,
    marker: (name) => readFileSync(join(markers, name), "utf8"),
    hasMarker: (name) => existsSync(join(markers, name)),
    stop: () => child.kill(),
  };
}

describe("supervisor with stubs", () => {
  function fakeChild() {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.exitCode = null;
    child.signalCode = null;
    child.connected = true;
    child.sent = [];
    child.send = (message) => child.sent.push(message);
    child.kill = () => child.exitNow(0);
    child.exitNow = (code) => {
      if (child.exitCode !== null) return;
      child.exitCode = code;
      child.connected = false;
      child.emit("exit", code, null);
    };
    return child;
  }

  function harness({ telegram = false, ready = false, timeout = 100, preStatus = null } = {}) {
    const dataDir = nextDir("stub-data");
    mkdirSync(dataDir, { recursive: true });
    if (telegram) {
      writeFileSync(
        join(dataDir, "config.json"),
        JSON.stringify({ ...DEFAULT_CONFIG, telegramBot: true, telegramBotToken: TOKEN }),
      );
    }
    if (preStatus) {
      writeFileSync(join(dataDir, "bot-status.json"), JSON.stringify(preStatus));
    }
    const layout = resolveLayout({
      scriptFile: SERVER_MJS,
      env: { APPDATA: join(workspace, "appdata"), HABIT_DATA_DIR: dataDir, PORT: "4517" },
    });

    const forks = [];
    const children = new Map();
    const output = [];
    const exits = [];
    const stdin = new PassThrough();

    const forkImpl = (script, _args, options) => {
      const child = fakeChild();
      forks.push({ script, options, child });
      const normalized = String(script).replace(/\\/g, "/");
      if (normalized.endsWith("app/bot.mjs")) children.set("bot", child);
      else if (normalized.endsWith("desktop/server.mjs")) children.set("web", child);
      return child;
    };

    const fetchImpl = async () => ({
      headers: { get: (name) => (ready && name === "x-habit-desktop-ready" ? "1" : null) },
      arrayBuffer: async () => new ArrayBuffer(0),
    });

    const start = startSupervisor({
      layout,
      prepare: async () => {},
      forkImpl,
      fetchImpl,
      stdin,
      exit: (code) => exits.push(code),
      stdout: { write: (text) => output.push(text) },
      readyTimeoutMs: timeout,
      killGraceMs: 100,
    });

    const forkedScripts = () => forks.map((entry) => entry.script.replace(/\\/g, "/"));
    return {
      layout,
      stdin,
      start,
      forks,
      output,
      exits,
      forkedScripts,
      web: () => children.get("web"),
      bot: () => children.get("bot"),
    };
  }

  it("forks only the web worker by default", async () => {
    const h = harness();
    const supervisor = await h.start;

    assert.equal(h.forks.length, 1);
    assert.ok(h.forkedScripts()[0].endsWith("desktop/server.mjs"));
    assert.equal(supervisor.telegram.enabled, false);
    assert.equal(supervisor.children.has("web"), true);
    assert.equal(supervisor.children.has("bot"), false);

    await supervisor.shutdown(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("starts the bot only after the probe reports ready, without migrations", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;

    assert.equal(h.forks.length, 1, "bot must wait for readiness");
    assert.equal(await supervisor.ready(), true);
    await delay(20);

    assert.equal(h.forks.length, 2);
    const botFork = h.forks[1];
    assert.ok(String(botFork.script).replace(/\\/g, "/").endsWith("app/bot.mjs"));
    assert.equal(botFork.options.env.RUN_MIGRATIONS, "0");
    assert.equal(h.forks[0].options.env.RUN_MIGRATIONS, "1");
    assert.equal(botFork.options.env.DATABASE_URL, h.forks[0].options.env.DATABASE_URL);
    assert.equal(botFork.options.env.TELEGRAM_BOT_TOKEN, TOKEN);

    await supervisor.shutdown(0);
  });

  it("never starts the bot for a foreign listener on the port", async () => {
    const h = harness({ telegram: true, ready: false, timeout: 150 });
    const supervisor = await h.start;

    assert.equal(await supervisor.ready(), false);
    await delay(50);
    assert.equal(h.forks.length, 1);
    assert.equal(supervisor.children.has("bot"), false);

    await supervisor.shutdown(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("reports an exact bot_error and keeps the web child running", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    h.bot().exitNow(3);
    assert.equal(h.output.join(""), `${BOT_EVENT}\n`);
    assert.deepEqual(h.exits, []);
    assert.equal(supervisor.children.has("web"), true);

    const statusRaw = readFileSync(join(h.layout.dataDir, "bot-status.json"), "utf8");
    assert.deepEqual(JSON.parse(statusRaw), {
      state: "failed",
      failureKind: "other",
    });
    assert.equal(statusRaw.includes(TOKEN), false);
    assert.equal(h.output.join("").includes(TOKEN), false);

    await supervisor.shutdown(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("keeps an auth failure reported by the bot when it exits", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    writeFileSync(
      join(h.layout.dataDir, "bot-status.json"),
      JSON.stringify({ state: "failed", failureKind: "auth" }),
    );
    h.bot().exitNow(1);

    const statusRaw = readFileSync(join(h.layout.dataDir, "bot-status.json"), "utf8");
    assert.deepEqual(JSON.parse(statusRaw), {
      state: "failed",
      failureKind: "auth",
    });
    assert.equal(statusRaw.includes(TOKEN), false);
    assert.equal(h.output.join(""), `${BOT_EVENT}\n`);
    assert.equal(supervisor.children.has("web"), true);

    await supervisor.shutdown(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("emits one bot_error when a spawn error is followed by the child exit", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    const bot = h.bot();
    bot.emit("error", new Error("spawn failed"));
    bot.exitNow(1);

    assert.equal(h.output.join(""), `${BOT_EVENT}\n`);
    assert.equal(supervisor.children.has("web"), true);
    assert.deepEqual(
      JSON.parse(readFileSync(join(h.layout.dataDir, "bot-status.json"), "utf8")),
      { state: "failed", failureKind: "other" },
    );

    await supervisor.shutdown(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("clears a stale bot failure status when a new session starts", async () => {
    const h = harness({
      preStatus: { state: "failed", failureKind: "other" },
    });
    const supervisor = await h.start;

    assert.equal(existsSync(join(h.layout.dataDir, "bot-status.json")), false);

    await supervisor.shutdown(0);
  });

  it("stops both children on a chunked shutdown line", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    const web = h.web();
    const bot = h.bot();
    h.stdin.write("shu");
    h.stdin.write("tdown\r\n");
    await delay(20);

    assert.deepEqual(web.sent, ["shutdown"]);
    assert.deepEqual(bot.sent, ["shutdown"]);

    web.exitNow(0);
    assert.deepEqual(h.exits, []);
    bot.exitNow(0);
    assert.deepEqual(h.exits, [0]);
  });

  it("keeps a real Next failure code while draining after a graceful stop", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    const web = h.web();
    const bot = h.bot();
    // Graceful shutdown is already in flight when the web child fails hard.
    h.stdin.write("shutdown\n");
    await delay(20);
    assert.deepEqual(web.sent, ["shutdown"]);

    web.exitNow(7);
    assert.deepEqual(h.exits, [], "bot is still being drained");

    bot.exitNow(0);
    assert.deepEqual(h.exits, [7]);
  });

  it("reports the web exit code when it fails before any shutdown request", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    const bot = h.bot();
    h.web().exitNow(9);
    await delay(20);
    assert.deepEqual(h.exits, [], "the bot is still being reaped");

    bot.exitNow(0);
    assert.deepEqual(h.exits, [9]);
  });

  it("does not let a later graceful stop overwrite a failure exit code", async () => {
    const h = harness({ telegram: true, ready: true });
    const supervisor = await h.start;
    await supervisor.ready();
    await delay(20);

    h.web().exitNow(4);
    // A racing stdin line must not downgrade the recorded failure.
    h.stdin.write("shutdown\n");
    await delay(20);
    h.bot()?.exitNow(0);
    assert.deepEqual(h.exits, [4]);
  });
});

describe("supervisor with a real fork", () => {
  it("serves the app with no bot by default", async () => {
    const run = await launch();
    try {
      assert.equal(await run.waitForReady(), true);
      const response = await run.probe();
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "fixture");
      assert.equal(run.hasMarker("bot-start"), false);
      assert.equal(run.getStdout().includes(BOT_EVENT), false);
    } finally {
      run.stop();
    }
    await run.exited;
  });

  it("waits for readiness, runs the bot and shuts both processes down", async () => {
    const run = await launch({ telegram: true });
    try {
      assert.equal(await run.waitForReady(), true);
      for (let attempt = 0; attempt < 100 && !run.hasMarker("bot-start"); attempt += 1) {
        await delay(50);
      }
      assert.equal(run.hasMarker("bot-start"), true);
      for (let attempt = 0; attempt < 100 && !run.hasMarker("bot-env.json"); attempt += 1) {
        await delay(50);
      }
      assert.ok(
        Number(run.marker("bot-start")) >= Number(run.marker("web-ready")),
        "bot must start after the web probe answered",
      );

      const botEnv = JSON.parse(run.marker("bot-env.json"));
      assert.equal(botEnv.runMigrations, "0");
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (existsSync(join(run.dataDir, "bot-status.json"))) break;
        await delay(50);
      }
      const runningStatusRaw = readFileSync(join(run.dataDir, "bot-status.json"), "utf8");
      assert.deepEqual(JSON.parse(runningStatusRaw), { state: "running" });
      assert.equal(runningStatusRaw.includes(TOKEN), false);

      run.child.stdin.write("shutdown\n");
      const code = await run.exited;
      assert.equal(code, 0);
      for (let attempt = 0; attempt < 100 && !(run.hasMarker("bot-exit") && run.hasMarker("web-exit")); attempt += 1) {
        await delay(50);
      }
      assert.equal(run.hasMarker("web-exit"), true);
      assert.equal(run.hasMarker("bot-exit"), true);
      await assert.rejects(run.probe());

      // Only a flushed log proves the held-back tail was redacted too.
      const log = run.log();
      assert.match(log, /RUN_MIGRATIONS=0/);
      assert.equal(log.includes(TOKEN), false);
      assert.ok(log.includes("[redacted]"), "split token chunks must be redacted");
    } finally {
      run.stop();
    }
  });

  it("keeps HTTP up and logs one bot_error when the bot crashes", async () => {
    const run = await launch({ telegram: true, mode: "bot-fail" });
    try {
      assert.equal(await run.waitForReady(), true);
      for (let attempt = 0; attempt < 100 && !run.getStdout().includes(BOT_EVENT); attempt += 1) {
        await delay(50);
      }
      assert.equal(run.getStdout().split(BOT_EVENT).length - 1, 1);
      assert.equal(run.getStdout().trim(), BOT_EVENT);

      const statusRaw = readFileSync(join(run.dataDir, "bot-status.json"), "utf8");
      assert.deepEqual(JSON.parse(statusRaw), {
        state: "failed",
        failureKind: "other",
      });
      assert.equal(statusRaw.includes(TOKEN), false);
      assert.equal(run.getStdout().includes(TOKEN), false);

      const response = await run.probe();
      assert.equal(response.status, 200);

      run.child.stdin.write("shutdown\n");
      const code = await run.exited;
      assert.equal(code, 0);
      assert.equal(run.log().includes(TOKEN), false);
    } finally {
      run.stop();
    }
  });

  it("keeps an auth failure, logs one bot_error and leaves HTTP up", async () => {
    const run = await launch({ telegram: true, authFail: true });
    try {
      assert.equal(await run.waitForReady(), true);
      for (let attempt = 0; attempt < 100 && !run.getStdout().includes(BOT_EVENT); attempt += 1) {
        await delay(50);
      }
      assert.equal(run.getStdout().split(BOT_EVENT).length - 1, 1);
      assert.equal(run.getStdout().trim(), BOT_EVENT);

      const statusRaw = readFileSync(join(run.dataDir, "bot-status.json"), "utf8");
      assert.deepEqual(JSON.parse(statusRaw), {
        state: "failed",
        failureKind: "auth",
      });
      assert.equal(statusRaw.includes(TOKEN), false);
      assert.equal(run.getStdout().includes(TOKEN), false);

      const response = await run.probe();
      assert.equal(response.status, 200);
      assert.equal((await response.text()).includes(TOKEN), false);

      run.child.stdin.write("shutdown\n");
      const code = await run.exited;
      assert.equal(code, 0);
      assert.equal(run.log().includes(TOKEN), false);
    } finally {
      run.stop();
    }
  });

  it("does not start the bot when the port answers without the private marker", async () => {
    const run = await launch({ telegram: true, decoy: true });
    try {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await delay(50);
      }
      const response = await run.probe();
      assert.equal(await response.text(), "fixture");
      assert.equal(run.hasMarker("bot-start"), false);

      run.child.stdin.write("shutdown\n");
      const code = await run.exited;
      assert.equal(code, 0);
    } finally {
      run.stop();
    }
  });
});