"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Launch splash shown once per full page load.
 *
 * Choreography (≈2 s of motion, then a layered dissolve: content melts in
 * 0.45 s, backdrop fades in 0.6 s):
 *   0.00–0.62  brand tile springs up from below the viewport
 *   0.62–1.17  jelly squash-and-stretch as the tile lands
 *   1.00–1.50  white check drops in, overshoots past the bottom
 *              border and settles back into the centre
 *   1.15–2.05  "Habit Tracker" letters settle in below the tile
 *   2.15–2.75  content blurs/scales away first, backdrop fades out,
 *              revealing the app underneath
 *
 * Reduced motion: the splash is skipped entirely and the interface
 * appears immediately.
 */

/** When the overlay starts dissolving (ms). */
const EXIT_AT = 2150;

/** Spring used by the tile on its way up from the bottom of the window. */
const RISE_SPRING = {
  type: "spring",
  stiffness: 230,
  damping: 22,
  mass: 0.9,
} as const;

/** Jelly squash-and-stretch played once the tile lands (per-axis keyframes). */
const WOBBLE = {
  scaleX: [1, 1.14, 0.96, 1.02, 1],
  scaleY: [1, 0.88, 1.05, 0.98, 1],
};

/** The word under the tile, one staggered span per character. */
const WORDMARK = "Habit Tracker";

/** First letter enters from the bottom, the next from the top, and so on. */
const LETTER_STEP = 0.05;
const LETTERS_BASE_DELAY = 1.15;

/** Burst particles: angle around the tile and flight distance in px. */
const PARTICLES = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + 0.3;
  const distance = 52 + (i % 4) * 12;
  return { angle, distance, size: 4 + (i % 3) * 2, delay: 0.62 + (i % 4) * 0.03 };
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
  const [done, setDone] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = setTimeout(() => setDone(true), EXIT_AT);
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  if (reduceMotion || gone) return null;

  return (
    <AnimatePresence onExitComplete={() => setGone(true)}>
      {!done && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[100] grid place-items-center bg-black"
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: "easeInOut" }}
        >
          <motion.div
            className="flex flex-col items-center"
            exit={{ opacity: 0, scale: 0.96, filter: "blur(6px)" }}
            transition={{ duration: 0.45, ease: "easeIn" }}
          >
            {/* Brand tile: springs up from the bottom edge, squashes on landing. */}
            <motion.div
              className="relative grid size-[88px] place-items-center rounded-3xl bg-primary shadow-[0_0_60px_-10px_var(--primary)]"
              initial={{ y: "58vh" }}
              animate={{ y: 0, scaleX: WOBBLE.scaleX, scaleY: WOBBLE.scaleY }}
              transition={{
                y: RISE_SPRING,
                scaleX: { delay: 0.62, duration: 0.55, ease: "easeInOut" },
                scaleY: { delay: 0.62, duration: 0.55, ease: "easeInOut" },
              }}
            >
              {/* Burst of small particles flying outward on landing. */}
              {PARTICLES.map((particle, i) => (
                <motion.span
                  key={i}
                  className="absolute rounded-full bg-primary"
                  style={{
                    width: particle.size,
                    height: particle.size,
                    left: `calc(50% - ${particle.size / 2}px)`,
                    top: `calc(50% - ${particle.size / 2}px)`,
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
              {/* White check drops in from above and settles in the centre. */}
              <motion.div
                className="absolute inset-0 grid place-items-center text-primary-foreground"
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
            {/* Wordmark: letters alternate bottom-up / top-down. */}
            <div className="mt-6 flex h-10 items-start text-[26px] font-semibold tracking-wide text-white">
              {WORDMARK.split("").map((char, i) => (
                <Letter key={i} char={char} index={i} />
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
