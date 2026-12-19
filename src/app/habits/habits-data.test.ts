import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { addDays, format, startOfDay } from "date-fns";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbPath = vi.hoisted(() => {
  const dir = (process.env.TEMP ?? process.env.TMP ?? ".").replace(/\\/g, "/");
  const file = `${dir}/habit-tracker-habits-test-${process.pid}-${Date.now()}.db`;
  process.env.DATABASE_URL = file;
  return file;
});

import { db } from "@/db";
import {
  checkins,
  habits,
  settings,
  type Checkin,
  type Habit,
  type NewHabit,
} from "@/db/schema";
import { buildCompletionCheckins, isHabitDueOnDate } from "@/lib/habit-target";
import { calculateCurrentStreak, type FreezeHistory } from "@/lib/streaks";
import type { Schedule } from "@/types/schedule";
import { loadHabitCards } from "./habits-data";

const migrationsDir = fileURLToPath(new URL("../../../drizzle/", import.meta.url));

function applyMigrations(): void {
  const files = readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) db.$client.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
}

function keyOf(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function keyRange(start: string, end: string): string[] {
  const keys: string[] = [];
  let current = start;
  while (current <= end) {
    keys.push(current);
    current = keyOf(addDays(new Date(`${current}T00:00:00`), 1));
  }
  return keys;
}

async function addHabit(data: NewHabit): Promise<Habit> {
  const [habit] = await db.insert(habits).values(data).returning();
  if (!habit) throw new Error(`Failed to seed habit: ${data.name}`);
  return habit;
}

const now = new Date(2026, 11, 19, 12);
const todayKey = keyOf(startOfDay(now));

async function seedFixture() {
  const dailyLong = await addHabit({
    name: "Daily run",
    type: "binary",
    schedule: { mode: "daily" },
    description: "D".repeat(600),
    createdAt: new Date(2025, 11, 20, 9),
    positionX: 0,
    positionY: 0,
  });

  const quantitative = await addHabit({
    name: "Water",
    type: "quantitative",
    targetValue: 8,
    unit: "glasses",
    schedule: { mode: "daily" },
    createdAt: new Date(2026, 11, 1, 9),
    freezeBank: 1,
    positionX: 1,
    positionY: 0,
  });

  const timed = await addHabit({
    name: "Gym",
    type: "timed",
    targetValue: 30,
    schedule: { mode: "specific_days", daysOfWeek: [1, 3, 5] },
    createdAt: new Date(2026, 10, 1, 9),
    positionX: 2,
    positionY: 0,
  });

  const negative = await addHabit({
    name: "No sugar",
    type: "negative",
    schedule: { mode: "daily" },
    createdAt: new Date(2026, 11, 10, 9),
    positionX: 3,
    positionY: 0,
  });

  const pending = await addHabit({
    name: "Pending today",
    type: "binary",
    schedule: { mode: "daily" },
    createdAt: new Date(2026, 11, 1, 9),
    positionX: 0,
    positionY: 1,
  });

  const archived = await addHabit({
    name: "Archived",
    type: "binary",
    schedule: { mode: "daily" },
    createdAt: new Date(2026, 0, 1, 9),
    archivedAt: new Date(2026, 5, 1),
    positionX: 1,
    positionY: 1,
  });

  // Weekly quota with a missed week past the first 90-day chunk: the walk must
  // fetch a second chunk to reach the gap and stop there.
  const weekly = await addHabit({
    name: "Studio",
    type: "binary",
    schedule: { mode: "weekly", timesPerWeek: 2 },
    createdAt: new Date(2026, 5, 1, 9),
    positionX: 2,
    positionY: 1,
  });

  // Negative habit with a slip past the first 90-day chunk; clean days since
  // then form the current streak.
  const negativeLong = await addHabit({
    name: "No soda",
    type: "negative",
    schedule: { mode: "daily" },
    createdAt: new Date(2026, 5, 1, 9),
    positionX: 3,
    positionY: 1,
  });

  const weeklyRows: { habitId: number; date: string; value: null }[] = [];
  for (
    let week = new Date(2026, 5, 1);
    week <= new Date(2026, 11, 14);
    week = addDays(week, 7)
  ) {
    if (keyOf(week) === "2026-08-17") continue;
    weeklyRows.push({ habitId: weekly.id, date: keyOf(week), value: null });
    weeklyRows.push({ habitId: weekly.id, date: keyOf(addDays(week, 1)), value: null });
  }

  await db.insert(checkins).values([
    ...keyRange("2025-12-20", todayKey).map((date) => ({
      habitId: dailyLong.id,
      date,
      value: null,
    })),
    ...keyRange("2026-12-01", todayKey)
      .filter((date) => date !== "2026-12-08")
      .map((date) => ({ habitId: quantitative.id, date, value: 8 })),
    ...keyRange("2026-11-02", todayKey)
      .filter((date) => [1, 3, 5].includes(new Date(`${date}T00:00:00`).getDay()))
      .map((date) => ({ habitId: timed.id, date, value: 1800 })),
    { habitId: negative.id, date: todayKey, value: null },
    ...keyRange("2026-12-01", "2026-12-18").map((date) => ({
      habitId: pending.id,
      date,
      value: null,
    })),
    ...keyRange("2026-01-01", "2026-05-31").map((date) => ({
      habitId: archived.id,
      date,
      value: null,
    })),
    ...weeklyRows,
    { habitId: negativeLong.id, date: "2026-08-15", value: null },
  ]);

  await db.insert(settings).values({
    key: "freezeState",
    value: { [quantitative.id]: { paid: ["2026-12-08"], blocked: [] } },
  });

  return {
    dailyLong,
    quantitative,
    timed,
    negative,
    pending,
    archived,
    weekly,
    negativeLong,
  };
}

/** Full rows exactly as the pre-trim loader read them. */
async function seedSnapshot() {
  return {
    habits: await db.select().from(habits).orderBy(habits.id),
    checkins: await db.select().from(checkins).orderBy(checkins.id),
    freezeState: await db.select().from(settings),
  };
}

function freezeHistoriesFrom(
  rows: Awaited<ReturnType<typeof seedSnapshot>>["freezeState"]
): Map<number, FreezeHistory> {
  const histories = new Map<number, FreezeHistory>();
  for (const row of rows) {
    if (row.key !== "freezeState") continue;
    for (const [id, entry] of Object.entries(
      row.value as Record<string, { paid: string[]; blocked: string[] }>
    )) {
      histories.set(Number(id), {
        paid: new Set(entry.paid),
        blocked: new Set(entry.blocked),
      });
    }
  }
  return histories;
}

/** Visible card data derived independently from every stored row. */
function expectedCards(
  allHabits: Habit[],
  allCheckins: Checkin[],
  histories: Map<number, FreezeHistory>
) {
  return allHabits
    .filter((habit) => habit.archivedAt == null)
    .map((habit) => {
      const history = allCheckins
        .filter((row) => row.habitId === habit.id)
        .sort((a, b) => a.date.localeCompare(b.date));
      const completion = buildCompletionCheckins(habit, history, now);
      const streak = calculateCurrentStreak(
        completion,
        habit.schedule as unknown as Schedule,
        habit.freezeBank,
        now,
        habit.createdAt,
        histories.get(habit.id)
      ).streak;
      const today = history.find((row) => row.date === todayKey);
      return {
        id: habit.id,
        streak,
        todayValue: today?.value ?? undefined,
        hasTodayCheckin: today != null,
        isDueToday: isHabitDueOnDate(habit, now),
      };
    });
}

let fixture: Awaited<ReturnType<typeof seedFixture>>;

beforeAll(applyMigrations);
beforeEach(async () => {
  await db.delete(checkins);
  await db.delete(habits);
  await db.delete(settings);
  fixture = await seedFixture();
});
afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-shm", "-wal"]) {
    rmSync(dbPath + suffix, { force: true });
  }
});

describe("loadHabitCards SQLite integration", () => {
  it("returns the same visible card data as the full-history engines", async () => {
    const snapshot = await seedSnapshot();
    const expected = expectedCards(
      snapshot.habits,
      snapshot.checkins,
      freezeHistoriesFrom(snapshot.freezeState)
    );

    const cards = await loadHabitCards(now);

    expect(
      cards.map((card) => ({
        id: card.habit.id,
        streak: card.streak,
        todayValue: card.todayCheckin?.value ?? undefined,
        hasTodayCheckin: card.todayCheckin != null,
        isDueToday: card.isDueToday,
      }))
    ).toEqual(expected);

    const byId = new Map(cards.map((card) => [card.habit.id, card]));
    expect(byId.get(fixture.dailyLong.id)?.streak).toBe(365);
    // The paid freeze on 2026-12-08 keeps the run going; it is not a completion.
    expect(byId.get(fixture.quantitative.id)?.streak).toBe(18);
    expect(byId.get(fixture.timed.id)?.isDueToday).toBe(false);
    expect(byId.get(fixture.negative.id)?.todayCheckin).toEqual({ value: null });
    expect(byId.get(fixture.pending.id)?.streak).toBe(18);
    expect(byId.get(fixture.pending.id)?.todayCheckin).toBeNull();
    // Gap week 2026-08-17 lies past the first 90-day chunk; 17 complete weeks
    // remain after it.
    expect(byId.get(fixture.weekly.id)?.streak).toBe(17);
    // One slip on 2026-08-15 past the first chunk; every clean day since counts.
    expect(byId.get(fixture.negativeLong.id)?.streak).toBe(126);
    expect(byId.has(fixture.archived.id)).toBe(false);
  });

  it("serializes only the habit and check-in fields a card renders or acts on", async () => {
    const snapshot = await seedSnapshot();
    const cards = await loadHabitCards(now);

    const habitKeys = [
      "category",
      "color",
      "freezeBank",
      "icon",
      "id",
      "name",
      "positionX",
      "positionY",
      "schedule",
      "tags",
      "targetValue",
      "type",
      "unit",
    ];
    for (const card of cards) {
      expect(Object.keys(card.habit).sort()).toEqual(habitKeys);
      if (card.todayCheckin) {
        expect(Object.keys(card.todayCheckin)).toEqual(["value"]);
      }
    }

    const serialized = JSON.stringify(cards);
    for (const omitted of ["description", "createdAt", "archivedAt", "note", "habitId"]) {
      expect(serialized).not.toContain(`"${omitted}"`);
    }

    // Same card count, pre-trim shape: full habit rows and full check-in rows.
    const activeHabits = snapshot.habits.filter((habit) => habit.archivedAt == null);
    const fullPayload = JSON.stringify(
      activeHabits.map((habit) => ({
        habit,
        streak: 0,
        todayCheckin:
          snapshot.checkins.find(
            (row) => row.habitId === habit.id && row.date === todayKey
          ) ?? null,
        isDueToday: false,
      }))
    );
    expect(serialized.length).toBeLessThan(fullPayload.length);
    expect(fullPayload.length - serialized.length).toBeGreaterThan(600);
  });
});