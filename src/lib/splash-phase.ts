/**
 * Splash phase timeline, extracted so the boot sequence can be unit-tested
 * without a DOM or framer-motion.
 *
 *   0.00–2.15  intro: tile, check, wordmark settle in
 *   2.15–2.35  content-exit: the intro content dissolves first
 *   2.35–3.05  reveal: the pane drops the veil, blurs and fades into the app
 *   3.05+      gone: the splash unmounts
 *
 * The initial phase is always `intro`, on the server and on the client, so
 * reduced-motion detection can never cause a hydration mismatch.
 */

export type SplashPhase = "intro" | "content-exit" | "reveal" | "gone";

export const INITIAL_SPLASH_PHASE: SplashPhase = "intro";

/** When the intro content starts dissolving (ms). */
export const CONTENT_EXIT_AT = 2150;

/** When the pane starts its glass-reveal (ms). */
export const VEIL_REVEAL_AT = 2350;

/** Total lifetime of the overlay (ms). */
export const GONE_AT = 3050;

export type SplashOptions = {
  /** Skip the animation entirely: one tick to `gone`, no intermediate phases. */
  reducedMotion?: boolean;
};

/**
 * Schedules the phase transitions. Returns a cleanup that cancels them, so the
 * caller can use it directly as a `useEffect` cleanup.
 */
export function scheduleSplash(
  setPhase: (phase: SplashPhase) => void,
  { reducedMotion = false }: SplashOptions = {}
): () => void {
  if (reducedMotion) {
    const timer = setTimeout(() => setPhase("gone"), 0);
    return () => clearTimeout(timer);
  }

  const timers = [
    setTimeout(() => setPhase("content-exit"), CONTENT_EXIT_AT),
    setTimeout(() => setPhase("reveal"), VEIL_REVEAL_AT),
    setTimeout(() => setPhase("gone"), GONE_AT),
  ];

  return () => {
    for (const timer of timers) clearTimeout(timer);
  };
}