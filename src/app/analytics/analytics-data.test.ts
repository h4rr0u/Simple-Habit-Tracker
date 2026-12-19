import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { addDays, format } from "date-fns";
import { asc, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbPath = vi.hoisted(() => {
  const dir = (process.env.TEMP ?? process.env.TMP ?? ".").replace(/\\/g, "/");
  const file = `${dir}/habit-tracker-analytics-test-${process.pid}-${Date.now()}.db`;
  process.env.DATABASE_URL = file;
  return file;
});

import { db } from "@/db";
import { getLongTermStats } from "@/db/queries";
import { checkins, habits, type Checkin, type Habit, type NewHabit } from "@/db/schema";
import {
  buildDailySeries,
  buildDayContributions,
  buildHabitHistory,
  buildWeekdaySeries,
  buildYearCells,
  computeRecords,
  getAverageRate,
} from "@/lib/analytics";
import { computeCorrelations } from "@/lib/correlations";
import type { LongTermPeriod } from "@/lib/long-term-stats";
import { resetPageCache } from "@/lib/page-cache";
import { calculateLongestStreak } from "@/lib/streaks";
import { computeTimePatternStats } from "@/lib/time-stats";
import { loadAnalyticsData, loadCachedAnalyticsData } from "./analytics-data";

const migrationsDir = fileURLToPath(new URL("../../../drizzle/", import.meta.url));

function applyMigrations(): void {
  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) db.$client.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
}

/** Fixed "now": Tuesday, 15 December 2026. */
const NOW = new Date(2026, 11, 15, 12);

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
      }))
    );
  }
}

interface SeededFixture {
  daily: Habit;
  quantitative: Habit;
  timed: Habit;
  weeklyThree: Habit;
  weeklyOnce: Habit;
  flexible: Habit;
  specific: Habit;
  negativeDaily: Habit;
  negativeSpecific: Habit;
  negativeFlexible: Habit;
  negativeWeeklyThree: Habit;
  negativeWeeklyOnce: Habit;
  quantitativeWeekly: Habit;
  archived: Habit;
}

async function seedFixture(): Promise<SeededFixture> {
  const rows: SeedCheckin[] = [];

  // A full leap year of consecutive completions: the all-time record.
  const daily = await addHabit({
    name: "Daily binary",
    type: "binary",
    schedule: { mode: "daily" },
    createdAt: new Date(2024, 0, 1, 9),
  });
  rows.push(...keyRange("2024-01-01", "2024-12-31").map((date) => ({ habitId: daily.id, date })));

  const quantitative = await addHabit({
    name: "Quantitative daily",
    type: "quantitative",
    targetValue: 8,
    schedule: { mode: "daily" },
    createdAt: new Date(2025, 0, 1, 9),
  });
  for (const [index, date] of keyRange("2025-01-01", "2026-12-15").entries()) {
    rows.push({ habitId: quantitative.id, date, value: index % 7 === 0 ? 7 : index % 5 === 0 ? 12 : 8 });
  }

  const timed = await addHabit({
    name: "Timed specific days",
    type: "timed",
    targetValue: 30,
    schedule: { mode: "specific_days", daysOfWeek: [1, 3, 5] },
    createdAt: new Date(2024, 5, 3, 9),
  });
  for (const [index, date] of keyRange("2024-06-03", "2026-12-15").entries()) {
    if (![1, 3, 5].includes(weekdayOf(date))) continue;
    if (date >= "2025-08-04" && date <= "2025-09-01") continue;
    rows.push({ habitId: timed.id, date, value: index % 9 === 0 ? 1799 : 1800 + (index % 3) * 600 });
  }

  const weeklyThree = await addHabit({
    name: "Weekly quota three",
    type: "binary",
    schedule: { mode: "weekly", timesPerWeek: 3 },
    createdAt: new Date(2024, 2, 4, 9),
  });
  let weekStart = "2024-03-04";
  let weekIndex = 0;
  while (weekStart <= "2026-12-14") {
    const counts = [3, 3, 2, 3, 1, 3, 3, 3, 0, 3, 3, 2];
    const count = weekIndex < counts.length ? counts[weekIndex] ?? 0 : 3;
    for (let day = 0; day < count; day++) {
      const date = addDaysKey(weekStart, day);
      if (date > "2026-12-15") break;
      rows.push({ habitId: weeklyThree.id, date });
    }
    weekStart = addDaysKey(weekStart, 7);
    weekIndex++;
  }

  // One check-in every week, including the current week: a run ending today.
  const weeklyOnce = await addHabit({
    name: "Weekly quota one until today",
    type: "binary",
    schedule: { mode: "weekly", timesPerWeek: 1 },
    createdAt: new Date(2026, 10, 1, 9),
  });
  for (const date of [
    "2026-11-02",
    "2026-11-09",
    "2026-11-16",
    "2026-11-23",
    "2026-11-30",
    "2026-12-07",
    "2026-12-14",
  ]) {
    rows.push({ habitId: weeklyOnce.id, date });
  }

  const flexible = await addHabit({
    name: "Flexible interval",
    type: "binary",
    schedule: { mode: "flexible", intervalDays: 3 },
    createdAt: new Date(2024, 1, 1, 9),
  });
  const flexibleCreatedKey = "2024-02-01";
  // A continuous multi-year run, then a gap, then a short run reaching today.
  for (const date of keyRange(flexibleCreatedKey, "2026-12-15")) {
    if (dayDiff(flexibleCreatedKey, date) % 3 !== 0) continue;
    const inHistoricalRun = date <= "2025-12-31";
    const inRecentRun = date >= "2026-11-01";
    if (inHistoricalRun || inRecentRun) rows.push({ habitId: flexible.id, date });
  }
  rows.push({ habitId: flexible.id, date: addDaysKey(flexibleCreatedKey, 1) });

  // Mon/Wed/Fri with whole Mondays missing inside a stretch: the run grouping
  // must break on the missing due day even though Wed→Fri are consecutive
  // completion rows. Also exercises `specific_days` with multi-year history.
  const specific = await addHabit({
    name: "Specific days with Monday holes",
    type: "binary",
    schedule: { mode: "specific_days", daysOfWeek: [1, 3, 5] },
    createdAt: new Date(2025, 0, 6, 9),
  });
  for (const date of keyRange("2025-01-06", "2026-12-15")) {
    if (![1, 3, 5].includes(weekdayOf(date))) continue;
    const mondayHole = weekdayOf(date) === 1 && date >= "2025-06-02" && date <= "2025-08-29";
    if (mondayHole) continue;
    rows.push({ habitId: specific.id, date });
  }

  const negativeDaily = await addHabit({
    name: "Negative daily",
    type: "negative",
    schedule: { mode: "daily" },
    createdAt: new Date(2024, 0, 1, 9),
  });
  for (const date of [
    "2024-03-15",
    "2024-09-10",
    "2025-03-10",
    "2025-09-05",
    "2026-03-01",
    "2026-06-15",
    "2026-12-01",
  ]) {
    rows.push({ habitId: negativeDaily.id, date });
  }

  const negativeSpecific = await addHabit({
    name: "Negative specific days",
    type: "negative",
    schedule: { mode: "specific_days", daysOfWeek: [2, 4] },
    createdAt: new Date(2025, 4, 1, 9),
  });
  const negativeSpecificDue = keyRange("2025-05-01", "2026-12-15").filter((date) =>
    [2, 4].includes(weekdayOf(date))
  );
  for (const index of [2, 20, 40, 60, 90, 120]) {
    const date = negativeSpecificDue[index];
    if (date) rows.push({ habitId: negativeSpecific.id, date });
  }
  rows.push({ habitId: negativeSpecific.id, date: "2025-05-05" });

  const negativeFlexible = await addHabit({
    name: "Negative flexible",
    type: "negative",
    schedule: { mode: "flexible", intervalDays: 3 },
    createdAt: new Date(2024, 6, 1, 9),
  });
  const negativeFlexibleCreatedKey = "2024-07-01";
  const negativeFlexibleDue = keyRange(negativeFlexibleCreatedKey, "2026-12-15").filter(
    (date) => dayDiff(negativeFlexibleCreatedKey, date) % 3 === 0
  );
  for (const index of [10, 50, 120, 200]) {
    const date = negativeFlexibleDue[index];
    if (date) rows.push({ habitId: negativeFlexible.id, date });
  }
  rows.push({ habitId: negativeFlexible.id, date: addDaysKey(negativeFlexibleCreatedKey, 2) });

  // Created mid-week: the partial creation week still counts once it has
  // `timesPerWeek` clean days.
  const negativeWeeklyThree = await addHabit({
    name: "Negative weekly three",
    type: "negative",
    schedule: { mode: "weekly", timesPerWeek: 3 },
    createdAt: new Date(2024, 0, 4, 9),
  });
  let negativeWeekStart = "2024-01-08";
  let negativeWeekIndex = 0;
  while (negativeWeekStart <= "2026-12-14") {
    const pattern = [0, 1, 5, 3, 4, 6, 2, 0, 5, 5, 1];
    const slipCount = pattern[negativeWeekIndex % pattern.length] ?? 0;
    for (let day = 0; day < slipCount; day++) {
      const date = addDaysKey(negativeWeekStart, day);
      if (date > "2026-12-15") break;
      rows.push({ habitId: negativeWeeklyThree.id, date });
    }
    negativeWeekStart = addDaysKey(negativeWeekStart, 7);
    negativeWeekIndex++;
  }

  // Quota one: a week is done unless every day has a slip. The seeded
  // full-slip weeks are far from today, so a clean run reaches the current
  // week and proves today's week is included.
  const negativeWeeklyOnce = await addHabit({
    name: "Negative weekly one",
    type: "negative",
    schedule: { mode: "weekly", timesPerWeek: 1 },
    createdAt: new Date(2025, 0, 6, 9),
  });
  for (const weekStartKey of [
    "2025-02-03",
    "2025-06-02",
    "2025-10-06",
    "2026-02-02",
    "2026-06-01",
  ]) {
    for (let day = 0; day < 7; day++) {
      rows.push({ habitId: negativeWeeklyOnce.id, date: addDaysKey(weekStartKey, day) });
    }
  }

  const quantitativeWeekly = await addHabit({
    name: "Quantitative weekly",
    type: "quantitative",
    targetValue: 5,
    schedule: { mode: "weekly", timesPerWeek: 2 },
    createdAt: new Date(2025, 2, 3, 9),
  });
  let quantitativeWeekStart = "2025-03-03";
  let quantitativeWeekIndex = 0;
  while (quantitativeWeekStart <= "2026-12-14") {
    const pattern = [2, 3, 1, 2, 2, 0, 2, 1, 2];
    const count = pattern[quantitativeWeekIndex % pattern.length] ?? 0;
    for (let day = 0; day < count; day++) {
      const date = addDaysKey(quantitativeWeekStart, day);
      if (date > "2026-12-15") break;
      rows.push({ habitId: quantitativeWeekly.id, date, value: quantitativeWeekIndex % 4 === 0 ? 4 : 5 });
    }
    quantitativeWeekStart = addDaysKey(quantitativeWeekStart, 7);
    quantitativeWeekIndex++;
  }

  // Archived history must stay out of analytics entirely.
  const archived = await addHabit({
    name: "Archived daily",
    type: "binary",
    schedule: { mode: "daily" },
    createdAt: new Date(2023, 0, 1, 9),
    archivedAt: new Date(2025, 11, 31, 9),
  });
  rows.push(...keyRange("2024-01-01", "2024-12-31").map((date) => ({ habitId: archived.id, date })));

  await seedCheckins(rows);

  return {
    daily,
    quantitative,
    timed,
    weeklyThree,
    weeklyOnce,
    flexible,
    specific,
    negativeDaily,
    negativeSpecific,
    negativeFlexible,
    negativeWeeklyThree,
    negativeWeeklyOnce,
    quantitativeWeekly,
    archived,
  };
}

interface OracleOptions {
  periodDays: number;
  habitId: number | null;
  trend: LongTermPeriod;
}

/**
 * The previous in-page implementation, kept as the pure-engine oracle:
 * everything is aggregated from raw rows with the existing pure modules.
 */
async function buildOracle(options: OracleOptions) {
  const allHabitRows = await db
    .select()
    .from(habits)
    .where(isNull(habits.archivedAt))
    .orderBy(asc(habits.id));
  const habitRows = options.habitId
    ? allHabitRows.filter((habit) => habit.id === options.habitId)
    : allHabitRows;

  const rowsByHabit = new Map<number, Checkin[]>();
  if (allHabitRows.length > 0) {
    const rows = await db
      .select()
      .from(checkins)
      .orderBy(asc(checkins.date));
    for (const row of rows) {
      const bucket = rowsByHabit.get(row.habitId);
      if (bucket) bucket.push(row);
      else rowsByHabit.set(row.habitId, [row]);
    }
  }

  const histories = habitRows.map((habit) =>
    buildHabitHistory(habit, rowsByHabit.get(habit.id) ?? [], NOW)
  );

  const today = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
  const from = addDays(today, -(options.periodDays - 1));
  const contributions = buildDayContributions(histories, from, today);
  const scheduledTotal = contributions.reduce((sum, day) => sum + day.scheduled, 0);

  const correlations = computeCorrelations(
    allHabitRows,
    Array.from(rowsByHabit.values()).flat(),
    { from: addDays(today, -89), to: today }
  );

  const patternFrom = format(addDays(today, -89), "yyyy-MM-dd");
  const todayKey = format(today, "yyyy-MM-dd");
  const patternRows = allHabitRows
    .filter((habit) => habit.type !== "negative")
    .flatMap((habit) => rowsByHabit.get(habit.id) ?? [])
    .filter((row) => row.date >= patternFrom && row.date <= todayKey);

  return {
    data: {
      daily: buildDailySeries(contributions),
      weekdays: buildWeekdaySeries(contributions),
      averageRate: getAverageRate(contributions),
      scheduledTotal,
      records: computeRecords(histories, from, today),
      year: buildYearCells(histories, addDays(today, -364), today),
    },
    habits: allHabitRows.map((habit) => ({ id: habit.id, name: habit.name })),
    hasScope: habitRows.length > 0,
    correlations,
    timePatterns: computeTimePatternStats(patternRows),
    longTerm: await getLongTermStats(options.trend, today),
  };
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

/**
 * Extracts ISO check-in dates that left SQLite. Drizzle selects arrive as raw
 * value arrays; aggregate rows (long-term months, longest streaks) carry no
 * check-in ISO date and are excluded.
 */
function rawCheckinDatesFrom(rows: unknown[]): string[] {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  const dates: string[] = [];
  for (const row of rows) {
    const values = Array.isArray(row)
      ? row
      : row !== null && typeof row === "object"
        ? Object.values(row)
        : [];
    for (const value of values) {
      if (typeof value === "string" && isoDate.test(value)) dates.push(value);
    }
  }
  return dates;
}

/** Independent oracle: the pure streak engine over the raw rows. */
async function pureLongestStreaks(): Promise<Map<number, number>> {
  const activeHabits = await db
    .select()
    .from(habits)
    .where(isNull(habits.archivedAt));
  const rows = await db.select().from(checkins);
  const rowsByHabit = new Map<number, Checkin[]>();
  for (const row of rows) {
    const bucket = rowsByHabit.get(row.habitId);
    if (bucket) bucket.push(row);
    else rowsByHabit.set(row.habitId, [row]);
  }

  const streaks = new Map<number, number>();
  for (const habit of activeHabits) {
    const history = buildHabitHistory(habit, rowsByHabit.get(habit.id) ?? [], NOW);
    streaks.set(
      habit.id,
      calculateLongestStreak(history.effective, history.schedule, habit.createdAt)
    );
  }
  return streaks;
}

beforeAll(applyMigrations);
beforeEach(async () => {
  await db.delete(checkins);
  await db.delete(habits);
});

describe("loadAnalyticsData SQLite integration", () => {
  it("computes every active habit's all-time longest streak in one SQLite aggregate pass", async () => {
    const fixture = await seedFixture();
    const expected = await pureLongestStreaks();

    const capture = captureDbRows();
    let actual: Awaited<ReturnType<typeof loadAnalyticsData>>;
    try {
      actual = await loadAnalyticsData({ periodDays: 30, habitId: null, today: NOW, trend: "12" });
    } finally {
      capture.stop();
    }

    // Database-boundary instrumentation: one aggregate row per active habit
    // arrives with a streak that was computed in SQLite. Raw chart rows and
    // habit rows never carry a `longestStreak` field.
    const aggregateRows = capture.rows.filter(
      (row): row is Record<string, unknown> =>
        typeof row === "object" &&
        row !== null &&
        !Array.isArray(row) &&
        typeof (row as Record<string, unknown>).habitId === "number" &&
        typeof (row as Record<string, unknown>).longestStreak === "number"
    );
    expect(aggregateRows).toHaveLength(expected.size);

    const observed = Object.fromEntries(
      aggregateRows.map((row) => [String(row.habitId), Number(row.longestStreak)])
    );
    expect(observed).toEqual(
      Object.fromEntries(Array.from(expected, ([id, streak]) => [String(id), streak]))
    );

    // Worked example: a full leap year is still the record.
    expect(actual.data.records.longestStreak?.habitId).toBe(fixture.daily.id);
    expect(actual.data.records.longestStreak?.longestStreak).toBe(366);
  });

  it("matches the pure analytics modules for 7/30/90-day periods and habit filters", async () => {
    const fixture = await seedFixture();

    for (const periodDays of [7, 30, 90]) {
      for (const habitId of [null, fixture.daily.id, fixture.negativeWeeklyThree.id]) {
        const actual = await loadAnalyticsData({ periodDays, habitId, today: NOW, trend: "12" });
        const expected = await buildOracle({ periodDays, habitId, trend: "12" });
        expect(actual).toEqual(expected);
      }
    }
  });

  it("bounds raw check-in reads to the 365-day analytics window", async () => {
    await seedFixture();

    const capture = captureDbRows();
    let actual: Awaited<ReturnType<typeof loadAnalyticsData>>;
    try {
      actual = await loadAnalyticsData({ periodDays: 30, habitId: null, today: NOW, trend: "12" });
    } finally {
      capture.stop();
    }

    // Raw check-in rows may only leave SQLite inside the year heatmap window.
    // The first visible ISO week is read from its Monday (2025-12-15): weekly
    // quotas are earned per whole week, so a partial week would shift the
    // completion day.
    const rawCheckinDates = rawCheckinDatesFrom(capture.rows);
    expect(rawCheckinDates.length).toBeGreaterThan(0);
    expect(rawCheckinDates.sort()[0]).toBe("2025-12-15");

    // Bounding the reads must leave every visible analytics output unchanged.
    const expected = await buildOracle({ periodDays: 30, habitId: null, trend: "12" });
    expect(actual).toEqual(expected);
  });

  it("starts raw reads at the 365-day boundary when no habit is weekly", async () => {
    const daily = await addHabit({
      name: "Daily only",
      type: "binary",
      schedule: { mode: "daily" },
      createdAt: new Date(2024, 0, 1, 9),
    });
    await seedCheckins(
      keyRange("2024-01-01", "2026-12-15").map((date) => ({ habitId: daily.id, date }))
    );

    const capture = captureDbRows();
    let actual: Awaited<ReturnType<typeof loadAnalyticsData>>;
    try {
      actual = await loadAnalyticsData({ periodDays: 30, habitId: null, today: NOW, trend: "12" });
    } finally {
      capture.stop();
    }

    const rawCheckinDates = rawCheckinDatesFrom(capture.rows);
    expect(rawCheckinDates.length).toBeGreaterThan(0);
    expect(rawCheckinDates.sort()[0]).toBe("2025-12-16");
    expect(actual.hasScope).toBe(true);
  });

  it("matches the pure analytics modules for the 12/36/60-month trend windows", async () => {
    await seedFixture();

    for (const trend of ["12", "36", "60"] as const) {
      const actual = await loadAnalyticsData({ periodDays: 30, habitId: null, today: NOW, trend });
      const expected = await buildOracle({ periodDays: 30, habitId: null, trend });
      expect(actual.longTerm).toEqual(expected.longTerm);
      expect(actual).toEqual(expected);
    }
  });

  it("keeps each filtered record exact and hides archived habits", async () => {
    const fixture = await seedFixture();
    const activeHabitIds = [
      fixture.daily.id,
      fixture.quantitative.id,
      fixture.timed.id,
      fixture.weeklyThree.id,
      fixture.weeklyOnce.id,
      fixture.flexible.id,
      fixture.specific.id,
      fixture.negativeDaily.id,
      fixture.negativeSpecific.id,
      fixture.negativeFlexible.id,
      fixture.negativeWeeklyThree.id,
      fixture.negativeWeeklyOnce.id,
      fixture.quantitativeWeekly.id,
    ];

    for (const habitId of activeHabitIds) {
      const actual = await loadAnalyticsData({ periodDays: 30, habitId, today: NOW, trend: "12" });
      const expected = await buildOracle({ periodDays: 30, habitId, trend: "12" });
      expect(actual.data.records).toEqual(expected.data.records);
    }

    // A weekly-quota habit adds today's in-progress week to its run.
    const weekly = await loadAnalyticsData({
      periodDays: 30,
      habitId: fixture.weeklyOnce.id,
      today: NOW,
      trend: "12",
    });
    expect(weekly.data.records.longestStreak?.longestStreak).toBe(7);

    const archived = await loadAnalyticsData({
      periodDays: 30,
      habitId: fixture.archived.id,
      today: NOW,
      trend: "12",
    });
    expect(archived.hasScope).toBe(false);
  });
});

describe("loadCachedAnalyticsData freshness", () => {
  beforeEach(() => {
    resetPageCache();
  });

  it("reuses the cached read per filter for 60 seconds and then shows an external write", async () => {
    await seedFixture();

    const first = await loadCachedAnalyticsData({
      periodDays: 30,
      habitId: null,
      today: NOW,
      trend: "12",
    });
    expect(first.hasScope).toBe(true);
    const baselineHabitCount = first.habits.length;

    // External writer: no Server Action, so only the 60-second expiry applies.
    const [extra] = await db
      .insert(habits)
      .values({
        name: "External habit",
        type: "binary",
        schedule: { mode: "daily" },
        createdAt: NOW,
      })
      .returning();

    const cached = await loadCachedAnalyticsData({
      periodDays: 30,
      habitId: null,
      today: new Date(NOW.getTime() + 59_000),
      trend: "12",
    });
    expect(cached.habits).toHaveLength(baselineHabitCount);

    const refreshed = await loadCachedAnalyticsData({
      periodDays: 30,
      habitId: null,
      today: new Date(NOW.getTime() + 60_001),
      trend: "12",
    });
    expect(refreshed.habits.map((habit) => habit.id)).toContain(extra.id);
  });

  it("keeps a filtered view fresh after the 60-second window", async () => {
    const fixture = await seedFixture();
    const options = {
      periodDays: 30,
      habitId: fixture.daily.id,
      today: NOW,
      trend: "12" as const,
    };
    const rateOn = (
      result: Awaited<ReturnType<typeof loadCachedAnalyticsData>>,
      date: string
    ) => result.data.daily.find((point) => point.date === date)?.rate;

    const first = await loadCachedAnalyticsData(options);
    expect(rateOn(first, "2026-12-10")).toBe(0);

    await db.insert(checkins).values({
      habitId: fixture.daily.id,
      date: "2026-12-10",
      value: null,
    });

    const cached = await loadCachedAnalyticsData({
      ...options,
      today: new Date(NOW.getTime() + 59_000),
    });
    expect(rateOn(cached, "2026-12-10")).toBe(0);

    const refreshed = await loadCachedAnalyticsData({
      ...options,
      today: new Date(NOW.getTime() + 60_001),
    });
    expect(rateOn(refreshed, "2026-12-10")).toBe(1);
  });
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});