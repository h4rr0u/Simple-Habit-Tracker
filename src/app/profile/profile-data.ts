import { inArray } from "drizzle-orm";

import { db } from "@/db";
import { checkins } from "@/db/schema";
import {
  getFreezeHistories,
  listHabits,
} from "@/db/queries";
import {
  calculateProfileStats,
  type ProfileStats,
} from "@/lib/xp";

export async function loadProfileStats(now: Date): Promise<ProfileStats> {
  const habits = await listHabits({ includeArchived: true });
  const habitIds = habits.map((habit) => habit.id);
  const checkinRows = habitIds.length === 0
    ? []
    : await db.select().from(checkins).where(inArray(checkins.habitId, habitIds));
  const freezeHistories = await getFreezeHistories();

  return calculateProfileStats(habits, checkinRows, freezeHistories, now);
}
