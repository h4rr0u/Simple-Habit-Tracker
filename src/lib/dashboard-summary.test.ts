import { describe, expect, it } from "vitest";

import { summarizeDashboard } from "@/lib/dashboard-summary";

describe("summarizeDashboard", () => {
  it("returns zero progress and no best streak for an empty day", () => {
    expect(summarizeDashboard([], [])).toEqual({
      done: 0,
      total: 0,
      progress: 0,
      percent: 0,
      bestStreak: 0,
    });
  });

  it("computes done count, progress and rounded percent from today's items", () => {
    const items = [{ done: true }, { done: false }, { done: false }];

    expect(summarizeDashboard(items, [{ streak: 4 }])).toEqual({
      done: 1,
      total: 3,
      progress: 1 / 3,
      percent: 33,
      bestStreak: 4,
    });
  });

  it("takes the best streak from the first (highest) top streak entry", () => {
    expect(
      summarizeDashboard([{ done: true }], [{ streak: 12 }, { streak: 5 }])
        .bestStreak
    ).toBe(12);
  });

  it("reaches full progress when every item is done", () => {
    expect(
      summarizeDashboard([{ done: true }, { done: true }], [])
    ).toMatchObject({ done: 2, total: 2, progress: 1, percent: 100 });
  });
});
