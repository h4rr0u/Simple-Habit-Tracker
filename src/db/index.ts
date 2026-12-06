import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import * as schema from "./schema";

const DB_PATH = process.env.DATABASE_URL ?? "./data/habit-tracker.db";
const MIGRATIONS_DIR = resolve(process.env.MIGRATIONS_DIR ?? "./drizzle");

declare global {
  var __habitTrackerDb: ReturnType<typeof createDb> | undefined;
}

type SqliteHandle = {
  pragma: (source: string) => unknown;
  close: () => void;
};

function createDb() {
  let sqlite: SqliteHandle | undefined;
  try {
    // SQLite creates the database file on demand, but not its parent directory.
    mkdirSync(dirname(DB_PATH), { recursive: true });
    sqlite = new Database(DB_PATH);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    const db = drizzle(sqlite as never, { schema });
    if (process.env.RUN_MIGRATIONS === "1") {
      // Drizzle records applied migrations, so re-running is safe and idempotent.
      migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    }
    return db;
  } catch (error) {
    try {
      sqlite?.close();
    } catch {
      /* already closed */
    }
    throw error;
  }
}

/** Singleton Drizzle instance over better-sqlite3 (WAL mode). */
export const db = globalThis.__habitTrackerDb ?? createDb();

if (process.env.NODE_ENV !== "production") {
  globalThis.__habitTrackerDb = db;
}