import { startOfDay } from "date-fns";

import { HabitsPageClient } from "@/components/habits-page-client";
import { toKey } from "@/lib/date-key";
import { loadHabitCards } from "./habits-data";

/**
 * Habits management page: grid of interactive habit cards with streaks,
 * check-in controls and the create/edit dialog.
 */

export const dynamic = "force-dynamic";

export default async function HabitsPage() {
  const now = new Date();
  const today = toKey(startOfDay(now));
  const cards = await loadHabitCards(now);

  return <HabitsPageClient today={today} cards={cards} />;
}