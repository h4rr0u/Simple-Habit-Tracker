import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * Bootstrap tests for the SQLite/Drizzle singleton. The module reads its
 * environment at import time, so every case resets the module registry and the
 * dev singleton before importing it against an isolated temporary database.
 */
const migrationsDir = fileURLToPath(new URL("../../drizzle/", import.meta.url));
const tempRoot = mkdtempSync(path.join(tmpdir(), "habit-db-bootstrap-"));

const ENV_KEYS = ["DATABASE_URL", "RUN_MIGRATIONS", "MIGRATIONS_DIR"] as const;

async function loadDbModule(env: {
  databaseUrl: string;
  runMigrations?: string;
  migrationsDir?: string;
}) {
  const saved = ENV_KEYS.map((key) => [key, process.env[key]] as const);
  process.env.DATABASE_URL = env.databaseUrl;
  if (env.runMigrations === undefined) delete process.env.RUN_MIGRATIONS;
  else process.env.RUN_MIGRATIONS = env.runMigrations;
  if (env.migrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = env.migrationsDir;

  vi.resetModules();
  delete (globalThis as { __habitTrackerDb?: unknown }).__habitTrackerDb;
  try {
    return await import("./index");
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

type LoadedDb = Awaited<ReturnType<typeof loadDbModule>>["db"];
type SqliteClient = {
  prepare: (sql: string) => { get: () => unknown; all: () => unknown[]; run: () => unknown };
  close: () => void;
};

function client(db: LoadedDb): SqliteClient {
  return db.$client as unknown as SqliteClient;
}

function tableNames(db: LoadedDb): string[] {
  return client(db)
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => (row as { name: string }).name);
}

function migrationCount(db: LoadedDb): number {
  const row = client(db)
    .prepare("SELECT count(*) AS count FROM __drizzle_migrations")
    .get() as { count: number };
  return row.count;
}

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("db bootstrap migrations", () => {
  it("does not migrate unless RUN_MIGRATIONS is '1'", async () => {
    const { db } = await loadDbModule({
      databaseUrl: path.join(tempRoot, "opt-out.db"),
    });
    try {
      expect(tableNames(db)).not.toContain("habits");
    } finally {
      client(db).close();
    }
  });

  it("applies migrations when RUN_MIGRATIONS is '1'", async () => {
    const { db } = await loadDbModule({
      databaseUrl: path.join(tempRoot, "migrated.db"),
      runMigrations: "1",
      migrationsDir,
    });
    try {
      expect(tableNames(db)).toEqual(
        expect.arrayContaining(["habits", "checkins", "settings"]),
      );
      expect(migrationCount(db)).toBeGreaterThan(0);
    } finally {
      client(db).close();
    }
  });

  it("re-running migrations is idempotent and keeps existing data", async () => {
    const databaseUrl = path.join(tempRoot, "idempotent.db");

    const first = await loadDbModule({
      databaseUrl,
      runMigrations: "1",
      migrationsDir,
    });
    let appliedOnce = 0;
    try {
      appliedOnce = migrationCount(first.db);
      client(first.db)
        .prepare("INSERT INTO settings (key, value) VALUES ('bootstrap-probe', 'kept')")
        .run();
    } finally {
      client(first.db).close();
    }

    const second = await loadDbModule({
      databaseUrl,
      runMigrations: "1",
      migrationsDir,
    });
    try {
      expect(migrationCount(second.db)).toBe(appliedOnce);
      const probe = client(second.db)
        .prepare("SELECT value FROM settings WHERE key = 'bootstrap-probe'")
        .get() as { value: string };
      expect(probe.value).toBe("kept");
    } finally {
      client(second.db).close();
    }
  });
});