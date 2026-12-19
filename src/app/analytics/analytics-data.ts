import { addDays, format, startOfDay } from "date-fns";
import { asc, inArray, isNull } from "drizzle-orm";

import { db } from "@/db";
import { getAnalyticsLongestStreaks } from "@/db/analytics-aggregates";
import { getLongTermStats } from "@/db/queries";
import { checkins, habits, type Checkin } from "@/db/schema";
import {
  buildDayContributions,
  buildDailySeries,
  buildHabitHistory,
  buildWeekdaySeries,
  buildYearCells,
  computeRecords,
  getAverageRate,
  type HabitHistory,
} from "@/lib/analytics";
import { computeCorrelations, type CorrelationResult } from "@/lib/correlations";
import type { LongTermPeriod, LongTermStats } from "@/lib/long-term-stats";
import { computeTimePatternStats, type TimePatternStats } from "@/lib/time-stats";
import type { AnalyticsData, HabitSummary } from "@/types/analytics";

/**
 * Server-side data loader for the /analytics page.
 *
 * Kept out of the page component so the full read path can be exercised by
 * SQLite integration tests. `today` pins the analysed windows (and windowed
 * negative-habit completion generation) to one local day instead of the real
 * clock.
 */
export interface AnalyticsLoadOptions {
  /** Selected period length in days (7, 30 or 90). */
  periodDays: number;
  /** Selected habit id, or `null` for all active habits. */
  habitId: number | null;
  /** Local day the page treats as "today". */
  today: Date;
  /** Long-term trend window stored in the URL. */
  trend: LongTermPeriod;
}

export interface AnalyticsPageData {
  data: AnalyticsData;
  /** All active habits, for the filter dropdown. */
  habits: HabitSummary[];
  /** False when there is nothing to chart (no habits, or the filter missed). */
  hasScope: boolean;
  correlations: CorrelationResult;
  /** Weekday/time-of-day patterns over the last 90 days. */
  timePatterns: TimePatternStats;
  /** Monthly completion trend over the selected multi-year window. */
  longTerm: LongTermStats;
}

/**
 * Loads and aggregates everything the page renders.
 * `listHabits` is intentionally NOT used here: this loader only needs raw
 * habits, and pages must stay free of the freeze-write path entirely.
 */
export async function loadAnalyticsData({
  periodDays,
  habitId,
  today: now,
  trend,
}: AnalyticsLoadOptions): Promise<AnalyticsPageData> {
  const today = startOfDay(now);
  const todayKey = format(today, "yyyy-MM-dd");

  // All active habits are loaded so the filter dropdown stays complete and
  // the correlation block always compares the full habit set; the selected
  // habit is then applied in memory (two reads: habits, then their check-ins).
  const allHabitRows = await db
    .select()
    .from(habits)
    .where(isNull(habits.archivedAt))
    .orderBy(asc(habits.id));
  const habitRows = habitId
    ? allHabitRows.filter((habit) => habit.id === habitId)
    : allHabitRows;

  const rowsByHabit = new Map<number, Checkin[]>();
  if (allHabitRows.length > 0) {
    const rows = await db
      .select()
      .from(checkins)
      .where(
        inArray(
          checkins.habitId,
          allHabitRows.map((habit) => habit.id)
        )
      )
      .orderBy(asc(checkins.date));
    for (const row of rows) {
      const bucket = rowsByHabit.get(row.habitId);
      if (bucket) bucket.push(row);
      else rowsByHabit.set(row.habitId, [row]);
    }
  }

  const histories: HabitHistory[] = habitRows.map((habit) =>
    buildHabitHistory(habit, rowsByHabit.get(habit.id) ?? [], today)
  );

  const from = addDays(today, -(periodDays - 1));

  const contributions = buildDayContributions(histories, from, today);
  const scheduledTotal = contributions.reduce(
    (sum, day) => sum + day.scheduled,
    0
  );

  // Correlations always look at the last 90 days across all active habits,
  // independent of the period/habit filters, and reuse the check-ins already
  // loaded for the charts.
  const correlations = computeCorrelations(
    allHabitRows,
    Array.from(rowsByHabit.values()).flat(),
    { from: addDays(today, -89), to: today }
  );

  // Time patterns also use a fixed 90-day window and, like correlations, ignore
  // the period/habit filters so the block stays stable while the user browses
  // habits. Negative habits are skipped: their rows record slips, not
  // completions.
  const patternFrom = format(addDays(today, -89), "yyyy-MM-dd");
  const patternRows = allHabitRows
    .filter((habit) => habit.type !== "negative")
    .flatMap((habit) => rowsByHabit.get(habit.id) ?? [])
    .filter((row) => row.date >= patternFrom && row.date <= todayKey);
  const timePatterns = computeTimePatternStats(patternRows);

  // One SQL query groups check-ins by habit-month; the selected window lives in
  // the URL so the client never filters years of points itself.
  const longTerm = await getLongTermStats(trend, today);

  // The all-time record comes from SQLite aggregates, so it stays exact when
  // the chart reads are bounded to their visible windows.
  const longestStreaks = await getAnalyticsLongestStreaks(habitRows, today);

  return {
    data: {
      daily: buildDailySeries(contributions),
      weekdays: buildWeekdaySeries(contributions),
      averageRate: getAverageRate(contributions),
      scheduledTotal,
      // Records stay global (across all habits) regardless of the filter.
      records: computeRecords(histories, from, today, longestStreaks),
      year: buildYearCells(histories, addDays(today, -364), today),
    },
    habits: allHabitRows.map((habit) => ({ id: habit.id, name: habit.name })),
    hasScope: habitRows.length > 0,
    correlations,
    timePatterns,
    longTerm,
  };
}