"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import {
  INITIAL_SPLASH_PHASE,
  scheduleSplash,
  type SplashPhase,
} from "@/lib/splash-phase";

/**
 * PROTOTYPE (throwaway) — Apple-style liquid-glass launch splash.
 *
 * The app is mounted underneath but visually hidden: the overlay starts as a
 * solid dark pane (opaque, unblurred), so the user never sees a loaded app
 * behind the intro. Then:
 *
 *   0.00–0.70  glass tile springs up from the bottom of the dark pane
 *   0.70–1.25  liquid squash-and-stretch as the tile lands
 *   1.00–1.50  white check drops in and settles
 *   1.35–1.95  wordmark letters settle in
 *   2.15–2.35  intro content (tile + wordmark) dissolves first
 *   2.35–3.05  the veil drops and the pane turns into glass: it fades over a
 *              blur of the app, so the app is revealed as if WAKING INTO
 *              FOCUS — dark → blurred → sharp
 *
 * `glass-splash-veil` on <body> keeps the real app invisible while the intro
 * is up (no peeking); it is removed when the reveal starts, so the fading pane
 * always has the app underneath instead of an empty canvas.
 * Reduced motion: the splash is skipped in an effect (never on first render,
 * so server and client markup match).
 */

/** Spring used by the glass tile on its way up. */
const RISE_SPRING = {
  type: "spring",
  stiffness: 210,
  damping: 21,
  mass: 0.9,
} as const;

/** Liquid squash-and-stretch played once the tile lands. */
const WOBBLE = {
  scaleX: [1, 1.12, 0.96, 1.02, 1],
  scaleY: [1, 0.9, 1.05, 0.98, 1],
};

const WORDMARK = "Habit Tracker";
const LETTER_STEP = 0.05;
const LETTERS_BASE_DELAY = 1.35;

const PARTICLES = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2 + 0.4;
  const distance = 46 + (i % 3) * 10;
  return { angle, distance, size: 4 + (i % 3) * 2, delay: 0.72 + (i % 3) * 0.03 };
});

function Letter({ char, index }: { char: string; index: number }) {
  return (
    <motion.span
      className="inline-block whitespace-pre"
      initial={{ y: index % 2 === 0 ? 24 : -24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{
        delay: LETTERS_BASE_DELAY + index * LETTER_STEP,
        type: "spring",
        stiffness: 320,
        damping: 24,
      }}
    >
      {char}
    </motion.span>
  );
}

export function SplashScreen() {
  const reduceMotion = useReducedMotion();
  const [phase, setPhase] = useState<SplashPhase>(INITIAL_SPLASH_PHASE);

  useEffect(
    () => scheduleSplash(setPhase, { reducedMotion: Boolean(reduceMotion) }),
    [reduceMotion]
  );

  // Hide the real app from layout/accessibility while the intro is up. Dropping
  // the veil when the reveal starts keeps the app under the fading pane.
  useEffect(() => {
    if (reduceMotion) return;
    const hidden = phase === "intro" || phase === "content-exit";
    document.body.classList.toggle("glass-splash-veil", hidden);
    return () => document.body.classList.remove("glass-splash-veil");
  }, [phase, reduceMotion]);

  if (phase === "gone") return null;

  return (
    <div
      aria-hidden="true"
      className="glass-splash-veil-exempt pointer-events-none fixed inset-0 z-[100]"
    >
      {/* Dark pane: fully opaque at first, then fades over a blurred app to
          reveal it underneath ("waking into focus"). */}
      <AnimatePresence>
        <motion.div
          key="veil"
          className="absolute inset-0 glass-splash-bg"
          initial={{ opacity: 1 }}
          animate={phase === "reveal" ? { opacity: [1, 1, 0] } : { opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: 0.7,
            times: [0, 0.2, 1],
            ease: "easeInOut",
          }}
        />
      </AnimatePresence>

      {/* Drifting ambient light blobs, visible only while the pane is dark. */}
      {phase === "intro" && (
        <>
          <motion.span
            className="glass-splash-blob left-[12%] top-[18%]"
            animate={{ x: [0, 40, 0], y: [0, 30, 0] }}
            transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.span
            className="glass-splash-blob right-[14%] bottom-[16%]"
            animate={{ x: [0, -35, 0], y: [0, -25, 0] }}
            transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }}
          />
        </>
      )}

      {/* Intro content: tile + wordmark, dissolved before the pane reveals. */}
      <AnimatePresence>
        {phase === "intro" && (
          <motion.div
            key="content"
            className="absolute inset-0 grid place-items-center"
            exit={{ opacity: 0, scale: 0.94, filter: "blur(10px)" }}
            transition={{ duration: 0.3, ease: "easeIn" }}
          >
            <div className="relative flex flex-col items-center">
              <motion.div
                className="glass-splash-tile relative grid size-[92px] place-items-center"
                initial={{ y: "58vh" }}
                animate={{ y: 0, scaleX: WOBBLE.scaleX, scaleY: WOBBLE.scaleY }}
                transition={{
                  y: RISE_SPRING,
                  scaleX: { delay: 0.7, duration: 0.55, ease: "easeInOut" },
                  scaleY: { delay: 0.7, duration: 0.55, ease: "easeInOut" },
                }}
              >
                {PARTICLES.map((particle, i) => (
                  <motion.span
                    key={i}
                    className="absolute rounded-full"
                    style={{
                      width: particle.size,
                      height: particle.size,
                      left: `calc(50% - ${particle.size / 2}px)`,
                      top: `calc(50% - ${particle.size / 2}px)`,
                      background:
                        "color-mix(in oklch, var(--primary) 60%, transparent)",
                    }}
                    initial={{ x: 0, y: 0, opacity: 0.9 }}
                    animate={{
                      x: Math.round(Math.cos(particle.angle) * particle.distance),
                      y: Math.round(Math.sin(particle.angle) * particle.distance),
                      opacity: 0,
                    }}
                    transition={{
                      delay: particle.delay,
                      duration: 0.55,
                      ease: "easeOut",
                    }}
                  />
                ))}
                <motion.div
                  className="absolute inset-0 grid place-items-center text-foreground"
                  initial={{ y: "-210%", opacity: 0 }}
                  animate={{ y: ["-210%", "30%", "0%"], opacity: [0, 1, 1] }}
                  transition={{
                    delay: 1.0,
                    duration: 0.5,
                    times: [0, 0.6, 1],
                    ease: ["easeOut", "easeInOut"],
                  }}
                >
                  <Check className="size-11" strokeWidth={3} />
                </motion.div>
              </motion.div>
              <div className="mt-6 flex h-10 items-start text-[26px] font-semibold tracking-wide text-foreground">
                {WORDMARK.split("").map((char, i) => (
                  <Letter key={i} char={char} index={i} />
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
