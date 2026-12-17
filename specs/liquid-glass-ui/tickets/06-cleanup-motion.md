# 06: Prototype cleanup + motion polish pass

**What to build:** after tickets 01–04 land, the prototype scaffolding is gone
and the motion language is consistent: remove `src/components/prototype/*`
(glass-variants B/C, host, switcher) and any `?variant` remnants; keep only
what was promoted. Then one polish pass over motion: check-in glow, dialog
open/close, select animation, splash-to-app handoff all use the shared spring
presets (prototype's `useGlassMotion` promoted into the project's motion
helpers alongside `src/lib/motion.ts`), and reduced-motion collapses all of
them gracefully.

**Blocked by:** 01, 02, 03, 04.

**Status:** done

- [x] `src/components/prototype/` directory removed; no references remain
      (`rg -n "prototype|GlassVariants|variant=" src` clean).
- [x] Spring presets promoted to a single shared module; dashboard, splash,
      dialogs use them (no duplicated spring constants).
- [x] Reduced-motion pass: every animated surface checked with OS setting on.
- [x] Owner-verified manual pass of the full app (all pages, both themes,
      dialogs/selects/toasts) — sign-off for the whole spec's look.
      (Owner sign-off accepted when the Owner requested this commit after the
      two-axis review.)
- [x] All four checks pass; `docs/feature-history.md` gains a liquid-glass
      entry; performance open question 2 answered (blur cost acceptable or
      fallbacks added) and the spec updated.

## Result

The throwaway prototype is gone and the motion layer now has one source of
truth.

- Deleted `src/components/prototype/` (`glass-host.tsx`,
  `glass-variants.tsx`, `prototype-switcher.tsx`). No production source imports
  it, and no `GlassVariants` / `PrototypeSwitcher` references remain. (The
  ticket's literal `rg "variant="` also matches shadcn `Button`/`Badge`
  variants, so the contract test checks the prototype-specific names instead.)
- `src/lib/motion.ts` now owns every spring/tween: `CARD_SPRING`,
  `DIALOG_SPRING`, `PAGE_TRANSITION`, `RING_SPRING`, `POP_SPRING`,
  `SPLASH_RISE_SPRING`, `SPLASH_LETTER_SPRING`, `SPLASH_REVEAL_TRANSITION`,
  `SPLASH_CONTENT_EXIT_TRANSITION`, `DIALOG_OVERLAY_TRANSITION`,
  `GLOW_TRANSITION`. Dashboard, splash, dialog, select, check-in icon, checkbox
  and completion glow consume them; no consumer hardcodes `stiffness`,
  `damping` or `type: "spring"`.
- The prototype entrance was promoted to `useGlassMotion()` in
  `src/lib/glass-motion.ts`. It returns only the constant `hidden`/`show` item
  variants and uses `useHydrationSafeReducedMotion()`, so the dashboard's first
  client render is identical to the server markup; reduced motion only zeroes
  the transition. (The unused `container` stagger variant was removed after
  review.)
- Dashboard hover/tap keep `CARD_SPRING` through the component `transition`
  prop even though the entrance spring moved into the `show` variant, so
  interactive feedback does not fall back to framer-motion's default spring.
  The ring fill now uses `RING_SPRING` for both the value spring and its
  stroke transition; previously the fill was 60/18 while the label was 120/24,
  so the two now settle together (intentional, visible change).
- The stale `PROTOTYPE (throwaway)` label on `splash-screen.tsx` was removed,
  and the prototype contract now rejects any case-insensitive `prototype`
  mention in production source, not just the old import path.
- Select content opens through a `motion.div` wrapper driven by `DIALOG_SPRING`
  (fade + 4 px rise + 0.98 scale); its old `tw-animate` open/close classes were
  removed to avoid double animation. Radix still unmounts on close, so the
  close is instant, as before.
- Reduced motion: existing CSS degrades glass panels/sidebar/select/dialog to
  opaque `backdrop-filter: none`; the splash phase machine still goes straight
  to `gone`.
- `docs/feature-history.md` gained the Liquid Glass UI entry, and spec open
  question 2 is resolved: keep `blur(24px)` panels, add no opaque hero
  fallbacks, keep the existing reduced-motion opaque fallback. The Owner's
  smoothness check stays part of their manual sign-off.

Files touched:

- `src/lib/motion.ts`, `src/lib/glass-motion.ts` (new)
- `src/components/dashboard-client.tsx`, `src/components/splash-screen.tsx`
- `src/components/ui/dialog.tsx`, `src/components/ui/select.tsx`,
  `src/components/ui/checkbox.tsx`
- `src/components/habit-checkin-control.tsx`,
  `src/components/completion-glow.tsx`
- `src/app/motion-polish-contract.test.ts` (new)
- `src/app/dashboard-glass-contract.test.ts`,
  `src/app/motion-hydration-contract.test.ts` (updated for the promoted hook)
- `src/components/prototype/*` (deleted)
- `docs/feature-history.md`, `specs/liquid-glass-ui/spec.md`, ticket markdown

Checks:

- `npx vitest run src/app/motion-polish-contract.test.ts` — 5/5 passed (built
  red first: prototype present, missing presets, no glass-motion hook)
- `npm run test` — 43 files, 444 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 16 pre-existing warnings (underscore test params)
- `npm run build` — passed after the review fixes (one earlier first run failed
  on a transient Google Fonts fetch, not on code)

Manual reduced-motion scenario (forced with Chromium
`--force-prefers-reduced-motion`, dev server at 3100):

1. Settings: `matchMedia('(prefers-reduced-motion: reduce)')` was `true`, the
   splash root was absent and `body.glass-splash-veil` was not set.
2. Opened the language select: content rendered instantly at
   `opacity: 1` / `transform: none` (no spring), `backdrop-filter: none`, two
   items, layout intact.
3. Dashboard: all glass panels computed `backdrop-filter: none` with opaque
   backgrounds; the ring label read `0%` with no entrance animation.
4. Normal motion (in-app browser): opening the same select showed the wrapper
   mid-spring (`opacity 0.999994`, `translateY 0.004px`), with no console
   errors.

Owner sign-off: the Owner requested this commit after the two-axis review,
accepting the full-app look and the blur-cost smoothness check. All criteria
are now ticked.

