import { addDays, startOfDay, startOfWeek } from "date-fns";
import { and, asc, between, eq } from "drizzle-orm";

import { db } from "@/db";
import { checkins, type Checkin, type Habit } from "@/db/schema";
import { WEEK_STARTS_ON, fromKey, toKey } from "@/lib/date-key";
import {
  buildCompletionCheckins,
  buildCompletionCheckinsSince,
  type CompletionCheckin,
} from "@/lib/habit-target";
import {
  calculateCurrentStreak,
  calculateFreezeConsumption,
  type FreezeHistory,
} from "@/lib/streaks";
import type { Schedule } from "@/types/schedule";

/** Days of raw history fetched per backward walk step for day-based habits. */
export const CURRENT_STREAK_CHUNK_DAYS = 90;
/** Weeks of raw history fetched per backward walk step for weekly habits. */
export const CURRENT_STREAK_CHUNK_WEEKS = 13;

export type WindowCheckin = Pick<Checkin, "date" | "value">;

export interface CurrentStreakSnapshot {
  /** Exact current streak, computed by the pure streak engine. */
  streak: number;
  /** Today's stored row when the first window contains one. */
  todayCheckin: Pick<Checkin, "value"> | null;
}

function addDaysKey(key: string, amount: number): string {
  return toKey(addDays(fromKey(key), amount));
}

function completionRowsForWindow(
  habit: Habit,
  rows: WindowCheckin[],
  windowStart: string,
  now: Date,
  createdKey: string,
  todayKey: string
): CompletionCheckin[] {
  const completions =
    habit.type === "negative"
      ? buildCompletionCheckinsSince(
          habit,
          rows,
          fromKey(windowStart < createdKey ? createdKey : windowStart),
          now
        )
      : buildCompletionCheckins(habit, rows, now);

  return completions
    .filter((entry) => entry.date >= createdKey && entry.date <= todayKey)
    .map((entry) => ({ date: entry.date, value: entry.value }));
}

/**
 * Walks the current streak backwards in bounded chunks, fetching earlier raw
 * check-ins only until the first uncovered gap (or the habit's creation day).
 * The pure streak engine remains the source of truth for the result.
 *
 * Today's row is captured from the first chunk through a date-keyed map, so
 * callers that render today's check-in do not need a second read.
 */
export async function loadCurrentStreak(
  habit: Habit,
  history: FreezeHistory | undefined,
  now: Date
): Promise<CurrentStreakSnapshot> {
  const today = startOfDay(now);
  const todayKey = toKey(today);
  const createdKey = toKey(habit.createdAt);
  const schedule = habit.schedule as unknown as Schedule;
  const weekly = schedule.mode === "weekly";

  let windowStart = weekly
    ? toKey(
        addDays(
          startOfWeek(today, { weekStartsOn: WEEK_STARTS_ON }),
          -(CURRENT_STREAK_CHUNK_WEEKS - 1) * 7
        )
      )
    : toKey(addDays(today, -(CURRENT_STREAK_CHUNK_DAYS - 1)));
  if (windowStart < createdKey) windowStart = createdKey;

  let fetchFrom = windowStart;
  let fetchTo = todayKey;
  let todayCheckin: Pick<Checkin, "value"> | null = null;
  let capturedToday = false;
  const rows: WindowCheckin[] = [];

  for (;;) {
    const fetched = await db
      .select({ date: checkins.date, value: checkins.value })
      .from(checkins)
      .where(
        and(
          eq(checkins.habitId, habit.id),
          between(checkins.date, fetchFrom, fetchTo)
        )
      )
      .orderBy(asc(checkins.date));
    rows.push(...fetched);

    if (!capturedToday) {
      const byDate = new Map(fetched.map((row) => [row.date, row] as const));
      todayCheckin = byDate.get(todayKey) ?? null;
      capturedToday = true;
    }

    const completionRows = completionRowsForWindow(
      habit,
      rows,
      windowStart,
      now,
      createdKey,
      todayKey
    );
    const plan = calculateFreezeConsumption(
      completionRows,
      schedule,
      habit.freezeBank,
      now,
      habit.createdAt,
      history
    );

    if (plan.blockedUnit !== null || windowStart <= createdKey) {
      const streak = calculateCurrentStreak(
        completionRows,
        schedule,
        habit.freezeBank,
        now,
        habit.createdAt,
        history
      ).streak;
      return { streak, todayCheckin };
    }

    const stepBack = weekly
      ? CURRENT_STREAK_CHUNK_WEEKS * 7
      : CURRENT_STREAK_CHUNK_DAYS;
    const nextStart = addDaysKey(windowStart, -stepBack);
    fetchFrom = nextStart < createdKey ? createdKey : nextStart;
    fetchTo = addDaysKey(windowStart, -1);
    windowStart = fetchFrom;
  }
}