# Code conventions

> Moved from `AGENTS.md`. Original heading: `## Code conventions`.

- Mutations go through **Server Actions** with **Zod** validation and return
  `{ ok: true, data } | { ok: false, error }`.
- TypeScript: `camelCase` in code, `snake_case` in the database; avoid `any`.
- Dates use `date-fns`; day keys are ISO `YYYY-MM-DD` local to the user.
- Prefer Server Components. Add a client component only when interactivity
  requires it.
- Reuse existing pure logic (`src/lib/streaks.ts`, `src/lib/analytics.ts`,
  `src/lib/habit-target.ts`) instead of re-implementing streak, schedule or
  completion calculations.
- Habit categories/tags are stored on the `habits` row (`category`, `tags`).
  Category filtering on `/habits` is **client-side** over the already-loaded
  cards: derive unique categories from the list, keep the selected value in
  local state, and memoize the filtered array. Do not add a SQL filter unless
  the habit list grows large enough to paginate.
- Animation uses **framer-motion**. Interactive surfaces are `motion.*`
  elements driven by the presets in `src/lib/motion.ts` (150–300 ms,
  `transform`/`opacity` only, spring `stiffness: 300, damping: 20`). Every
  animated component calls `useReducedMotion()` and skips or zeroes the
  animation when it is `true`. Initial motion state must be identical on the
  server and the first client render: resolve reduced motion in effects, never
  in a `useState` initialiser. The glass entrance goes through
  `useGlassMotion()` (`src/lib/glass-motion.ts`); do not hand-roll springs in
  components. Cards may use `whileHover`/`whileTap` but must
  drop them while dnd-kit is dragging (`isDragging`). Completion feedback goes
  through `CompletionGlow`; dialogs animate with `AnimatePresence` in
  `src/components/ui/dialog.tsx`; route content fades in through
  `src/app/template.tsx`; Recharts animations are enabled only when motion is
  allowed. In `src/components/ui/dialog.tsx` the content/overlay must never set
  `pointerEvents` in their inline `style` while open — Radix locks
  `body { pointer-events: none }` for modal dialogs and spreads its own
  `pointerEvents: "auto"` *before* the element style, so an explicit key makes
  the whole dialog unclickable. Gate it on framer-motion's `useIsPresent()`
  instead (inside the panel/backdrop components, not `DialogContent`, which
  lives outside `AnimatePresence` and therefore always reads `true`).
- Do not change the database schema unless the task explicitly requires it.

## Internationalization

- All UI text lives in `src/locales/ru.json` and `src/locales/en.json`; never
  hardcode user-facing strings.
- The client language is stored in localStorage and exposed through
  `useLanguage()` (`src/components/language-provider.tsx`).
- English is the default (`DEFAULT_LANGUAGE` in `src/lib/ui-language.ts`) and is
  the only dictionary in the initial client bundle; Russian is fetched with a
  dynamic import on first selection. Keep both dictionaries key-identical.
- Server-rendered exports cannot read localStorage: pass `?lang=ru|en` and use
  `src/lib/report-i18n.ts`.

