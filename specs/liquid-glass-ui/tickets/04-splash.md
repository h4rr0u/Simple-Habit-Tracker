# 04: Splash screen with tested phase machine

**What to build:** the app boots through the animated glass splash: opaque
themed pane → glass tile rises (~58vh spring), wobble at ~0.7 s, check drops
at ~1.0 s, wordmark from ~1.35 s (stagger 0.05) → reveal at ~2.35 s (pane
fades + un-blurs) → gone at ~3.05 s; content exits (blur 10 px, scale 0.94)
at ~2.15 s. The phase machine is extracted into a testable unit: phases
`intro → reveal → gone`, initial state always `"intro"` on server and client
(reduced motion handled in effects only), reduced-motion short-circuits to a
fast, calm reveal (no wobble/particles). The pane hides the app via
`visibility:hidden` on body children except the splash root.

**Blocked by:** 01 (uses the production glass primitives).

**Status:** open

- [x] Extracted phase machine unit-tested (colocated `*.test.ts`): transitions
      at the timeouts above; reduced-motion path skips wobble/particles and
      reaches `gone` faster; initial state is `"intro"` regardless of
      reduced-motion.
- [x] No hydration mismatch: server and client initial render identical
      (verified by build + a manual first-load check).
- [ ] Splash boot verified manually in both themes and with OS reduced-motion
      on and off.
- [ ] Decision recorded: splash on web cold load vs desktop-only (spec open
      question 1) — implemented accordingly.
- [ ] All four checks pass.

## Result

Review blockers S1/S2/S4 fixed ahead of ticket 04's full pass:

- Phase machine extracted to `src/lib/splash-phase.ts` (phases
  `intro → content-exit → reveal → gone`; timers 2150/2350/3050; initial phase
  always `intro`). `src/lib/splash-phase.test.ts` covers the boundaries,
  reduced motion (one tick to `gone`), and cleanup — 5/5 passing.
- S4: `CONTENT_EXIT_AT` is now used; the intro content exits at 2.15 s, the
  reveal starts at 2.35 s.
- S1: the body veil is removed when `phase === "reveal"` instead of `"gone"`,
  and `.glass-splash-bg` gained `backdrop-filter: blur(22px) saturate(1.4)`.
  Timeline sampled on a production start: veil + pane through 2.34 s, veil
  dropped at ~2.34 s while the pane stayed mounted and faded 1 → 0 until
  ~3.05 s — no frame with no pane over an empty canvas.
- S2: the first render depends only on `phase` (always `intro`); reduced
  motion is handled in effects (`scheduleSplash(..., { reducedMotion })`), so
  server and client markup match. No hydration console errors on reload.

Still open: manual reduced-motion run, light-theme boot check, and the
web-vs-desktop decision.

