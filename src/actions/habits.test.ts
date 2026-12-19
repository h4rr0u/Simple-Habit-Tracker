import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Habit } from "@/db/schema";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/db/queries", () => ({
  archiveHabit: vi.fn(),
  claimReminderTap: vi.fn(),
  createHabit: vi.fn(),
  getHabitById: vi.fn(),
  incrementCheckin: vi.fn(),
  moveHabits: vi.fn(),
  syncAllFreezes: vi.fn(),
  syncHabitFreezes: vi.fn(),
  toggleCheckin: vi.fn(),
  updateHabit: vi.fn(),
  upsertCheckin: vi.fn(),
}));

import {
  claimReminderTap,
  createHabit,
  getHabitById,
  incrementCheckin,
  moveHabits,
  syncAllFreezes,
  syncHabitFreezes,
  toggleCheckin,
  updateHabit,
  upsertCheckin,
} from "@/db/queries";
import { cachedPageData, resetPageCache } from "@/lib/page-cache";
import {
  createHabitAction,
  incrementCheckinAction,
  incrementReminderCheckinAction,
  moveHabitsAction,
  syncFreezesAction,
  toggleCheckinAction,
  updateHabitAction,
} from "./habits";

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 1,
    name: "Pills",
    description: null,
    type: "quantitative",
    color: "#3b82f6",
    icon: null,
    schedule: { mode: "daily" },
    targetValue: 3,
    unit: "times",
    category: null,
    tags: [],
    positionX: 0,
    positionY: 0,
    freezeBank: 0,
    createdAt: new Date(2020, 0, 1),
    archivedAt: null,
    ...overrides,
  };
}

describe("incrementCheckinAction", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(incrementCheckin).mockResolvedValue(1);
  });

  it("starts an empty day at 1", async () => {
    vi.mocked(getHabitById).mockResolvedValue(makeHabit());

    const result = await incrementCheckinAction({ habitId: 1, date: "2026-11-13" });

    expect(result).toEqual({ ok: true, data: 1 });
    expect(incrementCheckin).toHaveBeenCalledWith(1, "2026-11-13", 3);
  });

  it("returns the atomically incremented value", async () => {
    vi.mocked(getHabitById).mockResolvedValue(makeHabit());
    vi.mocked(incrementCheckin).mockResolvedValue(2);

    const result = await incrementCheckinAction({ habitId: 1, date: "2026-11-13" });

    expect(result).toEqual({ ok: true, data: 2 });
    expect(incrementCheckin).toHaveBeenCalledWith(1, "2026-11-13", 3);
  });

  it("passes the target through so the query can cap the value", async () => {
    vi.mocked(getHabitById).mockResolvedValue(makeHabit());
    vi.mocked(incrementCheckin).mockResolvedValue(3);

    const result = await incrementCheckinAction({ habitId: 1, date: "2026-11-13" });

    expect(result).toEqual({ ok: true, data: 3 });
    expect(incrementCheckin).toHaveBeenCalledWith(1, "2026-11-13", 3);
  });

  it("rejects unknown habits", async () => {
    vi.mocked(getHabitById).mockResolvedValue(undefined);

    const result = await incrementCheckinAction({ habitId: 99, date: "2026-11-13" });

    expect(result.ok).toBe(false);
    expect(incrementCheckin).not.toHaveBeenCalled();
  });
});

describe("incrementReminderCheckinAction", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getHabitById).mockResolvedValue(makeHabit());
    vi.mocked(claimReminderTap).mockResolvedValue("claimed");
    vi.mocked(incrementCheckin).mockResolvedValue(2);
  });

  it("claims the reminder tap and increments the check-in", async () => {
    const result = await incrementReminderCheckinAction({
      habitId: 1,
      reminderId: 7,
      date: "2026-11-13",
    });

    expect(result).toEqual({ ok: true, data: 2 });
    expect(claimReminderTap).toHaveBeenCalledWith(7, 1, "2026-11-13");
    expect(incrementCheckin).toHaveBeenCalledWith(1, "2026-11-13", 3);
  });

  it("rejects a second tap on the same reminder", async () => {
    vi.mocked(claimReminderTap).mockResolvedValue("already-tapped");

    const result = await incrementReminderCheckinAction({
      habitId: 1,
      reminderId: 7,
      date: "2026-11-13",
    });

    expect(result).toEqual({ ok: false, error: "This reminder has already been used" });
    expect(incrementCheckin).not.toHaveBeenCalled();
  });

  it("rejects stale reminder buttons whose log row is gone", async () => {
    vi.mocked(claimReminderTap).mockResolvedValue("not-found");

    const result = await incrementReminderCheckinAction({
      habitId: 1,
      reminderId: 7,
      date: "2026-11-13",
    });

    expect(result).toEqual({ ok: false, error: "Reminder is stale" });
    expect(incrementCheckin).not.toHaveBeenCalled();
    expect(upsertCheckin).not.toHaveBeenCalled();
  });

  it("rejects habits that are not quantitative", async () => {
    vi.mocked(getHabitById).mockResolvedValue(makeHabit({ type: "binary", targetValue: null }));

    const result = await incrementReminderCheckinAction({
      habitId: 1,
      reminderId: 7,
      date: "2026-11-13",
    });

    expect(result.ok).toBe(false);
    expect(claimReminderTap).not.toHaveBeenCalled();
    expect(incrementCheckin).not.toHaveBeenCalled();
  });
});

describe("createHabitAction category and tags", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(createHabit).mockImplementation(async (data) =>
      makeHabit(data as Partial<Habit>)
    );
  });

  it("trims the category and splits, trims and de-duplicates tags", async () => {
    const result = await createHabitAction({
      name: "Water",
      schedule: { mode: "daily" },
      category: "  Health  ",
      tags: " sport, утро , sport, ",
    });

    expect(result.ok).toBe(true);
    expect(createHabit).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "Health",
        tags: ["sport", "утро"],
      })
    );
  });

  it("accepts an already-split tags array", async () => {
    const result = await createHabitAction({
      name: "Water",
      schedule: { mode: "daily" },
      tags: [" sport ", "вода"],
    });

    expect(result.ok).toBe(true);
    expect(createHabit).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["sport", "вода"] })
    );
  });

  it("rejects tags longer than 20 characters", async () => {
    const result = await createHabitAction({
      name: "Water",
      schedule: { mode: "daily" },
      tags: ["x".repeat(21)],
    });

    expect(result).toEqual({
      ok: false,
      error: "Each tag must be 20 characters or fewer",
    });
    expect(createHabit).not.toHaveBeenCalled();
  });
});

describe("updateHabitAction category and tags", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(updateHabit).mockResolvedValue(makeHabit({ category: "Health" }));
  });

  it("parses a comma-separated tags string on update", async () => {
    const result = await updateHabitAction({ id: 1, tags: " a, b " });

    expect(result.ok).toBe(true);
    expect(updateHabit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ tags: ["a", "b"] })
    );
  });

  it("clears the category when an empty string is sent", async () => {
    const result = await updateHabitAction({ id: 1, category: "  " });

    expect(result.ok).toBe(true);
    expect(updateHabit).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ category: null })
    );
  });
});

describe("moveHabitsAction", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(moveHabits).mockResolvedValue(undefined);
  });

  it("persists the canvas positions", async () => {
    const result = await moveHabitsAction([
      { id: "3", positionX: 0, positionY: 4 },
      { id: "1", positionX: 2, positionY: 0 },
    ]);

    expect(result).toEqual({ ok: true, data: true });
    expect(moveHabits).toHaveBeenCalledWith([
      { id: 3, positionX: 0, positionY: 4 },
      { id: 1, positionX: 2, positionY: 0 },
    ]);
  });

  it("rejects non-numeric ids", async () => {
    const result = await moveHabitsAction([
      { id: "two", positionX: 0, positionY: 0 },
    ]);

    expect(result.ok).toBe(false);
    expect(moveHabits).not.toHaveBeenCalled();
  });

  it("rejects duplicate ids", async () => {
    const result = await moveHabitsAction([
      { id: "1", positionX: 0, positionY: 0 },
      { id: "1", positionX: 1, positionY: 0 },
    ]);

    expect(result).toEqual({ ok: false, error: "Habit ids must be unique" });
    expect(moveHabits).not.toHaveBeenCalled();
  });

  it("rejects two habits in the same cell", async () => {
    const result = await moveHabitsAction([
      { id: "1", positionX: 0, positionY: 0 },
      { id: "2", positionX: 0, positionY: 0 },
    ]);

    expect(result).toEqual({ ok: false, error: "Habit cells must be unique" });
    expect(moveHabits).not.toHaveBeenCalled();
  });

  it("rejects columns outside the four-column canvas", async () => {
    const result = await moveHabitsAction([
      { id: "1", positionX: 4, positionY: 0 },
    ]);

    expect(result.ok).toBe(false);
    expect(moveHabits).not.toHaveBeenCalled();
  });

  it("rejects an empty list", async () => {
    const result = await moveHabitsAction([]);

    expect(result.ok).toBe(false);
    expect(moveHabits).not.toHaveBeenCalled();
  });
});

describe("profile and analytics cache invalidation", () => {
  /**
   * Seeds both page caches, runs the action, then reads again inside the
   * 60-second window: a second load means the action invalidated the cache.
   */
  async function loadsAround(action: () => Promise<unknown>) {
    const loadProfile = vi.fn().mockResolvedValue("profile");
    const loadAnalytics = vi.fn().mockResolvedValue("analytics");
    const read = async (now: number) => {
      await cachedPageData("profile", "probe", loadProfile, now);
      await cachedPageData("analytics", "probe", loadAnalytics, now);
    };

    await read(0);
    await action();
    await read(1_000);

    return {
      profile: loadProfile.mock.calls.length,
      analytics: loadAnalytics.mock.calls.length,
    };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    resetPageCache();
    vi.mocked(syncHabitFreezes).mockResolvedValue(0);
  });

  it("invalidates both pages after a habit is created", async () => {
    vi.mocked(createHabit).mockResolvedValue(makeHabit());

    const loads = await loadsAround(() =>
      createHabitAction({ name: "New habit", schedule: { mode: "daily" } })
    );

    expect(loads).toEqual({ profile: 2, analytics: 2 });
  });

  it("leaves both pages cached when the mutation throws", async () => {
    vi.mocked(createHabit).mockRejectedValue(new Error("database is locked"));

    const loads = await loadsAround(() =>
      createHabitAction({ name: "New habit", schedule: { mode: "daily" } })
    );

    expect(loads).toEqual({ profile: 1, analytics: 1 });
  });

  it("leaves both pages cached when validation fails", async () => {
    const loads = await loadsAround(() =>
      createHabitAction({ name: "", schedule: { mode: "daily" } })
    );

    expect(loads).toEqual({ profile: 1, analytics: 1 });
    expect(createHabit).not.toHaveBeenCalled();
  });

  it("invalidates both pages after a check-in is toggled", async () => {
    vi.mocked(getHabitById).mockResolvedValue(makeHabit({ type: "binary" }));
    vi.mocked(toggleCheckin).mockResolvedValue("checked");

    const loads = await loadsAround(() =>
      toggleCheckinAction({ habitId: 1, date: "2026-12-15" })
    );

    expect(loads).toEqual({ profile: 2, analytics: 2 });
  });

  it("invalidates both pages after freeze state is reconciled", async () => {
    vi.mocked(syncAllFreezes).mockResolvedValue(0);

    const loads = await loadsAround(() => syncFreezesAction());

    expect(loads).toEqual({ profile: 2, analytics: 2 });
  });
});
