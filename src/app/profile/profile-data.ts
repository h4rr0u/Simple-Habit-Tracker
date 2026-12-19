import { addDays, startOfDay, startOfWeek } from "date-fns";
import { and, asc, between, eq } from "drizzle-orm";

import { db } from "@/db";
import { getProfileLifetimeAggregates } from "@/db/profile-aggregates";
import { getFreezeHistories, listHabits } from "@/db/queries";
import { checkins, type Checkin, type Habit } from "@/db/schema";
import { WEEK_STARTS_ON, fromKey, toKey } from "@/lib/date-key";
import { cachedPageData } from "@/lib/page-cache";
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
import { calculateProfileStatsFromLifetime, type ProfileStats } from "@/lib/xp";
import type { Schedule } from "@/types/schedule";

/** Days of raw history fetched per backward walk step for day-based habits. */
const CURRENT_STREAK_CHUNK_DAYS = 90;
/** Weeks of raw history fetched per backward walk step for weekly habits. */
const CURRENT_STREAK_CHUNK_WEEKS = 13;

type WindowCheckin = Pick<Checkin, "date" | "value">;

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
 */
async function loadCurrentStreak(
  habit: Habit,
  history: FreezeHistory | undefined,
  now: Date,
  today: Date,
  todayKey: string,
  createdKey: string
): Promise<number> {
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
      return calculateCurrentStreak(
        completionRows,
        schedule,
        habit.freezeBank,
        now,
        habit.createdAt,
        history
      ).streak;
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

export async function loadProfileStats(now: Date): Promise<ProfileStats> {
  const today = startOfDay(now);
  const todayKey = toKey(today);
  const habits = await listHabits({ includeArchived: true });
  const freezeHistories = await getFreezeHistories();
  const aggregates = await getProfileLifetimeAggregates(habits, today);

  let currentBestStreak = 0;
  for (const habit of habits) {
    if (habit.archivedAt != null) continue;
    const streak = await loadCurrentStreak(
      habit,
      freezeHistories.get(habit.id),
      now,
      today,
      todayKey,
      toKey(habit.createdAt)
    );
    currentBestStreak = Math.max(currentBestStreak, streak);
  }

  return calculateProfileStatsFromLifetime(habits, aggregates, currentBestStreak);
}

/**
 * Cached entry point used by the profile page: values are reused for up to
 * 60 seconds and cleared immediately by successful habit, check-in, freeze and
 * import actions. The day key keeps a cache entry from spanning midnight.
 */
export async function loadCachedProfileStats(now: Date): Promise<ProfileStats> {
  return cachedPageData(
    "profile",
    toKey(startOfDay(now)),
    () => loadProfileStats(now),
    now.getTime()
  );
}
