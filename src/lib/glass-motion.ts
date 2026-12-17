"use client";

import type { Variants } from "framer-motion";

import { CARD_SPRING } from "@/lib/motion";
import { useHydrationSafeReducedMotion } from "@/lib/use-reduced-motion";

/**
 * Entrance variants shared by the glass surfaces (promoted from the validated
 * Bento Glass design).
 *
 * The hidden state is constant on purpose: the server cannot know the reduced
 * motion preference, so only the `show` transition is shortened to `duration:
 * 0`. This keeps the first client render identical to the server markup.
 */
export function useGlassMotion() {
  const { reducedMotion, hydrated } = useHydrationSafeReducedMotion();

  const item: Variants = {
    hidden: { opacity: 0, y: 16, scale: 0.98 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: reducedMotion ? { duration: 0 } : CARD_SPRING,
    },
  };

  return { item, reducedMotion, hydrated };
}
