import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

function harness({
  token = TOKEN,
  auth = "resolve",
  start = true,
  cron = "ok",
  dataDir = null,
  captureStatus = true,
} = {}) {
  const calls = [];
  const exits = [];
  const errors = [];
  const statuses = [];
  const events = fakeEvents();
  let startOptions;
  let releaseAuth;
  let rejectAuth;
  const authPromise = new Promise((resolve, reject) => {
    releaseAuth = resolve;
    rejectAuth = reject;
  });

  const bot = {
    startBot: (options) => {
      calls.push("startBot");
      startOptions = options;
      return start;
    },
    waitForBotStart: () => {
      calls.push("waitForBotStart");
      if (auth === "manual") return authPromise;
      if (auth === "reject") return Promise.reject(new Error("401: Unauthorized"));
      if (auth === "network") return Promise.reject(new Error("fetch failed"));
      if (auth === "network-401") {
        const error = Object.assign(
          new Error("Network request for 'getMe' failed! (401: Unauthorized)"),
          { status: 401 },
        );
        return Promise.reject(error);
      }
      return Promise.resolve();
    },
    stopBot: async () => {
      calls.push("stopBot");
    },
  };
  const reminders = {
    startReminderCron: () => {
      calls.push("cron");
      if (cron === "start-fail") throw new Error("cron failed");
      return { stop: () => calls.push("cronStop") };
    },
  };
  const env = token ? { TELEGRAM_BOT_TOKEN: token } : {};
  if (dataDir) env.HABIT_DATA_DIR = dataDir;

  const options = {
    env,
    loadBot: async () => {
      calls.push("loadBot");
      return bot;
    },
    loadReminders: async () => {
      calls.push("loadReminders");
      if (cron === "load-fail") throw new Error("reminders unavailable");
      return reminders;
    },
    shutdownCron: async () => {
      calls.push("shutdownCron");
    },
    events,
    exit: (code) => exits.push(code),
    log: () => {},
    logError: (message) => errors.push(message),
  };
  if (captureStatus) {
    options.reportStatus = (status) => statuses.push(status);
  }

  const pending = run(options);

  return {
    pending,
    calls,
    exits,
    errors,
    statuses,
    events,
    startOptions: () => startOptions,
    releaseAuth,
    rejectAuth,
  };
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
    assert.deepEqual(h.statuses, []);

    h.releaseAuth();
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, [
      "loadBot",
      "startBot",
      "waitForBotStart",
      "loadReminders",
      "cron",
    ]);
    assert.deepEqual(h.statuses, [{ state: "running" }]);
    assert.deepEqual(h.exits, []);

    await stop();
    assert.deepEqual(h.calls.slice(-3), ["cronStop", "stopBot", "shutdownCron"]);
    assert.deepEqual(h.exits, [0]);
  });

  it("does not arm the cron when authentication rejects", async () => {
    const h = harness({ auth: "reject" });
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, ["loadBot", "startBot", "waitForBotStart", "stopBot"]);
    assert.deepEqual(h.statuses, [{ state: "failed", failureKind: "auth" }]);
    assert.deepEqual(h.exits, [1]);
    assert.equal(h.errors.length, 1);

    await stop();
  });

  it("reports a network failure during authentication as a non-auth failure", async () => {
    const h = harness({ auth: "network" });
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, ["loadBot", "startBot", "waitForBotStart", "stopBot"]);
    assert.deepEqual(h.statuses, [{ state: "failed", failureKind: "other" }]);
    assert.deepEqual(h.exits, [1]);
    assert.equal(h.errors.length, 1);

    await stop();
  });

  it("keeps a network error mentioning 401 as a non-auth failure", async () => {
    const h = harness({ auth: "network-401" });
    const { stop } = await h.pending;

    assert.deepEqual(h.statuses, [{ state: "failed", failureKind: "other" }]);
    assert.deepEqual(h.exits, [1]);
    await stop();
  });

  it("reports a reminder-cron startup failure as a non-auth failure", async () => {
    const h = harness({ cron: "start-fail" });
    const { stop } = await h.pending;

    assert.deepEqual(h.calls, [
      "loadBot",
      "startBot",
      "waitForBotStart",
      "loadReminders",
      "cron",
      "stopBot",
    ]);
    assert.deepEqual(h.statuses, [{ state: "failed", failureKind: "other" }]);
    assert.deepEqual(h.exits, [1]);
    assert.equal(h.errors.length, 1);

    await stop();
  });

  it("reports token revocation during long polling as an auth failure", async () => {
    const h = harness();
    const { stop } = await h.pending;
    assert.deepEqual(h.statuses, [{ state: "running" }]);

    h.startOptions().onFailure(
      Object.assign(
        new Error("Call to 'getUpdates' failed! (401: Unauthorized)"),
        { error_code: 401 },
      ),
    );

    assert.deepEqual(h.statuses, [
      { state: "running" },
      { state: "failed", failureKind: "auth" },
    ]);
    assert.deepEqual(h.exits, [1]);
    await stop();
  });

  it("reports a process failure after start as a non-auth failure", async () => {
    const h = harness();
    const { stop } = await h.pending;
    assert.deepEqual(h.statuses, [{ state: "running" }]);

    h.startOptions().onFailure(new Error("fetch failed"));

    assert.deepEqual(h.statuses, [
      { state: "running" },
      { state: "failed", failureKind: "other" },
    ]);
    assert.deepEqual(h.exits, [1]);
    await stop();
  });

  it("writes status to the data directory without the token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "habit-bot-entry-"));
    try {
      const h = harness({ dataDir: dir, captureStatus: false });
      const { stop } = await h.pending;

      const written = JSON.parse(readFileSync(join(dir, "bot-status.json"), "utf8"));
      assert.deepEqual(written, { state: "running" });
      assert.equal(JSON.stringify(written).includes(TOKEN), false);
      await stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
