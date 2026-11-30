import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbPath = vi.hoisted(() => {
  const dir = (process.env.TEMP ?? process.env.TMP ?? ".").replace(/\\/g, "/");
  const file = `${dir}/habit-tracker-profile-test-${process.pid}-${Date.now()}.db`;
  process.env.DATABASE_URL = file;
  return file;
});

import { db } from "@/db";
import { checkins, habits, settings } from "@/db/schema";
import { calculateProfileStats } from "@/lib/xp";
import { loadProfileStats } from "./profile-data";
import type { FreezeHistory } from "@/lib/streaks";
import type { Checkin, Habit } from "@/db/schema";

const migrationsDir = fileURLToPath(new URL("../../../drizzle/", import.meta.url));

function applyMigrations(): void {
  const files = readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) db.$client.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
}

async function snapshot() {
  return {
    habits: await db.select().from(habits).orderBy(habits.id),
    checkins: await db.select().from(checkins).orderBy(checkins.id),
    freezeHistory: await db.select().from(settings).where(eq(settings.key, "freezeState")),
  };
}

beforeAll(applyMigrations);
beforeEach(async () => {
  await db.delete(checkins);
  await db.delete(habits);
  await db.delete(settings);
});

describe("loadProfileStats SQLite integration", () => {
  it("matches the pure profile calculation for active and archived history without modifying relevant tables", async () => {
    const now = new Date(2026, 10, 30, 12);
    const activeCreatedAt = new Date(2026, 10, 24, 9);
    const archivedCreatedAt = new Date(2026, 10, 20, 9);
    const [active] = await db.insert(habits).values({
      name: "Active daily", type: "binary", schedule: { mode: "daily" },
      createdAt: activeCreatedAt, freezeBank: 1,
    }).returning();
    const [archived] = await db.insert(habits).values({
      name: "Archived daily", type: "binary", schedule: { mode: "daily" },
      createdAt: archivedCreatedAt, archivedAt: new Date(2026, 10, 28), freezeBank: 0,
    }).returning();
    if (!active || !archived) throw new Error("Failed to seed profile habits");

    await db.insert(checkins).values([
      ...["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"].map((date) => ({ habitId: active.id, date, value: null })),
      ...["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"].map((date) => ({ habitId: archived.id, date, value: null })),
    ]);
    const freezeHistory: FreezeHistory = { paid: new Set(["2026-11-27"]), blocked: new Set() };
    await db.insert(settings).values({ key: "freezeState", value: { [active.id]: { paid: ["2026-11-27"], blocked: [] } } });

    const seeded = await snapshot();
    const allHabits = seeded.habits as Habit[];
    const allCheckins = seeded.checkins as Checkin[];
    const histories = new Map<number, FreezeHistory>([[active.id, freezeHistory]]);
    const expected = calculateProfileStats(allHabits, allCheckins, histories, now);
    await expect(loadProfileStats(now)).resolves.toEqual(expected);
    expect(await snapshot()).toEqual(seeded);
  });

  it("returns the pure engine's zero-history result for an empty database at the supplied date", async () => {
    const now = new Date(2026, 10, 30, 12);
    const seeded = await snapshot();
    const expected = calculateProfileStats([], [], new Map(), now);
    await expect(loadProfileStats(now)).resolves.toEqual(expected);
    expect(await snapshot()).toEqual(seeded);
  });
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});
