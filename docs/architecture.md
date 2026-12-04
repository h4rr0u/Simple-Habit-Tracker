# Architecture

> Moved from `AGENTS.md`. Project overview, load-bearing patterns and the
> directory layout. See `docs/conventions.md` for coding rules.

## Original AGENTS.md preamble

Guidance for AI coding agents working on this repository. `CONTRIBUTING.md` is
the canonical contributor guide; this file summarizes the rules that matter
most for automated changes and records feature-level decisions.

## Project

Habit Tracker is a **local-first** Next.js 15 (App Router) app. It stores data
in SQLite (`better-sqlite3` + Drizzle) and ships an optional grammY Telegram
bot. Current version: **v1.1.0**. Historical code-audit
reports keep their original draft numbering and are not renamed — that numbering
was internal and does not describe the released version. Avoid adding heavy server-side
dependencies (Puppeteer, headless browsers, cloud services) unless there is no
lighter path.

## Architecture patterns introduced in v1.1.0

Four patterns are load-bearing for the release and must not be re-implemented
differently:

- **Free-form DnD grid** — `/habits` is a 4-column CSS-grid canvas. `positionX` /
  `positionY` on the habit row are the source of truth (no `sortOrder`); cards are
  pinned with `gridColumn` / `gridRow`, so empty cells persist. `@dnd-kit/core`
  only — never `@dnd-kit/sortable`. Geometry lives in `src/lib/habit-grid.ts`
  (`cellFromPoint`, `resolveHabitMove`), persistence in `moveHabitsAction`, which
  validates unique ids and unique cells inside one transaction.
- **Theming** — `next-themes` (`class` attribute, dark default) plus a
  `data-accent` attribute on `<html>` (blue, violet, emerald, orange, rose),
  applied pre-paint from `localStorage` by `src/lib/appearance.ts`. Every accent
  block declares the full token set in `globals.css`; components consume tokens,
  never hex. See the contrast tables below before changing any colour.
- **Analytics** — server-rendered `/analytics` with pure engines in
  `src/lib/*` (`correlations.ts`, `time-stats.ts`, `long-term-stats.ts`,
  `report.ts`). Reuse those engines; do not duplicate streak, schedule or
  completion math in components. Charts are client-only Recharts wrapped in
  `ssr: false` and coloured through `chart-theme.ts` CSS vars.
- **Motion** — framer-motion presets in `src/lib/motion.ts` (`CARD_SPRING`,
  `PAGE_TRANSITION`, `DIALOG_SPRING`); every animated component honours
  `useReducedMotion()`, and DnD owns `transform` while a card is lifted.

## Architecture (directory layout)

```
src/
  app/        # Next.js pages and route handlers
  actions/    # Server Actions (Zod-validated mutations)
  components/ # UI components (shadcn/ui based)
  db/         # Drizzle schema + queries
  lib/        # Pure logic: streaks, freezes, schedules, analytics, reports
  types/      # Shared types
  bot/        # Telegram bot (grammY)
scripts/      # Standalone processes (reminders, launcher)
drizzle/      # SQL migrations
```

## Commands (original sheet, from AGENTS.md)

```bash
npm run dev          # Next.js dev server (Turbopack)
npm run build        # production build
npm run test         # Vitest unit tests
npx tsc --noEmit     # type checking
npm run lint         # ESLint
npm run db:migrate   # apply Drizzle migrations
```

All four checks (`test`, `tsc`, `lint`, `build`) must pass before finishing a
change.
