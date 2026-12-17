import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INITIAL_SPLASH_PHASE, scheduleSplash, type SplashPhase } from "./splash-phase";

describe("scheduleSplash", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts in intro", () => {
    expect(INITIAL_SPLASH_PHASE).toBe("intro");
  });

  it("keeps the intro up until 2.15 s", () => {
    const phases: SplashPhase[] = [];
    scheduleSplash((phase) => phases.push(phase));

    vi.advanceTimersByTime(2149);
    expect(phases).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(phases).toEqual(["content-exit"]);
  });

  it("reveals at 2.35 s and is gone at 3.05 s", () => {
    const phases: SplashPhase[] = [];
    scheduleSplash((phase) => phases.push(phase));

    vi.advanceTimersByTime(2350);
    expect(phases).toEqual(["content-exit", "reveal"]);

    vi.advanceTimersByTime(700);
    expect(phases).toEqual(["content-exit", "reveal", "gone"]);
  });

  it("skips straight to gone under reduced motion", () => {
    const phases: SplashPhase[] = [];
    scheduleSplash((phase) => phases.push(phase), { reducedMotion: true });

    vi.advanceTimersByTime(0);
    expect(phases).toEqual(["gone"]);
  });

  it("cancels every pending transition", () => {
    const phases: SplashPhase[] = [];
    const cancel = scheduleSplash((phase) => phases.push(phase));

    cancel();
    vi.advanceTimersByTime(5000);
    expect(phases).toEqual([]);
  });
});