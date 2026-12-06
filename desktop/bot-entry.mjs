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
  log = (message) => console.log(message),
  logError = (message, error) => console.error(message, error),
} = {}) {
  if (!env.TELEGRAM_BOT_TOKEN?.trim()) {
    log("[bot] disabled: TELEGRAM_BOT_TOKEN is not set");
    exit(0);
    return { stop: async () => {} };
  }

  const bot = await loadBot();
  if (!bot.startBot()) {
    log("[bot] disabled: the token is not usable");
    exit(1);
    return { stop: async () => {} };
  }

  let task;
  // One stop for every source (IPC message, disconnect, signal) so a bot is
  // never stopped twice and the cron is shut down exactly once.
  let stopping = null;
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
    try {
      await bot.stopBot();
    } catch (stopError) {
      logError("[bot] failed to stop long polling:", stopError);
    }
    exit(1);
    return { stop: async () => {} };
  }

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