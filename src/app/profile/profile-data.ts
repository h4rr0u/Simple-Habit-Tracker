import { startOfDay } from "date-fns";

import { loadCurrentStreak } from "@/db/current-streak";
import { getProfileLifetimeAggregates } from "@/db/profile-aggregates";
import { getFreezeHistories, listHabits } from "@/db/queries";
import { toKey } from "@/lib/date-key";
import { cachedPageData } from "@/lib/page-cache";
import { calculateProfileStatsFromLifetime, type ProfileStats } from "@/lib/xp";

export async function loadProfileStats(now: Date): Promise<ProfileStats> {
  const today = startOfDay(now);
  const habits = await listHabits({ includeArchived: true });
  const freezeHistories = await getFreezeHistories();
  const aggregates = await getProfileLifetimeAggregates(habits, today);

  let currentBestStreak = 0;
  for (const habit of habits) {
    if (habit.archivedAt != null) continue;
    const { streak } = await loadCurrentStreak(
      habit,
      freezeHistories.get(habit.id),
      now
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
