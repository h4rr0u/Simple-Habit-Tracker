import { describe, expect, it } from "vitest";

import { filterHabits } from "./habit-filter";

type Habit = {
  id: number;
  name: string;
  category: string | null;
  metadata: { pinned: boolean };
};

const habits: Habit[] = [
  { id: 1, name: "Morning Run", category: "Health", metadata: { pinned: true } },
  { id: 2, name: "Read a Book", category: "Learning", metadata: { pinned: false } },
  { id: 3, name: "Evening Run", category: "Health", metadata: { pinned: false } },
  { id: 4, name: "Plan the Week", category: null, metadata: { pinned: false } },
];

const ALL = "__all__";

describe("filterHabits", () => {
  it("matches a trimmed, case-insensitive substring in the habit name", () => {
    expect(filterHabits(habits, "  rUn  ", ALL, ALL)).toEqual([
      habits[0],
      habits[2],
    ]);
  });

  it("treats an empty or whitespace-only query as no search", () => {
    expect(filterHabits(habits, "", ALL, ALL)).toEqual(habits);
    expect(filterHabits(habits, "   \t\n  ", ALL, ALL)).toEqual(habits);
  });

  it("combines category and query filters with AND", () => {
    expect(filterHabits(habits, "run", "Health", ALL)).toEqual([habits[0], habits[2]]);
    expect(filterHabits(habits, "run", "Learning", ALL)).toEqual([]);
  });

  it("returns all query-matching habits for the ALL category sentinel", () => {
    expect(filterHabits(habits, "plan", ALL, ALL)).toEqual([habits[3]]);
  });

  it("returns a deterministic empty array when there are no matches", () => {
    expect(filterHabits(habits, "missing", ALL, ALL)).toEqual([]);
    expect(filterHabits(habits, "missing", ALL, ALL)).toEqual([]);
  });

  it("does not mutate the source array or habit objects and preserves source order", () => {
    const input = habits.map((habit) => ({
      ...habit,
      metadata: { ...habit.metadata },
    }));
    const originalArray = input.slice();
    const originalValues = input.map((habit) => ({
      ...habit,
      metadata: { ...habit.metadata },
    }));

    const result = filterHabits(input, "run", ALL, ALL);

    expect(input).toEqual(originalValues);
    expect(input).toEqual(originalArray);
    expect(result).toEqual([input[0], input[2]]);
  });
});
