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

**Status:** done

- [x] Extracted phase machine unit-tested (colocated `*.test.ts`): transitions
      at the timeouts above; reduced-motion path skips wobble/particles and
      reaches `gone` faster; initial state is `"intro"` regardless of
      reduced-motion.
- [x] No hydration mismatch: server and client initial render identical
      (verified by build + a manual first-load check, both themes and with
      reduced motion emulated).
- [x] Splash boot verified manually in both themes and with OS reduced-motion
      on and off.
- [x] Decision recorded: splash on web cold load vs desktop-only (spec open
      question 1) — implemented accordingly.
- [x] All four checks pass.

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

## Final pass

Decision (spec open question 1): **the splash boots on web cold load as well
as in the desktop shell.** It has lived in the root layout since v1.4.0, so
web and desktop share one launch and there is no desktop-only gate. Recorded
in `spec.md`; no code change was needed.

Manual boot checks (dev server, production-like Next dev, browser timeline
sampled every ~60–150 ms):

- Dark theme: pane opaque through the intro, tile rises and lands
  (~0.5–0.9 s), wobble, check, wordmark; at ~2.8 s the veil class drops while
  the pane is still mounted (`opacity 1`), the pane then fades
  `0.95 → 0.42 → 0.07 → 0` and the root unmounts at ~3.5 s after navigation
  (≈3.05 s of splash once hydration starts). No frame without a pane over the
  app.
- Light theme: identical timeline; canvas `lab(87.8 -0.96 -4.39)` (≈
  `oklch(0.895 0.012 255)`), tile `lab(97.4 / 0.6)` with `blur(20px)
  saturate(1.5)` and a white 85 % edge — glass reads lighter than the canvas.
- No console errors on reload in either theme.

Reduced motion (emulated by a temporary head script that reports
`(prefers-reduced-motion: reduce)` as matching — `layout.tsx` reverted after,
`git diff` clean): the splash root is absent before the first sample in both
themes (no tile, no blobs, no veil class), the dashboard is fully visible
immediately, and the framer-motion dev notice appears as documented.

Hydration bug found and fixed during that check: `dashboard-client.tsx` and
`habit-checkin-control.tsx` branched their `initial` motion state (and later
the entrance `transition`) on `useReducedMotion()`, so reduced-motion users
got the server's hidden style vs the client's final style and React logged a
hydration error (reproduced twice; not present without reduced motion). Fixed
with the same rule the splash already follows — reduced motion is an
effect-time concern:

- `src/lib/use-reduced-motion.ts` (new): `useHydrationSafeReducedMotion()`
  returns `{ reducedMotion, hydrated }`; the preference is `false` until after
  mount, so the first client render matches the server.
- `src/components/dashboard-client.tsx`: `initial` is now constant; the
  entrance starts when `hydrated` flips, and `duration: 0` makes it instant
  under reduced motion.
- `src/components/habit-checkin-control.tsx`: same treatment for the icon
  pop.
- `src/app/motion-hydration-contract.test.ts` (new): fails when an `initial`
  prop or the `hidden` state branches on reduced motion, or when a
  server-rendered motion component uses `useReducedMotion` directly (4/4 red
  first, then green).
- `src/app/dashboard-glass-contract.test.ts`: reduced-motion contract now
  names the new hook.

Files touched (this pass): `src/lib/use-reduced-motion.ts` (new),
`src/components/dashboard-client.tsx`,
`src/components/habit-checkin-control.tsx`,
`src/app/motion-hydration-contract.test.ts` (new),
`src/app/dashboard-glass-contract.test.ts`, ticket/spec markdown.

Checks (whole project, after the last edit):

- `npm run test` — 41 files, 434 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 18 pre-existing warnings
- `npm run build` — compiled successfully

Not verified: the desktop shell's own boot (not rebuilt here; the splash is
the same root-layout component, ticket 06 owns the final full-app owner
pass), and OS-level reduced motion was emulated via `matchMedia` rather than
by toggling the Windows setting.

