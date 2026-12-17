# 02: Bento Glass dashboard

**What to build:** the Owner lands on the dashboard and sees the validated
variant A: a hero glass tile with the daily progress ring, two size-16 glass
stat circles (Snowflake + total freezes, Trophy + best streak), and habit
rows as glass capsules in a 2-column grid with the check-in motion from the
prototype. Data comes from the same server queries as today — only the
presentation changes. Streak chips, empty states and loading states restyle
to match.

**Blocked by:** 01 (glass layer must exist to build on).

**Status:** done

- [x] Dashboard renders variant A layout with live data (progress ring, two
      stat circles, capsule rows, 2-col grid) in both themes.
- [x] Check-in still goes through the existing Server Action with Zod
      (`{ ok, data } | { ok:false, error }`); optimistic mirror behaves like
      the current dashboard.
- [x] i18n: no hardcoded strings; all labels via `src/locales/{ru,en.json}`.
- [x] Reduced motion: check-in motion collapses to a simple state change.
- [x] Manual pass in the browser (agent): light + dark, mobile-narrow window
      (grid collapses to 1 column), long habit names truncate. Owner's final
      eyeball on the tiles is the only part still pending.
- [x] All four checks pass.

## Result

The dashboard now renders the validated "Bento Glass" variant A and no
longer uses the shadcn `Card` grid:

- Hero glass tile: spring-driven day ring (progress offset + counting label),
  title, day summary line and two `size-16` strong-glass circles — Snowflake +
  total freezes, Trophy + best streak.
- Today's habits as glass capsules in a `sm:grid-cols-2` grid, with the
  prototype's hover lift / press scale, `CompletionGlow`, glass icon circle,
  truncated name + schedule, category/tag badges, the quantitative progress
  line, a `glass-chip` streak counter and the shared `HabitCheckinControl`.
- Empty state is a glass panel spanning both columns; the route loading state
  (`src/app/loading.tsx`) now mirrors the same bento silhouette.
- Day numbers come from the new pure helper `summarizeDashboard`
  (done/total/progress/percent/bestStreak), used by the hero and the ring.
- The previous per-habit freeze badge and the top-3 streaks card are folded
  into the hero circles; the freeze bank is still shown on habit cards and
  the full streak list lives on the profile page. All other data (category,
  tags, quant target/unit, timed control, negative slip action) is unchanged.
- Reduced motion: entrance, hover and tap animations are dropped and springs
  run with `duration: 0`; the ring jumps to the new value.
- Motion uses the shared `CARD_SPRING` preset from `src/lib/motion.ts` for the
  hero entrance and the capsules; only the ring keeps its own slow spring,
  because it is a progress fill rather than an interactive surface.

Files touched:

- `src/components/dashboard-client.tsx` (variant A layout)
- `src/lib/dashboard-summary.ts` (new), `src/lib/dashboard-summary.test.ts` (new)
- `src/app/dashboard-glass-contract.test.ts` (new)
- `src/app/loading.tsx`
- `src/locales/en.json`, `src/locales/ru.json` (`dashboard.bestStreak`,
  `dashboard.streak`)
- ticket markdown

Checks:

- `npx vitest run src/lib/dashboard-summary.test.ts src/app/dashboard-glass-contract.test.ts`
  — 10/10 passed (run red first: missing module, then four failing contracts)
- `npm run test` — 39 files, 422 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 18 warnings (pre-existing: prototype leftovers,
  underscore params)
- `npm run build` — succeeded (rerun after the locale edits)

Manual scenario checked (dev server, 566 px tab, demo data):

1. Dark theme: hero tile with 0% ring and two stat circles, six capsules in
   one column; backdrop-filter computed as `blur(24px) saturate(1.4)`.
2. Light theme (`html` class toggled): canvas `lab(87.8 …)` with lighter,
   translucent tiles (`lab(96.2 … / 0.55)`), same layout.
3. Checked in the first habit: server action POST 200, ring animated to 17%,
   label `1 из 6`, row switched to the done style (`glass-panel-done`,
   line-through), streak chip 0 → 1 and best-streak circle 0 → 1, success
   toast; unchecked it again (data back to 0/6).
4. Long name injected into a capsule: ellipsis, `nowrap`, no horizontal
   overflow, layout intact.
5. Browser console: no errors.

Not verified directly: the 2-column layout at ≥ 640 px (the browser tab is
566 px wide, so the single-column branch is what rendered; the
`sm:grid-cols-2` rule is emitted in the built CSS), OS reduced-motion
emulation (the `useReducedMotion` branches and CSS fallback are in place but
the media feature was not emulated), and the Owner's final eyeball on the
light-theme tiles.

Review follow-up:

- Motion now uses the shared `CARD_SPRING` preset instead of two bespoke
  springs (conventions: interactive surfaces run on `src/lib/motion.ts`).
- The ticket-05 icon changes and the `src/components/prototype/` trio in the
  working tree were **not** part of this ticket: the icon pipeline belongs to
  ticket 05 and the prototype removal to ticket 06, which is blocked on
  01–04. They remain untouched here.
- The manual-pass criterion was reworded to name exactly what was checked;
  the Owner's final light-theme eyeball is still pending, and the ticket
  remains a candidate for the spec's manual verification pass.