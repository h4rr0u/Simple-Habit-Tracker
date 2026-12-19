import { addDays, startOfDay, startOfWeek } from "date-fns";

import type { Checkin, Habit } from "@/db/schema";
import { fromKey, toKey } from "@/lib/date-key";
import { isHabitDueOn, type Schedule } from "@/types/schedule";
import { buildCompletionCheckins } from "./habit-target";
import {
  calculateCurrentStreak,
  calculateLongestStreak,
  type FreezeHistory,
} from "./streaks";

export interface ProfileStats {
  totalXp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progressPercent: number;
  completedCount: number;
  currentBestStreak: number;
  longestBestStreak: number;
}

/** Lifetime per-habit counts computed without loading check-in history. */
export interface ProfileLifetimeAggregate {
  completedCount: number;
  longestStreak: number;
}

function weekKey(value: string): string {
  return toKey(startOfWeek(fromKey(value), { weekStartsOn: 1 }));
}

function beforeToday(value: string, today: string): boolean {
  return value < today;
}

export function effectiveCheckins(
  habit: Habit,
  rows: Checkin[],
  today: Date
): { dates: string[]; streakDates: string[] } {
  const todayKey = toKey(today);
  const createdKey = toKey(habit.createdAt);
  const schedule = habit.schedule as unknown as Schedule;
  if (habit.type === "negative") {
    const slips = new Set(rows.map((row) => row.date));
    const dueDates: string[] = [];
    for (let day = startOfDay(habit.createdAt); toKey(day) < todayKey; day = addDays(day, 1)) {
      const date = toKey(day);
      if (isHabitDueOn(schedule, day, habit.createdAt)) dueDates.push(date);
    }
    if (schedule.mode === "weekly") {
      const creationWeek = weekKey(createdKey);
      const currentWeek = weekKey(todayKey);
      const weeks = new Map<string, number>();
      for (const row of rows) {
        if (row.date < createdKey || row.date >= todayKey) continue;
        const week = weekKey(row.date);
        if (week >= creationWeek && week < currentWeek) {
          weeks.set(week, (weeks.get(week) ?? 0) + 1);
        }
      }
      const quota = schedule.timesPerWeek ?? 0;
      const dates: string[] = [];
      const creationDay = startOfDay(habit.createdAt).getDay();
      for (
        let week = fromKey(creationWeek);
        toKey(week) < currentWeek;
        week = addDays(week, 7)
      ) {
        const weekKeyValue = toKey(week);
        if (weekKeyValue === creationWeek && creationDay !== 1) continue;
        if (weekKeyValue === creationWeek && weeks.has(weekKeyValue)) continue;
        if ((weeks.get(weekKeyValue) ?? 0) < quota) dates.push(weekKeyValue);
      }
      return { dates, streakDates: dates };
    }
    const dates = dueDates.filter((date) => !slips.has(date));
    return { dates, streakDates: dates };
  }
  const completion = buildCompletionCheckins(habit, rows, today);
  const valid = completion
    .map((entry) => entry.date)
    .filter(
      (date) =>
        date >= createdKey &&
        beforeToday(date, todayKey) &&
        isHabitDueOn(schedule, fromKey(date), habit.createdAt)
    );

  // Both branches share the same contract: deduped, ascending day keys.
  const dates = [...new Set(valid)].sort();
  return { dates, streakDates: dates };
}

function levelForXp(totalXp: number): Pick<ProfileStats, "level" | "xpIntoLevel" | "xpForNextLevel" | "progressPercent"> {
  let level = 1;
  let remaining = totalXp;
  while (remaining >= 100 + 10 * Math.floor((level - 1) / 10)) {
    remaining -= 100 + 10 * Math.floor((level - 1) / 10);
    level++;
  }
  const xpForNextLevel = 100 + 10 * Math.floor((level - 1) / 10);
  return {
    level,
    xpIntoLevel: remaining,
    xpForNextLevel,
    progressPercent: Math.min(100, Math.max(0, (remaining / xpForNextLevel) * 100)),
  };
}

export function calculateProfileStats(
  habits: Habit[],
  checkins: Checkin[],
  freezeHistories: ReadonlyMap<number, FreezeHistory>,
  now: Date,
  totalXpOverride?: number
): ProfileStats {
  const today = startOfDay(now);
  const todayKey = toKey(today);
  let baseXp = 0;
  let completedCount = 0;
  let currentBestStreak = 0;
  let longestBestStreak = 0;

  for (const habit of habits) {
    const rows = checkins.filter((checkin) => checkin.habitId === habit.id);
    const effective = effectiveCheckins(habit, rows, today);
    const schedule = habit.schedule as unknown as Schedule;
    const completionRows = effective.streakDates.map((date) => ({ date, value: null }));
    const longest = calculateLongestStreak(completionRows, schedule, habit.createdAt);
    longestBestStreak = Math.max(longestBestStreak, longest);
    baseXp += effective.dates.length * 10;
    completedCount += effective.dates.length;
    if (habit.archivedAt == null) {
      const currentRows = buildCompletionCheckins(habit, rows, now)
        .filter((entry) => entry.date >= toKey(habit.createdAt) && entry.date <= todayKey)
        .map((entry) => ({ date: entry.date, value: entry.value }));
      currentBestStreak = Math.max(
        currentBestStreak,
        calculateCurrentStreak(
          currentRows,
          schedule,
          habit.freezeBank,
          now,
          habit.createdAt,
          typeof (freezeHistories as ReadonlyMap<number, FreezeHistory>).get === "function"
            ? (freezeHistories as ReadonlyMap<number, FreezeHistory>).get(habit.id)
            : (freezeHistories as unknown as Record<number, FreezeHistory | undefined>)[habit.id]
        ).streak
      );
    }
    if (habit.type !== "negative") {
      if (longest >= 7) baseXp += 50;
      if (longest >= 30) baseXp += 50;
      if (longest >= 100) baseXp += 50;
    }
  }

  const totalXp = totalXpOverride ?? baseXp;
  return {
    totalXp,
    ...levelForXp(totalXp),
    completedCount,
    currentBestStreak,
    longestBestStreak,
  };
}

/**
 * Build profile stats from pre-aggregated lifetime counts plus an already
 * computed best current streak. Mirrors {@link calculateProfileStats} XP,
 * completion and milestone rules exactly.
 */
export function calculateProfileStatsFromLifetime(
  habits: Habit[],
  aggregates: ReadonlyMap<number, ProfileLifetimeAggregate>,
  currentBestStreak: number,
  totalXpOverride?: number
): ProfileStats {
  let baseXp = 0;
  let completedCount = 0;
  let longestBestStreak = 0;

  for (const habit of habits) {
    const aggregate = aggregates.get(habit.id) ?? {
      completedCount: 0,
      longestStreak: 0,
    };
    completedCount += aggregate.completedCount;
    baseXp += aggregate.completedCount * 10;
    longestBestStreak = Math.max(longestBestStreak, aggregate.longestStreak);

    if (habit.type !== "negative") {
      if (aggregate.longestStreak >= 7) baseXp += 50;
      if (aggregate.longestStreak >= 30) baseXp += 50;
      if (aggregate.longestStreak >= 100) baseXp += 50;
    }
  }

  const totalXp = totalXpOverride ?? baseXp;
  return {
    totalXp,
    ...levelForXp(totalXp),
    completedCount,
    currentBestStreak,
    longestBestStreak,
  };
}
