import type { Checkin, Habit } from "@/db/schema";

/**
 * Shared shapes for the /habits card grid.
 *
 * Cards receive only the fields they render or act on; edit dialogs still
 * receive the full habit row when opened.
 */

export type HabitCardHabit = Pick<
  Habit,
  | "id"
  | "name"
  | "type"
  | "color"
  | "icon"
  | "schedule"
  | "targetValue"
  | "unit"
  | "category"
  | "tags"
  | "positionX"
  | "positionY"
  | "freezeBank"
>;

/** Today's check-in as far as a card is concerned. */
export type HabitCardCheckin = Pick<Checkin, "value">;

/** Habit fields the check-in control and timer read or send to actions. */
export type HabitCheckinHabit = Pick<
  Habit,
  "id" | "name" | "type" | "targetValue" | "unit"
>;

export interface HabitCardData {
  habit: HabitCardHabit;
  streak: number;
  todayCheckin: HabitCardCheckin | null;
  isDueToday: boolean;
}