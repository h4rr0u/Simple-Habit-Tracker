import { sql, type SQL } from "drizzle-orm";

import { toKey } from "@/lib/date-key";
import type { Schedule } from "@/types/schedule";

import { db } from "./index";
import {
  buildDaySchedule,
  targetSql,
  utcDayNumber,
  weekOrdinalForKey,
  weekOrdinalSql,
  type DayScheduleSql,
} from "./profile-aggregates";
import { checkins, type Habit } from "./schema";

/**
 * All-time longest-streak aggregates for the /analytics records block.
 *
 * The analytics engine counts completions over the whole history, including
 * today and the in-progress week. These queries return the same value as
 * `calculateLongestStreak` on the habit's effective completions, so charts can
 * stop loading years of raw rows without changing the record.
 *
 * One compound statement covers every habit: each habit becomes a subquery and
 * the runner concatenates them with `UNION ALL`, so the page pays a single
 * aggregation round-trip instead of one per habit.
 *
 * These queries deliberately mirror the shape of the profile aggregates in
 * `profile-aggregates.ts` with two semantic differences: the window ends at
 * `today` (not yesterday) and negative weekly quotas count distinct slipped
 * days. Keep the two in sync when changing either.
 */

interface StreakRow {
  habitId: number;
  longestStreak: number;
}

/** Wraps a `WITH … SELECT` body so it can sit inside a compound statement. */
function branch(body: SQL): SQL {
  return sql`SELECT * FROM (${body})`;
}

/** Longest run of consecutive completed due days (daily/specific/flexible). */
function positiveDayStreakQuery(habit: Habit, day: DayScheduleSql): SQL {
  return branch(sql`
    WITH completions AS (
      SELECT DISTINCT ${day.dueIndex} AS idx
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${targetSql(habit)}
        AND ${day.due}
    ),
    grouped AS (
      SELECT idx - ROW_NUMBER() OVER (ORDER BY idx) AS grp
      FROM completions
    ),
    runs AS (
      SELECT COUNT(*) AS run_length
      FROM grouped
      GROUP BY grp
    )
    SELECT
      ${habit.id} AS "habitId",
      COALESCE(MAX(run_length), 0) AS "longestStreak"
    FROM runs
  `);
}

/** Longest run of consecutive weeks that reached the weekly quota. */
function positiveWeeklyStreakQuery(habit: Habit, quota: number): SQL | null {
  if (quota <= 0) return null;

  return branch(sql`
    WITH completions AS (
      SELECT DISTINCT ${checkins.date} AS date, ${weekOrdinalSql(checkins.date)} AS week
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${targetSql(habit)}
    ),
    done AS (
      SELECT week
      FROM completions
      GROUP BY week
      HAVING COUNT(*) >= ${quota}
    ),
    grouped AS (
      SELECT week - ROW_NUMBER() OVER (ORDER BY week) AS grp
      FROM done
    ),
    runs AS (
      SELECT COUNT(*) AS run_length
      FROM grouped
      GROUP BY grp
    )
    SELECT
      ${habit.id} AS "habitId",
      COALESCE(MAX(run_length), 0) AS "longestStreak"
    FROM runs
  `);
}

/**
 * Longest run of consecutive clean due days for negative habits. Slips are
 * the raw rows; clean days are the due days between the creation day and
 * today.
 */
function negativeDayStreakQuery(
  habit: Habit,
  day: DayScheduleSql,
  createdKey: string,
  todayKey: string
): SQL | null {
  const bounds = day.rangeIndices(createdKey, todayKey);
  if (!bounds) return null;

  const dueCount = bounds.endIdx - bounds.startIdx + 1;
  if (dueCount <= 0) return null;

  const { startIdx, endIdx } = bounds;

  return branch(sql`
    WITH slips AS (
      SELECT DISTINCT ${day.dueIndex} AS idx
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} <= ${todayKey}
        AND ${day.due}
    ),
    ranked AS (
      SELECT idx, LAG(idx) OVER (ORDER BY idx) AS previous
      FROM slips
    )
    SELECT
      ${habit.id} AS "habitId",
      CASE
        WHEN (SELECT COUNT(*) FROM slips) = 0 THEN ${dueCount}
        ELSE MAX(
          COALESCE((SELECT MIN(idx) FROM slips), ${startIdx}) - ${startIdx},
          ${endIdx} - COALESCE((SELECT MAX(idx) FROM slips), ${endIdx}),
          COALESCE((SELECT MAX(idx - previous - 1) FROM ranked), 0)
        )
      END AS "longestStreak"
  `);
}

/**
 * Longest run of consecutive weeks with at least `quota` clean days for a
 * negative habit. The creation week and the in-progress week only count the
 * days inside [creation, today], matching the pure engine's capped clean-day
 * generation.
 */
function negativeWeeklyStreakQuery(
  habit: Habit,
  quota: number,
  createdKey: string,
  todayKey: string
): SQL | null {
  if (quota <= 0) return null;

  const firstWeek = weekOrdinalForKey(createdKey);
  const lastWeek = weekOrdinalForKey(todayKey);
  if (firstWeek > lastWeek) return null;

  const createdDay = utcDayNumber(createdKey);
  const todayDay = utcDayNumber(todayKey);

  return branch(sql`
    WITH RECURSIVE weeks(w) AS (
      SELECT ${firstWeek}
      UNION ALL
      SELECT w + 1 FROM weeks WHERE w < ${lastWeek}
    ),
    slips AS (
      SELECT ${weekOrdinalSql(checkins.date)} AS week, COUNT(DISTINCT ${checkins.date}) AS slip_count
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} <= ${todayKey}
      GROUP BY 1
    ),
    evaluated AS (
      SELECT
        weeks.w AS week,
        CASE
          WHEN (
            MIN(weeks.w * 7 + 6, ${todayDay}) - MAX(weeks.w * 7, ${createdDay}) + 1
          ) - COALESCE(slips.slip_count, 0) >= ${quota}
          THEN 1
          ELSE 0
        END AS done
      FROM weeks
      LEFT JOIN slips ON slips.week = weeks.w
    ),
    done_weeks AS (
      SELECT week FROM evaluated WHERE done = 1
    ),
    grouped AS (
      SELECT week - ROW_NUMBER() OVER (ORDER BY week) AS grp
      FROM done_weeks
    ),
    runs AS (
      SELECT COUNT(*) AS run_length
      FROM grouped
      GROUP BY grp
    )
    SELECT
      ${habit.id} AS "habitId",
      COALESCE(MAX(run_length), 0) AS "longestStreak"
    FROM runs
  `);
}

function streakQueryForHabit(habit: Habit, todayKey: string): SQL | null {
  const schedule = habit.schedule as unknown as Schedule;
  const createdKey = toKey(habit.createdAt);

  if (schedule.mode === "weekly") {
    const quota = schedule.timesPerWeek ?? 0;
    return habit.type === "negative"
      ? negativeWeeklyStreakQuery(habit, quota, createdKey, todayKey)
      : positiveWeeklyStreakQuery(habit, quota);
  }

  const day = buildDaySchedule(habit, schedule, createdKey);
  if (!day) return null;
  return habit.type === "negative"
    ? negativeDayStreakQuery(habit, day, createdKey, todayKey)
    : positiveDayStreakQuery(habit, day);
}

/** SQLite's compound-select limit is 500 branches; stay well below it. */
const BRANCHES_PER_STATEMENT = 200;

/**
 * Per-habit all-time longest streak for the given active habits, computed in
 * SQLite without returning any check-in rows.
 */
export async function getAnalyticsLongestStreaks(
  habits: Habit[],
  today: Date
): Promise<Map<number, number>> {
  const todayKey = toKey(today);
  const streaks = new Map<number, number>();
  const queries: SQL[] = [];

  for (const habit of habits) {
    const query = streakQueryForHabit(habit, todayKey);
    if (query) queries.push(query);
    else streaks.set(habit.id, 0);
  }

  for (let index = 0; index < queries.length; index += BRANCHES_PER_STATEMENT) {
    const chunk = queries.slice(index, index + BRANCHES_PER_STATEMENT);
    const rows = db.all<StreakRow>(sql.join(chunk, sql` UNION ALL `));
    for (const row of rows) {
      streaks.set(Number(row.habitId), Number(row.longestStreak ?? 0));
    }
  }

  return streaks;
}