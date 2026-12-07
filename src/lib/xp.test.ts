import { describe, expect, it } from "vitest";

import type { Checkin, Habit } from "@/db/schema";
import type { FreezeHistory } from "./streaks";

const calculateProfileStats = await import("./xp")
  .then((module) => module.calculateProfileStats)
  .catch(() => () => ({
    totalXp: 0,
    level: 1,
    xpIntoLevel: 0,
    xpForNextLevel: 100,
    progressPercent: 0,
    completedCount: 0,
    currentBestStreak: 0,
    longestBestStreak: 0,
  }));

const effectiveCheckins = await import("./xp")
  .then((module) => module.effectiveCheckins)
  .catch(() => () => ({ dates: [], streakDates: [] }));

const NOW = new Date(2025, 10, 10, 12);
const CREATED = new Date(2025, 10, 1);

function habit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 1,
    name: "Test",
    description: null,
    type: "binary",
    color: "#3b82f6",
    icon: null,
    schedule: { mode: "daily" },
    targetValue: null,
    unit: null,
    category: null,
    tags: [],
    positionX: 0,
    positionY: 0,
    freezeBank: 0,
    createdAt: CREATED,
    archivedAt: null,
    ...overrides,
  };
}

function checkin(date: string, value: number | null = null, habitId = 1): Checkin {
  return {
    id: 1,
    habitId,
    date,
    value,
    note: null,
    createdAt: new Date(`${date}T12:00:00`),
  };
}

function stats(
  habits: Habit[],
  checkins: Checkin[] = [],
  histories: Record<number, FreezeHistory> = {},
  now = NOW,
  totalXp?: number
) {
  return calculateProfileStats(
    habits,
    checkins,
    new Map(Object.entries(histories).map(([id, history]) => [Number(id), history])),
    now,
    totalXp
  );
}

describe("calculateProfileStats", () => {
  it("returns the level-one zero state for an empty history", () => {
    expect(stats([])).toEqual({
      totalXp: 0,
      level: 1,
      xpIntoLevel: 0,
      xpForNextLevel: 100,
      progressPercent: 0,
      completedCount: 0,
      currentBestStreak: 0,
      longestBestStreak: 0,
    });
  });

  it("awards 10 XP and one completed unit for each successful positive habit-day", () => {
    const result = stats([habit()], [checkin("2025-11-02"), checkin("2025-11-03"), checkin("2025-11-04")]);
    expect(result.totalXp).toBe(30);
    expect(result.completedCount).toBe(3);
  });

  it("does not count quantitative or timed check-ins below target", () => {
    const quantitative = habit({ type: "quantitative", targetValue: 8 });
    const timed = habit({ id: 2, type: "timed", targetValue: 30 });
    const result = stats([quantitative, timed], [checkin("2025-11-02", 7), checkin("2025-11-02", 1799, 2)]);
    expect(result.totalXp).toBe(0);
    expect(result.completedCount).toBe(0);
  });

  it("counts quantitative and timed check-ins exactly at their target", () => {
    const quantitative = habit({ type: "quantitative", targetValue: 8 });
    const timed = habit({ id: 2, type: "timed", targetValue: 30 });
    const result = stats([quantitative, timed], [checkin("2025-11-02", 8), checkin("2025-11-02", 1800, 2)]);
    expect(result.totalXp).toBe(20);
    expect(result.completedCount).toBe(2);
  });

  it("awards at most 10 XP for a habit-day even when the target is greatly exceeded", () => {
    const h = habit({ type: "quantitative", targetValue: 8 });
    const result = stats([h], [checkin("2025-11-02", 800), checkin("2025-11-02", 1000)]);
    expect(result.totalXp).toBe(10);
    expect(result.completedCount).toBe(1);
  });

  it("adds one 50 XP bonus for each reached longest-streak threshold, at most 150", () => {
    const days = Array.from({ length: 105 }, (_, index) => {
      const date = new Date(2025, 0, 1 + index);
      return checkin(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
    });
    const result = stats([habit({ createdAt: new Date(2025, 0, 1) })], days, {}, new Date(2025, 5, 1));
    expect(result.totalXp).toBe(105 * 10 + 150);
    expect(result.longestBestStreak).toBe(105);
  });

  it("awards the longest-streak bonus exactly at seven, but not at six", () => {
    const run = (length: number) => Array.from({ length }, (_, index) => {
      const date = new Date(2025, 10, 1 + index);
      return checkin(`2025-11-${String(date.getDate()).padStart(2, "0")}`);
    });
    expect(stats([habit()], run(6)).totalXp).toBe(60);
    expect(stats([habit()], run(7)).totalXp).toBe(120);
  });

  it("awards negative daily XP only for completed scheduled days without slips", () => {
    const h = habit({ type: "negative" });
    const result = stats([h], [checkin("2025-11-03")], {}, new Date(2025, 10, 5, 12));
    expect(result.totalXp).toBe(30);
    expect(result.completedCount).toBe(3);
  });

  it("does not award a negative habit XP on a slip day", () => {
    const h = habit({ type: "negative" });
    const result = stats([h], [checkin("2025-11-09")], {}, new Date(2025, 10, 10, 12));
    expect(result.totalXp).toBe(80);
    expect(result.completedCount).toBe(8);
  });

  it("excludes the current unfinished day and future dates for negative habits", () => {
    const h = habit({ type: "negative" });
    const result = stats([h], [checkin("2025-11-11")], {}, new Date(2025, 10, 10, 12));
    expect(result.totalXp).toBe(90);
    expect(result.completedCount).toBe(9);
  });

  it("honors specific-day and creation-anchored flexible negative schedules", () => {
    const specific = habit({ type: "negative", schedule: { mode: "specific_days", daysOfWeek: [1, 3, 5] } });
    const flexible = habit({ id: 2, type: "negative", schedule: { mode: "flexible", intervalDays: 3 }, createdAt: new Date(2025, 10, 1) });
    const result = stats([specific, flexible], [], {}, new Date(2025, 10, 9, 12));
    // Nov 1-8: specific weekdays (Mon/Wed/Fri) and flexible days anchored Nov 1, 4, 7.
    expect(result.totalXp).toBe(60);
    expect(result.completedCount).toBe(6);
  });

  it("awards one negative weekly unit only for completed weeks below the slip quota", () => {
    const h = habit({ type: "negative", schedule: { mode: "weekly", timesPerWeek: 3 }, createdAt: new Date(2025, 9, 20) });
    const slips = [checkin("2025-10-21"), checkin("2025-10-22"), checkin("2025-10-29"), checkin("2025-11-03")];
    const result = stats([h], slips, {}, new Date(2025, 10, 5, 12));
    expect(result.totalXp).toBe(10);
    expect(result.completedCount).toBe(1);
  });

  it("awards no XP for a completed weekly negative week with exactly the slip quota", () => {
    const h = habit({ type: "negative", schedule: { mode: "weekly", timesPerWeek: 2 }, createdAt: new Date(2025, 10, 3) });
    const result = stats([h], [checkin("2025-11-03"), checkin("2025-11-05")], {}, new Date(2025, 10, 10, 12));
    expect(result.totalXp).toBe(0);
    expect(result.completedCount).toBe(0);
  });

  it("does not award XP for a current unfinished weekly negative week", () => {
    const h = habit({ type: "negative", schedule: { mode: "weekly", timesPerWeek: 2 }, createdAt: new Date(2025, 9, 20) });
    const result = stats([h], [], {}, new Date(2025, 10, 7, 12));
    expect(result.totalXp).toBe(20);
    expect(result.completedCount).toBe(2);
  });

  it("iterates every calendar day for a negative daily habit across a DST boundary", () => {
    const h = habit({ type: "negative", createdAt: new Date(2025, 9, 20) });
    const result = effectiveCheckins(h, [], new Date(2025, 10, 10, 12));
    // Oct 20 … Nov 9 inclusive: one entry per calendar day, no duplicates even
    // when the local day is 23 or 25 hours long.
    expect(result.dates).toHaveLength(21);
    expect(new Set(result.dates).size).toBe(21);
    expect(result.dates[0]).toBe("2025-10-20");
    expect(result.dates[result.dates.length - 1]).toBe("2025-11-09");
  });

  it("does not reward a weekly negative week that began before habit creation", () => {
    const h = habit({ type: "negative", schedule: { mode: "weekly", timesPerWeek: 2 }, createdAt: new Date(2025, 10, 5) });
    expect(stats([h], [], {}, new Date(2025, 10, 10, 12)).totalXp).toBe(0);
  });

  it("combines binary, quantitative, timed, and negative habit completion rules", () => {
    const habits = [
      habit({ id: 1 }),
      habit({ id: 2, type: "quantitative", targetValue: 5 }),
      habit({ id: 3, type: "timed", targetValue: 60 }),
      habit({ id: 4, type: "negative" }),
    ];
    const rows = [
      checkin("2025-11-02", null, 1),
      checkin("2025-11-02", 5, 2),
      checkin("2025-11-02", 59, 2),
      checkin("2025-11-02", 3600, 3),
      checkin("2025-11-02", null, 4),
    ];
    const result = stats(habits, rows, {}, new Date(2025, 10, 5, 12));
    expect(result.totalXp).toBe(60);
    expect(result.completedCount).toBe(6);
  });

  it("includes archived habits in lifetime totals but excludes them from the current best streak", () => {
    const active = habit({ id: 1 });
    const archived = habit({ id: 2, archivedAt: new Date(2025, 10, 8), createdAt: new Date(2025, 10, 1) });
    const rows = [
      ...["2025-11-06", "2025-11-07", "2025-11-08", "2025-11-09"].map((date, i) => ({ ...checkin(date, null, 1), id: i + 1 })),
      ...["2025-11-01", "2025-11-02", "2025-11-03"].map((date, i) => ({ ...checkin(date, null, 2), id: i + 10 })),
    ];
    const result = stats([active, archived], rows);
    expect(result.totalXp).toBe(70);
    expect(result.completedCount).toBe(7);
    expect(result.currentBestStreak).toBe(4);
    expect(result.longestBestStreak).toBe(4);
  });

  it("does not use freeze gaps to extend historical longest streak rewards", () => {
    const rows = [
      ...["2025-11-01", "2025-11-02", "2025-11-03", "2025-11-04", "2025-11-05", "2025-11-06"].map((date, i) => ({ ...checkin(date), id: i + 1 })),
      checkin("2025-11-08"),
    ];
    const result = stats([habit({ freezeBank: 1 })], rows, { 1: { paid: new Set(["2025-11-07"]) } });
    expect(result.longestBestStreak).toBe(6);
    expect(result.totalXp).toBe(70);
  });

  it.each([
    [99, 1, 99, 100],
    [100, 2, 0, 100],
    [109, 2, 9, 100],
  ])("calculates level-one boundaries for %i total XP", (totalXp, level, into, threshold) => {
    const result = calculateProfileStats([], [], new Map(), NOW, totalXp);
    expect(result.level).toBe(level);
    expect(result.xpIntoLevel).toBe(into);
    expect(result.xpForNextLevel).toBe(threshold);
  });

  it("sorts and dedupes weekly check-in dates like other schedule modes", () => {
    const weekly = habit({ schedule: { mode: "weekly", timesPerWeek: 3 } });
    const rows = [
      checkin("2025-11-05"),
      checkin("2025-11-02"),
      checkin("2025-11-05"),
      checkin("2025-11-03"),
    ];
    const result = effectiveCheckins(weekly, rows, NOW);
    expect(result.dates).toEqual(["2025-11-02", "2025-11-03", "2025-11-05"]);
    expect(result.streakDates).toEqual(result.dates);
  });

  it.each([
    [999, 10, 99, 100],
    [1000, 11, 0, 110],
    [1109, 11, 109, 110],
    [1110, 12, 0, 110],
  ])("uses increasing level thresholds at %i total XP", (totalXp, level, into, threshold) => {
    const result = calculateProfileStats([], [], new Map(), NOW, totalXp);
    expect(result.level).toBe(level);
    expect(result.xpIntoLevel).toBe(into);
    expect(result.xpForNextLevel).toBe(threshold);
    expect(result.progressPercent).toBeGreaterThanOrEqual(0);
    expect(result.progressPercent).toBeLessThanOrEqual(100);
  });
});
