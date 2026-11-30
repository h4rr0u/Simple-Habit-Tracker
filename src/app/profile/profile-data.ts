import { format } from "date-fns";

import { getCheckinsForRange, getFreezeHistories, listHabits } from "@/db/queries";
import type { Checkin } from "@/db/schema";
import { calculateProfileStats, type ProfileStats } from "@/lib/xp";

/**
 * Loads the persisted history of every habit, archived ones included, and
 * hands it to the pure {@link calculateProfileStats} engine.
 *
 * Read-only: it never settles freezes or writes check-ins, because opening the
 * profile page must not change the database.
 */
export async function loadProfileStats(now: Date): Promise<ProfileStats> {
  const habits = await listHabits({ includeArchived: true });
  const to = format(now, "yyyy-MM-dd");
  const perHabit = await Promise.all(
    habits.map((habit) =>
      getCheckinsForRange(habit.id, format(habit.createdAt, "yyyy-MM-dd"), to)
    )
  );
  const checkins: Checkin[] = perHabit.flat();
  const freezeHistories = await getFreezeHistories();

  return calculateProfileStats(habits, checkins, freezeHistories, now);
}
