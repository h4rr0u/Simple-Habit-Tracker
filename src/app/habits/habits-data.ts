import { loadCurrentStreak } from "@/db/current-streak";
import { getFreezeHistories, listHabits } from "@/db/queries";
import { type Checkin, type Habit } from "@/db/schema";
import { isHabitDueOnDate } from "@/lib/habit-target";
import type {
  HabitCardCheckin,
  HabitCardData,
  HabitCardHabit,
} from "@/types/habits";

/** Keeps only the habit columns a card renders or acts on. */
function toCardHabit(habit: Habit): HabitCardHabit {
  return {
    id: habit.id,
    name: habit.name,
    type: habit.type,
    color: habit.color,
    icon: habit.icon,
    schedule: habit.schedule,
    targetValue: habit.targetValue,
    unit: habit.unit,
    category: habit.category,
    tags: habit.tags,
    positionX: habit.positionX,
    positionY: habit.positionY,
    freezeBank: habit.freezeBank,
  };
}

function toCardCheckin(checkin: Pick<Checkin, "value">): HabitCardCheckin {
  return { value: checkin.value };
}

/**
 * Server data for the /habits grid: one card per active habit with its exact
 * current streak, today's check-in and whether it is due today.
 *
 * Cards carry only the fields they render or act on. The streak walk fetches
 * raw check-ins in bounded chunks and stops at the first uncovered gap, so the
 * page never loads a habit's whole history; today's row comes back from that
 * same walk through a date-keyed lookup.
 */
export async function loadHabitCards(now: Date): Promise<HabitCardData[]> {
  const allHabits = await listHabits({ includeArchived: false });
  const freezeHistories = await getFreezeHistories();

  const cards: HabitCardData[] = [];
  for (const habit of allHabits) {
    const { streak, todayCheckin } = await loadCurrentStreak(
      habit,
      freezeHistories.get(habit.id),
      now
    );
    cards.push({
      habit: toCardHabit(habit),
      streak,
      todayCheckin: todayCheckin ? toCardCheckin(todayCheckin) : null,
      isDueToday: isHabitDueOnDate(habit, now),
    });
  }
  return cards;
}