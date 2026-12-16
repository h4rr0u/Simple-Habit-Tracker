#!/usr/bin/env node
/**
 * Desktop Telegram bot entry, staged as `app/bot.mjs` by scripts/build-bot.mjs.
 *
 * The desktop supervisor (desktop/server.mjs) forks this bundle with an IPC
 * channel. Shutdown is requested with `"shutdown"` (what the current
 * supervisor sends) or `{ type: "shutdown" }`, and also happens on IPC
 * disconnect or SIGTERM/SIGINT. Long polling and the reminder cron are reused
 * from the existing entries (src/bot/index.ts, src/bot/reminders.ts) instead
 * of being re-implemented here.
 *
 * With no token the process exits 0 without importing any database code, so a
 * half-configured install never touches the user's data.
 */

import { shutdown as shutdownCronImpl } from "node-cron";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { writeBotStatus } from "./bot-status.mjs";

const SHUTDOWN_TYPE = "shutdown";

/** Real process-level wiring; tests inject their own event bus. */
const processEvents = {
  onMessage(handler) {
    process.on("message", handler);
  },
  onDisconnect(handler) {
    process.on("disconnect", handler);
  },
  onSignal(signal, handler) {
    process.once(signal, handler);
  },
};

function isShutdownMessage(message) {
  if (message === SHUTDOWN_TYPE) return true;
  return message !== null && typeof message === "object" && message.type === SHUTDOWN_TYPE;
}

/**
 * Only a Telegram API error (grammY GrammyError with `error_code`) proves the
 * token was rejected. Transport failures can mention `401` in their message
 * while still being a network failure, so they stay non-auth.
 */
function isAuthFailure(error) {
  if (!error || typeof error !== "object") return false;
  if (error.error_code === 401) return true;
  const message = error instanceof Error ? error.message.trim() : "";
  return /^401:\s*Unauthorized$/i.test(message);
}

/**
 * Starts the bot and the reminder cron, then waits for a stop signal.
 *
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   loadBot?: () => Promise<{
 *     startBot: () => boolean,
 *     waitForBotStart?: () => Promise<void>,
 *     stopBot: () => Promise<void>,
 *   }>,
 *   loadReminders?: () => Promise<{ startReminderCron: () => { stop: () => void } }>,
 *   shutdownCron?: () => Promise<void>,
 *   events?: { onMessage: Function, onDisconnect: Function, onSignal: Function },
 *   exit?: (code: number) => void,
 *   reportStatus?: (status: { state: "running" } | { state: "failed", failureKind: "auth" | "other" }) => void,
 *   log?: (message: string) => void,
 *   logError?: (message: string, error?: unknown) => void,
 * }} options
 */
export async function run({
  env = process.env,
  loadBot = () => import("../src/bot/index.ts"),
  loadReminders = () => import("../src/bot/reminders.ts"),
  shutdownCron = () => shutdownCronImpl(),
  events = processEvents,
  exit = (code) => process.exit(code),
  reportStatus = (status) => {
    const dataDir = env.HABIT_DATA_DIR?.trim();
    if (!dataDir) return;
    try {
      writeBotStatus(dataDir, status);
    } catch {
      /* status reporting must never take the bot down */
    }
  },
  log = (message) => console.log(message),
  logError = (message, error) => console.error(message, error),
} = {}) {
  if (!env.TELEGRAM_BOT_TOKEN?.trim()) {
    log("[bot] disabled: TELEGRAM_BOT_TOKEN is not set");
    exit(0);
    return { stop: async () => {} };
  }

  let failureReported = false;
  const reportFailure = (failureKind) => {
    if (failureReported) return;
    failureReported = true;
    reportStatus({ state: "failed", failureKind });
  };
  const reportError = (error) =>
    reportFailure(isAuthFailure(error) ? "auth" : "other");

  const bot = await loadBot();
  let task;
  let stopping = null;
  const handleRuntimeFailure = (error) => {
    if (stopping) return;
    reportError(error);
    exit(1);
  };
  if (!bot.startBot({ onFailure: handleRuntimeFailure })) {
    log("[bot] disabled: the token is not usable");
    reportFailure("other");
    exit(1);
    return { stop: async () => {} };
  }

  // One stop for every source (IPC message, disconnect, signal) so a bot is
  // never stopped twice and the cron is shut down exactly once.
  const stop = () =>
    (stopping ??= (async () => {
      log("[bot] stopping...");
      try {
        task?.stop();
      } catch (error) {
        logError("[bot] failed to stop the reminder cron:", error);
      }
      try {
        await bot.stopBot();
      } catch (error) {
        logError("[bot] failed to stop long polling:", error);
      }
      try {
        await shutdownCron();
      } catch (error) {
        logError("[bot] failed to shut down node-cron:", error);
      }
      exit(0);
    })());

  // Listen before authentication: a shutdown request that arrives while the
  // token is being checked must not be lost (and must not arm the cron).
  events.onMessage((message) => {
    if (isShutdownMessage(message)) void stop();
  });
  events.onDisconnect(() => void stop());
  for (const signal of ["SIGTERM", "SIGINT"]) {
    events.onSignal(signal, () => void stop());
  }

  // The boolean from startBot only means initialization began; wait for the
  // token to be accepted before arming the cron, so a rejected token can never
  // leave a reminder task running for a dead bot.
  try {
    await bot.waitForBotStart?.();
  } catch (error) {
    if (stopping) return { stop };
    logError("[bot] failed to authenticate:", error);
    reportError(error);
    try {
      await bot.stopBot();
    } catch (stopError) {
      logError("[bot] failed to stop long polling:", stopError);
    }
    exit(1);
    return { stop: async () => {} };
  }

  if (stopping) return { stop };

  try {
    const reminders = await loadReminders();
    task = reminders.startReminderCron();
  } catch (error) {
    if (stopping) return { stop };
    logError("[bot] failed to start the reminder cron:", error);
    reportFailure("other");
    try {
      await bot.stopBot();
    } catch (stopError) {
      logError("[bot] failed to stop long polling:", stopError);
    }
    exit(1);
    return { stop: async () => {} };
  }

  reportStatus({ state: "running" });
  log("[bot] started");
  return { stop };
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  run().catch((error) => {
    console.error("[bot] failed to start:", error);
    process.exit(1);
  });
}