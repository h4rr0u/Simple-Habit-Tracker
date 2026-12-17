"use client";

import { useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

export type HydrationSafeReducedMotion = {
  /** The real preference, always `false` until after hydration. */
  reducedMotion: boolean;
  /** False on the server and on the first client render. */
  hydrated: boolean;
};

/**
 * `useReducedMotion` that reports `false` until after hydration.
 *
 * The server cannot know the OS preference, so a component that branches its
 * first render on it renders different markup on the server and the client and
 * React reports a hydration mismatch. The liquid-glass spec makes reduced
 * motion an effect-time concern for the same reason (the splash starts in
 * `intro` on both sides); this hook applies the same rule to motion props.
 *
 * `hydrated` lets an entrance hold its hidden state for the first render and
 * only start then: under reduced motion the transition is `duration: 0`, so
 * the change is instant instead of a short animation.
 */
export function useHydrationSafeReducedMotion(): HydrationSafeReducedMotion {
  const prefersReducedMotion = useReducedMotion();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  return { reducedMotion: hydrated && Boolean(prefersReducedMotion), hydrated };
}