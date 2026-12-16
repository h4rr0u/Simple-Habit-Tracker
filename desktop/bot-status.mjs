/**
 * Local runtime status published by the desktop bot child and read by the web
 * process. The file only carries fixed status fields, never the bot token.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const BOT_STATUS_FILE = "bot-status.json";

export function botStatusPath(dataDir) {
  return join(dataDir, BOT_STATUS_FILE);
}

function normalizeStatus(status) {
  if (!status || typeof status !== "object") return null;
  if (status.state === "running") return { state: "running" };
  if (
    status.state === "failed" &&
    (status.failureKind === "auth" || status.failureKind === "other")
  ) {
    return { state: "failed", failureKind: status.failureKind };
  }
  return null;
}

export function writeBotStatus(dataDir, status) {
  const normalized = normalizeStatus(status);
  if (!dataDir || !normalized) return;
  mkdirSync(dataDir, { recursive: true });
  const destination = botStatusPath(dataDir);
  const temp = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(normalized, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    renameSync(temp, destination);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

export function readBotStatus(dataDir) {
  if (!dataDir) return null;
  try {
    return normalizeStatus(JSON.parse(readFileSync(botStatusPath(dataDir), "utf8")));
  } catch {
    return null;
  }
}

export function clearBotStatus(dataDir) {
  if (!dataDir) return;
  try {
    rmSync(botStatusPath(dataDir), { force: true });
  } catch {
    /* a stale status file must not abort startup */
  }
}
