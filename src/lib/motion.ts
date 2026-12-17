import type { Transition } from "framer-motion";

/**
 * Shared motion presets for the app's micro-interactions.
 *
 * Keep animations quick and crisp: transform/opacity only, 150–300 ms for
 * transitions and a spring that settles without a long wobble. Every consumer
 * must gate animation behind `useReducedMotion()` (or the hydration-safe
 * variant in `src/lib/use-reduced-motion.ts`).
 */

/** Snappy spring for card hover/tap feedback (iOS-like, no visible bounce). */
export const CARD_SPRING: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 20,
};

/**
 * Spring for dialog panels (see `src/components/ui/dialog.tsx`).
 *
 * Slightly firmer than `CARD_SPRING`: a modal is a large surface, so a softer
 * spring would visibly wobble before it settles.
 */
export const DIALOG_SPRING: Transition = {
  type: "spring",
  stiffness: 340,
  damping: 30,
  mass: 0.8,
};

/** Short fade + rise used when a route's content enters. */
export const PAGE_TRANSITION: Transition = {
  duration: 0.25,
  ease: "easeOut",
};

/** Slow spring for the dashboard progress fill and its counting label. */
export const RING_SPRING = {
  type: "spring",
  stiffness: 120,
  damping: 24,
} as const;

/** Snappy pop for check-in icons and the checkbox tick. */
export const POP_SPRING: Transition = {
  type: "spring",
  stiffness: 480,
  damping: 22,
};

/** Splash tile rising from the bottom of the pane. */
export const SPLASH_RISE_SPRING: Transition = {
  type: "spring",
  stiffness: 210,
  damping: 21,
  mass: 0.9,
};

/** Wordmark letters settling in after the tile lands. */
export const SPLASH_LETTER_SPRING: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 24,
};

/** Pane fade that un-blurs the app as the splash hands over. */
export const SPLASH_REVEAL_TRANSITION: Transition = {
  duration: 0.7,
  times: [0, 0.2, 1],
  ease: "easeInOut",
};

/** Intro content dissolving before the reveal starts. */
export const SPLASH_CONTENT_EXIT_TRANSITION: Transition = {
  duration: 0.3,
  ease: "easeIn",
};

/** Backdrop fade for modal dialogs. */
export const DIALOG_OVERLAY_TRANSITION: Transition = {
  duration: 0.18,
  ease: "easeOut",
};

/** One-shot completion glow when a habit flips to done. */
export const GLOW_TRANSITION: Transition = {
  duration: 0.8,
  times: [0, 0.25, 1],
  ease: "easeOut",
};
