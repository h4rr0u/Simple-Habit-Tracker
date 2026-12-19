import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { addDays, format } from "date-fns";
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
import { resetPageCache } from "@/lib/page-cache";
import { loadCachedProfileStats, loadProfileStats } from "./profile-data";
import type { FreezeHistory } from "@/lib/streaks";
import type { Checkin, Habit, NewHabit } from "@/db/schema";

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

function keyOf(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function addDaysKey(key: string, amount: number): string {
  const [year, month, day] = key.split("-").map(Number);
  return keyOf(addDays(new Date(year, month - 1, day), amount));
}

function keyRange(start: string, end: string): string[] {
  const keys: string[] = [];
  let current = start;
  while (current <= end) {
    keys.push(current);
    current = addDaysKey(current, 1);
  }
  return keys;
}

function utcDayNumber(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000) + 2_440_587;
}

function weekdayOf(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function dayDiff(start: string, end: string): number {
  return utcDayNumber(end) - utcDayNumber(start);
}

function requireKey(key: string | undefined, label: string): string {
  if (!key) throw new Error(`Failed to find fixture key: ${label}`);
  return key;
}

function pickKey(keys: string[], index: number, label: string): string {
  return requireKey(keys[index], label);
}

async function addHabit(data: NewHabit): Promise<Habit> {
  const [habit] = await db.insert(habits).values(data).returning();
  if (!habit) throw new Error(`Failed to seed habit: ${data.name}`);
  return habit;
}

type SeedCheckin = { habitId: number; date: string; value?: number | null };

async function seedCheckins(rows: SeedCheckin[]): Promise<void> {
  for (let index = 0; index < rows.length; index += 200) {
    await db.insert(checkins).values(
      rows.slice(index, index + 200).map((row) => ({
        habitId: row.habitId,
        date: row.date,
        value: row.value ?? null,
      })),
    );
  }
}

type StatementLike = {
  all: (...args: unknown[]) => unknown;
  get: (...args: unknown[]) => unknown;
  raw: () => StatementLike;
};

function captureDbRows(): { rows: unknown[]; stop: () => void } {
  const client = db.$client as unknown as { prepare: (sqlText: string) => StatementLike };
  const originalPrepare = client.prepare.bind(client);
  const rows: unknown[] = [];

  const wrapStatement = (statement: StatementLike): StatementLike => {
    const all = statement.all.bind(statement);
    const get = statement.get.bind(statement);
    const raw = statement.raw.bind(statement);

    statement.all = (...args: unknown[]) => {
      const result = all(...args);
      if (Array.isArray(result)) rows.push(...result);
      return result;
    };
    statement.get = (...args: unknown[]) => {
      const result = get(...args);
      if (result !== undefined && result !== null) rows.push(result);
      return result;
    };
    statement.raw = () => {
      const rawStatement = raw();
      return rawStatement === statement ? statement : wrapStatement(rawStatement);
    };

    return statement;
  };

  client.prepare = (sqlText: string) => wrapStatement(originalPrepare(sqlText));

  return {
    rows,
    stop: () => {
      client.prepare = originalPrepare;
    },
  };
}

function collectDateKeys(rows: unknown[]): string[] {
  const keys: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) keys.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const item of Object.values(value)) visit(item);
    }
  };
  for (const row of rows) visit(row);
  return keys;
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

  it("computes exact lifetime metrics from aggregate rows while reading only bounded current-streak history", async () => {
    const now = new Date(2026, 11, 15, 12);
    const rows: SeedCheckin[] = [];

    const daily = await addHabit({
      name: "Active daily binary",
      type: "binary",
      schedule: { mode: "daily" },
      createdAt: new Date(2024, 0, 1, 9),
    });
    rows.push(...keyRange("2024-02-01", "2024-05-15").map((date) => ({ habitId: daily.id, date })));
    rows.push(...keyRange("2026-11-20", "2026-12-09").map((date) => ({ habitId: daily.id, date })));
    rows.push(...keyRange("2026-12-11", "2026-12-14").map((date) => ({ habitId: daily.id, date })));

    const quantitative = await addHabit({
      name: "Active quantitative daily",
      type: "quantitative",
      targetValue: 8,
      schedule: { mode: "daily" },
      createdAt: new Date(2025, 0, 1, 9),
    });
    for (const [index, date] of keyRange("2025-06-01", "2025-07-31").entries()) {
      rows.push({ habitId: quantitative.id, date, value: index % 7 === 0 ? 7 : 8 });
    }
    for (const [index, date] of keyRange("2026-10-01", "2026-12-14").entries()) {
      if (date === "2026-12-10") continue;
      rows.push({
        habitId: quantitative.id,
        date,
        value: index % 5 === 0 ? 7 : index % 3 === 0 ? 12 : 8,
      });
    }

    const timed = await addHabit({
      name: "Active timed specific days",
      type: "timed",
      targetValue: 30,
      schedule: { mode: "specific_days", daysOfWeek: [1, 3, 5] },
      createdAt: new Date(2024, 5, 3, 9),
    });
    for (const [index, date] of keyRange("2025-01-01", "2026-12-14").entries()) {
      if (![1, 3, 5].includes(weekdayOf(date))) continue;
      if (date >= "2026-12-01" && date <= "2026-12-09") continue;
      rows.push({
        habitId: timed.id,
        date,
        value: index % 4 === 0 ? 1799 : 1800 + (index % 3) * 600,
      });
    }
    rows.push({ habitId: timed.id, date: "2026-11-01", value: 3600 });

    const weekly = await addHabit({
      name: "Active weekly binary",
      type: "binary",
      schedule: { mode: "weekly", timesPerWeek: 3 },
      createdAt: new Date(2024, 2, 4, 9),
    });
    let weekStart = "2025-01-06";
    let weekIndex = 0;
    while (weekStart <= "2026-12-07") {
      let count =
        weekIndex < 8 ? 3 : weekIndex < 18 ? 2 : weekIndex < 30 ? 3 : weekIndex < 40 ? 1 : 3;
      if (weekStart === "2026-12-07") count = 1;
      for (let day = 0; day < count; day++) {
        rows.push({ habitId: weekly.id, date: addDaysKey(weekStart, day) });
      }
      weekStart = addDaysKey(weekStart, 7);
      weekIndex++;
    }

    const flexible = await addHabit({
      name: "Active flexible binary",
      type: "binary",
      schedule: { mode: "flexible", intervalDays: 3 },
      createdAt: new Date(2024, 1, 1, 9),
    });
    const flexibleCreatedKey = "2024-02-01";
    const flexibleDue = keyRange(flexibleCreatedKey, "2026-12-14").filter(
      (date) => dayDiff(flexibleCreatedKey, date) % 3 === 0,
    );
    const skippedFlexibleDue = requireKey(
      flexibleDue[flexibleDue.length - 2],
      "recent flexible due date",
    );
    for (const date of flexibleDue) {
      const inHistoricalRun = date >= "2025-06-01" && date <= "2025-09-01";
      const inRecentRun = date >= "2026-11-01";
      if ((inHistoricalRun || inRecentRun) && date !== skippedFlexibleDue) {
        rows.push({ habitId: flexible.id, date });
      }
    }
    rows.push({ habitId: flexible.id, date: addDaysKey(flexibleCreatedKey, 1) });

    const negativeDaily = await addHabit({
      name: "Active negative daily",
      type: "negative",
      schedule: { mode: "daily" },
      createdAt: new Date(2024, 0, 1, 9),
    });
    for (const date of ["2024-03-15", "2025-03-10", "2026-06-15", "2026-12-01"]) {
      rows.push({ habitId: negativeDaily.id, date });
    }

    const negativeSpecific = await addHabit({
      name: "Active negative specific days",
      type: "negative",
      schedule: { mode: "specific_days", daysOfWeek: [2, 4] },
      createdAt: new Date(2025, 4, 1, 9),
    });
    const negativeSpecificDue = keyRange("2025-05-01", "2026-12-14").filter((date) =>
      [2, 4].includes(weekdayOf(date)),
    );
    const recentSpecificSlip = requireKey(
      [...negativeSpecificDue]
        .reverse()
        .find((date) => date >= "2026-11-15" && date <= "2026-12-05"),
      "recent negative specific slip",
    );
    for (const date of [
      pickKey(negativeSpecificDue, 2, "historical negative specific slip"),
      pickKey(
        negativeSpecificDue,
        Math.floor(negativeSpecificDue.length / 2),
        "middle negative specific slip",
      ),
      recentSpecificSlip,
      addDaysKey(recentSpecificSlip, 1),
    ]) {
      rows.push({ habitId: negativeSpecific.id, date });
    }

    const negativeFlexible = await addHabit({
      name: "Active negative flexible",
      type: "negative",
      schedule: { mode: "flexible", intervalDays: 3 },
      createdAt: new Date(2024, 6, 1, 9),
    });
    const negativeFlexibleCreatedKey = "2024-07-01";
    const negativeFlexibleDue = keyRange(negativeFlexibleCreatedKey, "2026-12-14").filter(
      (date) => dayDiff(negativeFlexibleCreatedKey, date) % 3 === 0,
    );
    const recentFlexibleSlip = requireKey(
      [...negativeFlexibleDue]
        .reverse()
        .find((date) => date >= "2026-11-01" && date <= "2026-12-08"),
      "recent negative flexible slip",
    );
    for (const date of [
      pickKey(negativeFlexibleDue, 10, "historical negative flexible slip"),
      pickKey(
        negativeFlexibleDue,
        Math.floor(negativeFlexibleDue.length / 2),
        "middle negative flexible slip",
      ),
      recentFlexibleSlip,
      addDaysKey(negativeFlexibleCreatedKey, 2),
    ]) {
      rows.push({ habitId: negativeFlexible.id, date });
    }

    const negativeWeekly = await addHabit({
      name: "Active negative weekly",
      type: "negative",
      schedule: { mode: "weekly", timesPerWeek: 3 },
      createdAt: new Date(2024, 0, 1, 9),
    });
    let negativeWeekStart = "2024-01-08";
    let negativeWeekIndex = 0;
    while (negativeWeekStart <= "2026-12-07") {
      const remainder = negativeWeekIndex % 5;
      let slipCount = remainder === 1 ? 1 : remainder === 2 ? 3 : remainder === 3 ? 4 : 0;
      if (negativeWeekStart === "2026-12-07") slipCount = 5;
      for (let day = 0; day < slipCount; day++) {
        rows.push({ habitId: negativeWeekly.id, date: addDaysKey(negativeWeekStart, day) });
      }
      negativeWeekStart = addDaysKey(negativeWeekStart, 7);
      negativeWeekIndex++;
    }

    const frozen = await addHabit({
      name: "Active freeze daily",
      type: "binary",
      schedule: { mode: "daily" },
      createdAt: new Date(2026, 10, 1, 9),
      freezeBank: 1,
    });
    rows.push(...keyRange("2026-12-01", "2026-12-05").map((date) => ({ habitId: frozen.id, date })));
    rows.push(...keyRange("2026-12-07", "2026-12-14").map((date) => ({ habitId: frozen.id, date })));

    const archived = await addHabit({
      name: "Archived binary daily",
      type: "binary",
      schedule: { mode: "daily" },
      createdAt: new Date(2023, 0, 1, 9),
      archivedAt: new Date(2025, 11, 31, 9),
    });
    rows.push(...keyRange("2024-01-01", "2024-06-30").map((date) => ({ habitId: archived.id, date })));

    const archivedNegative = await addHabit({
      name: "Archived negative weekly",
      type: "negative",
      schedule: { mode: "weekly", timesPerWeek: 2 },
      createdAt: new Date(2024, 0, 1, 9),
      archivedAt: new Date(2026, 0, 1, 9),
    });
    for (const date of ["2024-02-05", "2024-02-06", "2024-02-07"]) {
      rows.push({ habitId: archivedNegative.id, date });
    }

    await seedCheckins(rows);
    const freezeHistory: FreezeHistory = {
      paid: new Set(["2026-12-06"]),
      blocked: new Set(),
    };
    await db.insert(settings).values({
      key: "freezeState",
      value: { [frozen.id]: { paid: ["2026-12-06"], blocked: [] } },
    });

    const seeded = await snapshot();
    const allHabits = seeded.habits as Habit[];
    const allCheckins = seeded.checkins as Checkin[];
    const histories = new Map<number, FreezeHistory>([[frozen.id, freezeHistory]]);
    const expected = calculateProfileStats(allHabits, allCheckins, histories, now);
    expect(expected.longestBestStreak).toBeGreaterThanOrEqual(182);
    expect(expected.currentBestStreak).toBeGreaterThan(0);

    const capture = captureDbRows();
    let actual: Awaited<ReturnType<typeof loadProfileStats>> | undefined;
    try {
      actual = await loadProfileStats(now);
    } finally {
      capture.stop();
    }
    if (!actual) throw new Error("loadProfileStats did not return a result");

    expect(actual).toEqual(expected);
    expect(await snapshot()).toEqual(seeded);

    const aggregateRows = capture.rows.filter(
      (row): row is Record<string, unknown> =>
        typeof row === "object" &&
        row !== null &&
        !Array.isArray(row) &&
        typeof (row as Record<string, unknown>).completedCount === "number" &&
        typeof (row as Record<string, unknown>).longestStreak === "number",
    );
    expect(aggregateRows.length).toBeGreaterThan(0);

    const capturedDates = collectDateKeys(capture.rows);
    expect(capturedDates.length).toBeGreaterThan(0);
    expect(capturedDates.length).toBeLessThan(allCheckins.length / 2);
    expect(capturedDates.filter((date) => date < "2026-09-01")).toEqual([]);
  });

  it("returns the pure engine's zero-history result for an empty database at the supplied date", async () => {
    const now = new Date(2026, 10, 30, 12);
    const seeded = await snapshot();
    const expected = calculateProfileStats([], [], new Map(), now);
    await expect(loadProfileStats(now)).resolves.toEqual(expected);
    expect(await snapshot()).toEqual(seeded);
  });
});

describe("loadCachedProfileStats freshness", () => {
  beforeEach(() => {
    resetPageCache();
  });

  it("reuses the cached read for 60 seconds and then shows an external write", async () => {
    const now = new Date(2026, 11, 15, 12);
    const [habit] = await db
      .insert(habits)
      .values({
        name: "Daily",
        type: "binary",
        schedule: { mode: "daily" },
        createdAt: new Date(2026, 11, 1, 9),
      })
      .returning();

    const first = await loadCachedProfileStats(now);
    expect(first.completedCount).toBe(0);

    // An external writer, such as the Telegram bot, is not going through a
    // Server Action, so only the 60-second expiry can reveal this row.
    await db.insert(checkins).values({
      habitId: habit.id,
      date: "2026-12-14",
      value: null,
    });

    const cached = await loadCachedProfileStats(new Date(now.getTime() + 59_000));
    expect(cached.completedCount).toBe(0);

    const refreshed = await loadCachedProfileStats(
      new Date(now.getTime() + 60_001)
    );
    expect(refreshed.completedCount).toBe(1);
  });
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});
