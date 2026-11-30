import { format, startOfDay, startOfWeek } from "date-fns";

import type { Checkin, Habit } from "@/db/schema";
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

function key(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function dateFromKey(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function weekKey(value: string): string {
  return key(startOfWeek(dateFromKey(value), { weekStartsOn: 1 }));
}

function beforeToday(value: string, today: string): boolean {
  return value < today;
}

function effectiveCheckins(
  habit: Habit,
  rows: Checkin[],
  today: Date
): { dates: string[]; streakDates: string[] } {
  const todayKey = key(today);
  const createdKey = key(habit.createdAt);
  const schedule = habit.schedule as unknown as Schedule;
  if (habit.type === "negative") {
    const slips = new Set(rows.map((row) => row.date));
    const dueDates: string[] = [];
    for (let day = startOfDay(habit.createdAt); key(day) < todayKey; day = new Date(day.getTime() + 24 * 60 * 60 * 1000)) {
      const date = key(day);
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
        let week = dateFromKey(creationWeek);
        key(week) < currentWeek;
        week = new Date(week.getTime() + 7 * 24 * 60 * 60 * 1000)
      ) {
        const weekKeyValue = key(week);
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
        isHabitDueOn(schedule, dateFromKey(date), habit.createdAt)
    );

  if (schedule.mode !== "weekly") {
    const dates = [...new Set(valid)].sort();
    return { dates, streakDates: dates };
  }

  return { dates: valid, streakDates: valid };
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
  const todayKey = key(today);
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
        .filter((entry) => entry.date >= key(habit.createdAt) && entry.date <= todayKey)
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
