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

**Status:** open

- [ ] `src/components/prototype/` directory removed; no references remain
      (`rg -n "prototype|GlassVariants|variant=" src` clean).
- [ ] Spring presets promoted to a single shared module; dashboard, splash,
      dialogs use them (no duplicated spring constants).
- [ ] Reduced-motion pass: every animated surface checked with OS setting on.
- [ ] Owner-verified manual pass of the full app (all pages, both themes,
      dialogs/selects/toasts) — sign-off for the whole spec's look.
- [ ] All four checks pass; `docs/feature-history.md` gains a liquid-glass
      entry; performance open question 2 answered (blur cost acceptable or
      fallbacks added) and the spec updated.

## Result

