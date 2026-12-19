import { addDays } from "date-fns";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { fromKey, toKey } from "@/lib/date-key";
import { targetUnits } from "@/lib/habit-target";
import type { ProfileLifetimeAggregate } from "@/lib/xp";
import type { Schedule } from "@/types/schedule";

import { db } from "./index";
import { checkins, type Habit } from "./schema";

/**
 * SQLite's `CAST(julianday(date) AS INTEGER)` for a local ISO day key. The
 * database does the same arithmetic in the aggregate queries below.
 */
const SQLITE_JULIAN_DAY_OFFSET = 2_440_587;

interface AggregateRow {
  completedCount?: number;
  longestStreak?: number;
}

interface SlipAggregateRow {
  slipCount?: number;
  minIdx?: number | null;
  maxIdx?: number | null;
  maxGap?: number | null;
}

interface DayScheduleSql {
  due: SQL;
  dueIndex: SQL;
  /** Due-day index used by the JS-side range calculation. */
  dueIndexForKey: (key: string) => number;
  isDueKey: (key: string) => boolean;
  /** First and last due indices in [createdKey, yesterdayKey]. */
  rangeIndices: (
    createdKey: string,
    yesterdayKey: string
  ) => { startIdx: number; endIdx: number } | null;
}

function keyParts(key: string): [number, number, number] {
  return key.split("-").map(Number) as [number, number, number];
}

function utcDayNumber(key: string): number {
  const [year, month, day] = keyParts(key);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000) + SQLITE_JULIAN_DAY_OFFSET;
}

function weekdayOfKey(key: string): number {
  const [year, month, day] = keyParts(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function weekOrdinalForKey(key: string): number {
  return Math.floor((utcDayNumber(key) - ((weekdayOfKey(key) + 6) % 7)) / 7);
}

function addDaysKey(key: string, amount: number): string {
  return toKey(addDays(fromKey(key), amount));
}

/** Monday-based week ordinal, matching {@link weekOrdinalForKey}. */
function weekOrdinalSql(dateExpr: SQLWrapper): SQL {
  const day = sql`CAST(julianday(${dateExpr}) AS INTEGER)`;
  const weekday = sql`CAST(strftime('%w', ${dateExpr}) AS INTEGER)`;
  return sql`CAST((${day} - ((${weekday} + 6) % 7)) / 7 AS INTEGER)`;
}

function targetSql(habit: Habit): SQL {
  const target = targetUnits(habit);
  if (target == null) return sql`1 = 1`;
  return sql`COALESCE(${checkins.value}, 0) >= ${target}`;
}

function toAggregate(row: AggregateRow | undefined): ProfileLifetimeAggregate {
  return {
    completedCount: Number(row?.completedCount ?? 0),
    longestStreak: Number(row?.longestStreak ?? 0),
  };
}

function zeroAggregate(): ProfileLifetimeAggregate {
  return { completedCount: 0, longestStreak: 0 };
}

function buildDaySchedule(
  habit: Habit,
  schedule: Schedule,
  createdKey: string
): DayScheduleSql | null {
  if (schedule.mode === "daily") {
    return {
      due: sql`1 = 1`,
      dueIndex: sql`CAST(julianday(${checkins.date}) AS INTEGER)`,
      dueIndexForKey: utcDayNumber,
      isDueKey: () => true,
      rangeIndices: (startKey, yesterdayKey) => ({
        startIdx: utcDayNumber(startKey),
        endIdx: utcDayNumber(yesterdayKey),
      }),
    };
  }

  if (schedule.mode === "flexible") {
    const interval = Number(schedule.intervalDays);
    if (!Number.isFinite(interval) || interval <= 0) return null;
    const createdDay = utcDayNumber(createdKey);
    const dayDiff = sql`(CAST(julianday(${checkins.date}) AS INTEGER) - ${createdDay})`;

    return {
      due: sql`(${dayDiff} % ${interval}) = 0`,
      dueIndex: sql`CAST(${dayDiff} / ${interval} AS INTEGER)`,
      dueIndexForKey: (key) => Math.trunc((utcDayNumber(key) - createdDay) / interval),
      isDueKey: (key) => (utcDayNumber(key) - createdDay) % interval === 0,
      rangeIndices: (_startKey, yesterdayKey) => {
        const diff = utcDayNumber(yesterdayKey) - createdDay;
        if (diff < 0) return null;
        return { startIdx: 0, endIdx: Math.floor(diff / interval) };
      },
    };
  }

  if (schedule.mode === "weekly") return null;

  const weekdays = new Set(
    (schedule.daysOfWeek ?? []).filter(
      (day) => Number.isInteger(day) && day >= 0 && day <= 6
    )
  );
  const orderedWeekdays = [1, 2, 3, 4, 5, 6, 0].filter((day) => weekdays.has(day));
  if (orderedWeekdays.length === 0) return null;

  const positionByWeekday = new Map(
    orderedWeekdays.map((weekday, index) => [weekday, index])
  );
  const weekdayExpr = sql`CAST(strftime('%w', ${checkins.date}) AS INTEGER)`;
  const positionExpr = sql`CASE ${weekdayExpr} ${sql.join(
    orderedWeekdays.map(
      (weekday) => sql`WHEN ${weekday} THEN ${positionByWeekday.get(weekday) ?? 0}`
    ),
    sql` `
  )} END`;
  const dueIndex = sql`(${weekOrdinalSql(checkins.date)} * ${orderedWeekdays.length} + (${positionExpr}))`;

  const dueIndexForKey = (key: string): number => {
    const position = positionByWeekday.get(weekdayOfKey(key));
    if (position == null) return Number.NaN;
    return weekOrdinalForKey(key) * orderedWeekdays.length + position;
  };

  return {
    due: sql`${weekdayExpr} IN (${sql.join(
      orderedWeekdays.map((weekday) => sql`${weekday}`),
      sql`, `
    )})`,
    dueIndex,
    dueIndexForKey,
    isDueKey: (key) => positionByWeekday.has(weekdayOfKey(key)),
    rangeIndices: (startKey, yesterdayKey) => {
      let startIdx: number | null = null;
      for (let offset = 0; offset < 7; offset++) {
        const key = addDaysKey(startKey, offset);
        if (key > yesterdayKey) break;
        if (positionByWeekday.has(weekdayOfKey(key))) {
          startIdx = dueIndexForKey(key);
          break;
        }
      }

      let endIdx: number | null = null;
      for (let offset = 0; offset < 7; offset++) {
        const key = addDaysKey(yesterdayKey, -offset);
        if (key < startKey) break;
        if (positionByWeekday.has(weekdayOfKey(key))) {
          endIdx = dueIndexForKey(key);
          break;
        }
      }

      if (startIdx == null || endIdx == null || endIdx < startIdx) return null;
      return { startIdx, endIdx };
    },
  };
}

function positiveDayAggregate(
  habit: Habit,
  day: DayScheduleSql,
  createdKey: string,
  todayKey: string
): ProfileLifetimeAggregate {
  const row = db.get<AggregateRow>(sql`
    WITH completions AS (
      SELECT DISTINCT ${day.dueIndex} AS idx
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} < ${todayKey}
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
      COALESCE((SELECT COUNT(*) FROM completions), 0) AS "completedCount",
      COALESCE((SELECT MAX(run_length) FROM runs), 0) AS "longestStreak"
  `);
  return toAggregate(row);
}

function positiveWeeklyAggregate(
  habit: Habit,
  quota: number,
  createdKey: string,
  todayKey: string
): ProfileLifetimeAggregate {
  if (quota <= 0) return zeroAggregate();

  const row = db.get<AggregateRow>(sql`
    WITH completions AS (
      SELECT DISTINCT ${checkins.date} AS date, ${weekOrdinalSql(checkins.date)} AS week
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} < ${todayKey}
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
      COALESCE((SELECT COUNT(*) FROM completions), 0) AS "completedCount",
      COALESCE((SELECT MAX(run_length) FROM runs), 0) AS "longestStreak"
  `);
  return toAggregate(row);
}

function negativeDayAggregate(
  habit: Habit,
  day: DayScheduleSql,
  createdKey: string,
  todayKey: string
): ProfileLifetimeAggregate {
  const bounds = day.rangeIndices(createdKey, addDaysKey(todayKey, -1));
  if (!bounds) return zeroAggregate();

  const dueCount = bounds.endIdx - bounds.startIdx + 1;
  if (dueCount <= 0) return zeroAggregate();

  const row = db.get<SlipAggregateRow>(sql`
    WITH slips AS (
      SELECT DISTINCT ${day.dueIndex} AS idx
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} < ${todayKey}
        AND ${day.due}
    ),
    ranked AS (
      SELECT idx, LAG(idx) OVER (ORDER BY idx) AS previous
      FROM slips
    )
    SELECT
      COUNT(*) AS "slipCount",
      MIN(idx) AS "minIdx",
      MAX(idx) AS "maxIdx",
      COALESCE(MAX(idx - previous - 1), 0) AS "maxGap"
    FROM ranked
  `);

  const slipCount = Number(row?.slipCount ?? 0);
  if (slipCount === 0) {
    return { completedCount: dueCount, longestStreak: dueCount };
  }

  const firstSlip = Number(row?.minIdx ?? bounds.startIdx);
  const lastSlip = Number(row?.maxIdx ?? bounds.endIdx);
  const maxGap = Number(row?.maxGap ?? 0);
  return {
    completedCount: Math.max(0, dueCount - slipCount),
    longestStreak: Math.max(
      firstSlip - bounds.startIdx,
      bounds.endIdx - lastSlip,
      maxGap
    ),
  };
}

function negativeWeeklyAggregate(
  habit: Habit,
  quota: number,
  createdKey: string,
  todayKey: string
): ProfileLifetimeAggregate {
  if (quota <= 0) return zeroAggregate();

  const firstWeek = weekOrdinalForKey(createdKey);
  const lastWeek = weekOrdinalForKey(todayKey) - 1;
  if (firstWeek > lastWeek) return zeroAggregate();

  const creationDay = weekdayOfKey(createdKey);
  const row = db.get<AggregateRow>(sql`
    WITH RECURSIVE weeks(w) AS (
      SELECT ${firstWeek}
      UNION ALL
      SELECT w + 1 FROM weeks WHERE w < ${lastWeek}
    ),
    slips AS (
      SELECT ${weekOrdinalSql(checkins.date)} AS week, COUNT(*) AS slip_count
      FROM ${checkins}
      WHERE ${checkins.habitId} = ${habit.id}
        AND ${checkins.date} >= ${createdKey}
        AND ${checkins.date} < ${todayKey}
      GROUP BY 1
    ),
    evaluated AS (
      SELECT
        weeks.w AS week,
        CASE
          WHEN weeks.w = ${firstWeek} THEN
            CASE
              WHEN ${creationDay} = 1 AND COALESCE(slips.slip_count, 0) = 0 THEN 1
              ELSE 0
            END
          ELSE
            CASE WHEN COALESCE(slips.slip_count, 0) < ${quota} THEN 1 ELSE 0 END
        END AS included
      FROM weeks
      LEFT JOIN slips ON slips.week = weeks.w
    ),
    included_weeks AS (
      SELECT week FROM evaluated WHERE included = 1
    ),
    grouped AS (
      SELECT week - ROW_NUMBER() OVER (ORDER BY week) AS grp
      FROM included_weeks
    ),
    runs AS (
      SELECT COUNT(*) AS run_length
      FROM grouped
      GROUP BY grp
    )
    SELECT
      COALESCE((SELECT COUNT(*) FROM included_weeks), 0) AS "completedCount",
      COALESCE((SELECT MAX(run_length) FROM runs), 0) AS "longestStreak"
  `);

  const aggregate = toAggregate(row);
  return {
    completedCount: aggregate.completedCount,
    // The pure engine only sees one completion unit per included week, so a
    // quota above one can never form a weekly "longest streak".
    longestStreak: quota === 1 ? aggregate.longestStreak : 0,
  };
}

/**
 * Computes each habit's exact lifetime completion count and longest streak in
 * SQLite. The returned values match the pure profile engine without returning
 * historical check-in rows to the app.
 */
export async function getProfileLifetimeAggregates(
  habits: Habit[],
  today: Date
): Promise<Map<number, ProfileLifetimeAggregate>> {
  const todayKey = toKey(today);
  const aggregates = new Map<number, ProfileLifetimeAggregate>();

  for (const habit of habits) {
    const createdKey = toKey(habit.createdAt);
    if (createdKey >= todayKey) {
      aggregates.set(habit.id, zeroAggregate());
      continue;
    }

    const schedule = habit.schedule as unknown as Schedule;
    let aggregate: ProfileLifetimeAggregate;

    if (schedule.mode === "weekly") {
      const quota = schedule.timesPerWeek ?? 0;
      aggregate =
        habit.type === "negative"
          ? negativeWeeklyAggregate(habit, quota, createdKey, todayKey)
          : positiveWeeklyAggregate(habit, quota, createdKey, todayKey);
    } else {
      const daySchedule = buildDaySchedule(habit, schedule, createdKey);
      if (!daySchedule) {
        aggregate = zeroAggregate();
      } else if (habit.type === "negative") {
        aggregate = negativeDayAggregate(habit, daySchedule, createdKey, todayKey);
      } else {
        aggregate = positiveDayAggregate(habit, daySchedule, createdKey, todayKey);
      }
    }

    aggregates.set(habit.id, aggregate);
  }

  return aggregates;
}