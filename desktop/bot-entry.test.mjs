import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { run } from "./bot-entry.mjs";

const TOKEN = "123456:TEST-synthetic-token";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeEvents() {
  const handlers = { message: [], disconnect: [], signal: [] };
  return {
    handlers,
    onMessage: (handler) => handlers.message.push(handler),
    onDisconnect: (handler) => handlers.disconnect.push(handler),
    onSignal: (_signal, handler) => handlers.signal.push(handler),
  };
}

function harness({ token = TOKEN, auth = "resolve", start = true } = {}) {
  const calls = [];
  const exits = [];
  const errors = [];
  const events = fakeEvents();
  let releaseAuth;
  let rejectAuth;
  const authPromise = new Promise((resolve, reject) => {
    releaseAuth = resolve;
    rejectAuth = reject;
  });

  const bot = {
    startBot: () => {
      calls.push("startBot");
      return start;
    },
    waitForBotStart: () => {
      calls.push("waitForBotStart");
      if (auth === "manual") return authPromise;
      if (auth === "reject") return Promise.reject(new Error("401: Unauthorized"));
      return Promise.resolve();
    },
    stopBot: async () => {
      calls.push("stopBot");
    },
  };
  const reminders = {
    startReminderCron: () => {
      calls.push("cron");
      return { stop: () => calls.push("cronStop") };
    },
  };

  const pending = run({
    env: token ? { TELEGRAM_BOT_TOKEN: token } : {},
    loadBot: async () => {
      calls.push("loadBot");
      return bot;
    },
    loadReminders: async () => {
      calls.push("loadReminders");
      return reminders;
    },
    shutdownCron: async () => {
      calls.push("shutdownCron");
    },
    events,
    exit: (code) => exits.push(code),
    log: () => {},
    logError: (message) => errors.push(message),
  });

  return { pending, calls, exits, errors, events, releaseAuth, rejectAuth };
}

describe("bot-entry lifecycle", () => {
  it("exits 0 without loading the bot or the database when no token is set", async () => {
    const h = harness({ token: "" });
    const { stop } = await h.pending;

    assert.deepEqual(h.exits, [0]);
    assert.deepEqual(h.calls, []);
    await stop();
    assert.deepEqual(h.exits, [0]);
  });

  it("arms the reminder cron only after the token is accepted", async () => {
    const h = harness({ auth: "manual" });
    await tick();

    assert.deepEqual(h.calls, ["loadBot", "startBot", "waitForBotStart"]);
    assert.equal(h.calls.includes("cron"), false);

    h.releaseAuth();
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, [
      "loadBot",
      "startBot",
      "waitForBotStart",
      "loadReminders",
      "cron",
    ]);
    assert.deepEqual(h.exits, []);

    await stop();
    assert.deepEqual(h.calls.slice(-3), ["cronStop", "stopBot", "shutdownCron"]);
    assert.deepEqual(h.exits, [0]);
  });

  it("does not arm the cron when authentication rejects", async () => {
    const h = harness({ auth: "reject" });
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, ["loadBot", "startBot", "waitForBotStart", "stopBot"]);
    assert.deepEqual(h.exits, [1]);
    assert.equal(h.errors.length, 1);

    await stop();
  });

  it("stops cleanly when shutdown arrives while authentication is pending", async () => {
    const h = harness({ auth: "manual" });
    await tick();

    h.events.handlers.message[0]("shutdown");
    await tick();
    assert.deepEqual(h.exits, [0]);
    assert.deepEqual(h.calls, ["loadBot", "startBot", "waitForBotStart", "stopBot", "shutdownCron"]);

    h.releaseAuth();
    const { stop } = await h.pending;

    assert.equal(h.calls.includes("cron"), false);
    assert.deepEqual(h.exits, [0]);
    await stop();
    assert.deepEqual(h.exits, [0]);
  });

  it("reports an unusable token with exit 1", async () => {
    const h = harness({ start: false });
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, ["loadBot", "startBot"]);
    assert.deepEqual(h.exits, [1]);
    await stop();
  });
});
