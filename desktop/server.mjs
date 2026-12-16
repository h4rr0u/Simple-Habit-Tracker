#!/usr/bin/env node
/**
 * Windows desktop supervisor.
 *
 * Spawned by the Tauri shell as `node.exe <resourceDir>/server.mjs` with
 * `HABIT_DATA_DIR`, `PORT`, `HABIT_DESKTOP_STARTUP_TOKEN` (and optionally
 * `HABIT_LEGACY_DATA_DIR`) already set. It owns the lifetime of two optional
 * children:
 *
 *   web  - Next.js standalone server (`app/server.js`) via an internal worker
 *          mode so a graceful SIGTERM handler can be emitted on Windows.
 *   bot  - Telegram bundle (`app/bot.mjs`), forked only when the user enabled
 *          it in config.json and a token is present. It starts after the web
 *          server answers the private readiness probe, so Drizzle migrations run
 *          exactly once (in Next) before the bot opens the same database.
 *
 * Shutdown is triggered by a `shutdown` line on stdin, stdin EOF, or
 * SIGINT/SIGTERM. Every stop is bounded, then forced.
 *
 * Only `node:*` modules are used here; better-sqlite3 is loaded from the
 * packaged app by `desktop/config.mjs` when the legacy database is imported.
 */

import { fork } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { clearBotStatus, readBotStatus, writeBotStatus } from "./bot-status.mjs";
import {
  buildChildEnv,
  createRedactor,
  prepareDataDir,
  readTelegramSettings,
  resolveLayout,
} from "./config.mjs";

const SHUTDOWN_MESSAGE = "shutdown";
const BOT_ERROR_EVENT = "HABIT_EVENT bot_error";
const NEXT_WORKER_ARG = "--next-worker";
const KILL_GRACE_MS = 5_000;
const STDIN_ENCODING = "utf8";
const PROBE_HEADER = "x-habit-desktop-probe";
const READY_HEADER = "x-habit-desktop-ready";
const READY_TIMEOUT_MS = 60_000;
const READY_POLL_MS = 250;

/**
 * Worker half that runs Next's server in-process.
 *
 * Next only listens for real OS signals on Windows (and only when
 * NEXT_MANUAL_SIG_HANDLE is unset). Re-`emit`ing SIGTERM from an IPC message is
 * the portable way to reach its cleanup handler.
 */
function runNextWorker() {
  const layout = resolveLayout({
    scriptFile: fileURLToPath(import.meta.url),
    env: process.env,
  });

  const triggerShutdown = () => process.emit("SIGTERM");
  process.on("message", (message) => {
    if (message === SHUTDOWN_MESSAGE || (message && message.type === SHUTDOWN_MESSAGE)) {
      triggerShutdown();
    }
  });
  process.on("disconnect", triggerShutdown);

  // CommonJS standalone entry (`next start` bootstrap); executing it starts the server.
  createRequire(layout.appServer)(layout.appServer);
}

/** Splits a stream into lines and forwards each complete line. */
function forwardLines(stream, sink) {
  if (!stream) return;
  stream.setEncoding(STDIN_ENCODING);
  let pending = "";
  stream.on("data", (chunk) => {
    pending += chunk;
    let index = pending.indexOf("\n");
    while (index !== -1) {
      sink(pending.slice(0, index).replace(/\r$/, ""));
      pending = pending.slice(index + 1);
      index = pending.indexOf("\n");
    }
  });
  stream.on("end", () => {
    if (pending !== "") sink(pending.replace(/\r$/, ""));
    pending = "";
  });
}

/** Append-only log file with chunk-safe token redaction. */
function createLogger(layout, secrets) {
  mkdirSync(layout.logDir, { recursive: true });
  const redactor = createRedactor(secrets);
  let closed = false;

  const write = (text) => {
    if (closed || text === "") return;
    try {
      appendFileSync(layout.logFile, redactor.feed(text), STDIN_ENCODING);
    } catch {
      /* logging must never break the app */
    }
  };

  return {
    line: (prefix, text) => write(text === "" ? `${prefix}\n` : `${prefix} ${text}\n`),
    raw: write,
    close: () => write(redactor.flush()),
  };
}

/**
 * Runs the supervisor.
 *
 * @param {{
 *   layout: ReturnType<typeof resolveLayout>,
 *   prepare?: typeof prepareDataDir,
 *   diagnostics?: (message: string) => void,
 *   stdin?: NodeJS.ReadableStream,
 *   exit?: (code: number) => void,
 *   forkImpl?: typeof fork,
 * }} options
 */
export async function startSupervisor({
  layout,
  prepare = prepareDataDir,
  diagnostics = (message) => process.stderr.write(`${message}\n`),
  stdin = process.stdin,
  exit = (code) => process.exit(code),
  forkImpl = fork,
  stdout = process.stdout,
  fetchImpl = fetch,
  readyTimeoutMs = READY_TIMEOUT_MS,
  killGraceMs = KILL_GRACE_MS,
}) {
  // Diagnostics before the log file exists may go to stderr; the file is the
  // destination afterwards.
  await prepare({
    layout,
    logger: (message) => diagnostics(message),
  });

  const telegram = readTelegramSettings(layout);
  const logger = createLogger(layout, [telegram.token]);
  // A failure from a previous run must not leak into the new session before
  // the bot has reported its own status.
  clearBotStatus(layout.dataDir);
  const children = new Map();
  let shuttingDown = false;
  let finished = false;
  let botFailureReported = false;
  // Kept separate from `shuttingDown` so a web failure still wins after a
  // graceful drain was already requested.
  let exitCode = 0;

  const forkChild = (kind, script, args, env) =>
    forkImpl(script, args, {
      cwd: layout.resourceDir,
      env,
      execPath: process.execPath,
      execArgv: [],
      windowsHide: true,
      silent: true,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });

  const attach = (kind, child) => {
    children.set(kind, child);
    forwardLines(child.stdout, (text) => logger.line(`[${kind}]`, text));
    forwardLines(child.stderr, (text) => logger.line(`[${kind}]`, text));
    child.on("error", (error) => {
      logger.line("[supervisor]", `${kind} spawn error: ${error.message}`);
      if (kind === "bot") reportBotFailure();
      else void shutdown(1);
    });
    child.on("exit", (code, signal) => {
      children.delete(kind);
      logger.line("[supervisor]", `${kind} exited (${signal ?? code})`);
      if (kind === "web" && typeof code === "number" && code !== 0) {
        // A real Next failure must survive the drain that `shutdown` started.
        exitCode = code;
      }
      if (shuttingDown) {
        if (children.size === 0) finish(exitCode);
        return;
      }
      if (kind === "bot") {
        if (code !== 0) reportBotFailure();
        return;
      }
      // Web failure drains everything; the window has nothing left to show.
      void shutdown(1);
    });
  };

  const reportBotFailure = () => {
    if (botFailureReported) return;
    botFailureReported = true;
    const current = readBotStatus(layout.dataDir);
    // The bot writes an explicit auth failure before exiting; only a crash or
    // generic process failure has no failure status of its own.
    if (!(current?.state === "failed" && current.failureKind === "auth")) {
      try {
        writeBotStatus(layout.dataDir, { state: "failed", failureKind: "other" });
      } catch {
        /* the bot-error signal still goes out even if the status write fails */
      }
    }
    logger.line("[supervisor]", "bot failed; web keeps running");
    stdout.write(`${BOT_ERROR_EVENT}\n`);
  };

  /**
   * Polls the private readiness probe until the shell-owned Next server
   * answers. A wrong token or a foreign Host is ignored: only `<probe>` echoed
   * with `Ready: 1` from `GET /` counts, so an unrelated listener on the port
   * cannot trigger the bot.
   */
  const probeUrl = `http://${layout.hostname}:${layout.port}/`;

  const waitForReady = async () => {
    const deadline = Date.now() + readyTimeoutMs;
    while (!shuttingDown && Date.now() < deadline) {
      try {
        const response = await fetchImpl(probeUrl, {
          method: "GET",
          headers: { [PROBE_HEADER]: layout.startupToken },
          signal: AbortSignal.timeout(2_000),
        });
        await response.arrayBuffer?.().catch(() => {});
        if (response.headers.get(READY_HEADER) === "1") return true;
      } catch {
        /* not listening yet */
      }
      if (shuttingDown) break;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, READY_POLL_MS));
    }
    return false;
  };

  const startWeb = () => {
    const env = buildChildEnv(layout, { kind: "web", telegram });
    const child = forkChild(
      "web",
      fileURLToPath(import.meta.url),
      [NEXT_WORKER_ARG],
      env,
    );
    attach("web", child);
  };

  const startBot = () => {
    const env = buildChildEnv(layout, { kind: "bot", telegram });
    attach("bot", forkChild("bot", layout.botBundle, [], env));
  };

  const stopChild = (child) =>
    new Promise((resolveStop) => {
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* already gone */
        }
        resolveStop();
      }, killGraceMs);
      const done = () => {
        clearTimeout(timer);
        resolveStop();
      };
      if (child.exitCode !== null || child.signalCode !== null) return done();
      child.once("exit", done);
      try {
        if (child.connected) child.send(SHUTDOWN_MESSAGE);
        else child.kill();
      } catch {
        child.kill();
      }
    });

  const finish = (code) => {
    if (finished) return;
    finished = true;
    logger.close();
    exit(code);
  };

  async function shutdown(code) {
    // A nonzero request (web failure) outranks a graceful 0 from stdin/signals;
    // an already recorded failure code (the real Next exit code) is kept.
    if (code !== 0 && exitCode === 0) exitCode = code;
    if (shuttingDown) return;
    shuttingDown = true;
    const running = [...children.values()];
    if (running.length === 0) return finish(exitCode);
    await Promise.allSettled(running.map(stopChild));
    finish(exitCode);
  }

  let buffered = "";
  const onInput = (chunk) => {
    buffered += chunk;
    let index = buffered.indexOf("\n");
    while (index !== -1) {
      const line = buffered.slice(0, index).replace(/\r$/, "").trim();
      buffered = buffered.slice(index + 1);
      if (line === SHUTDOWN_MESSAGE) void shutdown(0);
      index = buffered.indexOf("\n");
    }
  };

  stdin.setEncoding?.(STDIN_ENCODING);
  stdin.on("data", onInput);
  stdin.on("end", () => void shutdown(0));
  stdin.on("close", () => void shutdown(0));
  stdin.resume?.();

  process.once("SIGINT", () => void shutdown(0));
  process.once("SIGTERM", () => void shutdown(0));

  logger.line("[supervisor]", `starting ${layout.startupToken ? "desktop" : ""} session on ${layout.hostname}:${layout.port}`);

  startWeb();
  if (telegram.enabled) {
    // Migrations run in Next on first launch/update; the bot must not race it.
    void waitForReady().then((ready) => {
      if (shuttingDown) return;
      if (!ready) {
        logger.line("[supervisor]", "web never became ready; bot not started");
        return;
      }
      startBot();
    });
  }

  return { shutdown, children, telegram, ready: waitForReady };
}

const invokedDirectly =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (invokedDirectly) {
  if (process.argv.includes(NEXT_WORKER_ARG)) {
    await runNextWorker();
  } else {
    await startSupervisor({
      layout: resolveLayout({ scriptFile: fileURLToPath(import.meta.url), env: process.env }),
    });
  }
}