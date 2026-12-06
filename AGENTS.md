# Habit Tracker

Guidance for AI coding agents. `CONTRIBUTING.md` is the canonical contributor
guide; this file covers only what almost every task needs. Read `docs/` on demand.

## Stack
Next.js 15 (App Router) + TypeScript, Tailwind/shadcn, framer-motion. SQLite via
`better-sqlite3` + Drizzle (migrations in `drizzle/`), local-first. npm.
Optional grammY Telegram bot. No cloud services.

## Commands (use exactly these)
- Install: `npm ci`
- Dev/run: `npm run dev` (Turbopack) · prod: `npm run build` then `npm run start`
- Test: `npm run test` (Vitest, `src/**/*.test.ts`)
- Lint/typecheck: `npm run lint` · `npx tsc --noEmit`
- Build: `npm run build`
- Migrations: `npm run db:migrate` (author: `npm run db:generate`)
- Bot / reminders: `npm run bot:dev` · `npm run reminders:dev`
- Desktop (Windows x64): `npm run desktop:dev` · `npm run desktop:build` (full, incl. bot) · `npm run desktop:build:fast` (no bot)

All four checks (`test`, `tsc`, `lint`, `build`) must pass before finishing.
Desktop builds also require Node 22, Rust MSVC and the Windows SDK — see
`docs/desktop.md`. They are not part of the four checks.

## Where things live
- `src/app/layout.tsx` — entry point / bootstrap (providers, pre-paint theme + accent)
- `src/lib/xp.ts` — XP and levels (`ProfileStats`)
- `src/lib/streaks.ts` — streak calculation (+ `freeze.ts`, `habit-target.ts`)
- `src/db/schema.ts` — data models; `src/db/queries.ts` — persistence
- `src/app/profile/page.tsx` — profile page UI
- Tests — colocated `*.test.ts` beside the module under test (`src/lib/`, `src/actions/`, `src/app/profile/`)

## Hard rules
- Minimal diffs, follow existing style, no unrelated refactors.
- Never edit generated files: `drizzle/meta/`, `.next/`, `package-lock.json` (except a release bump).
- Schema changes go through migrations, never by hand.
- Never commit secrets or `.env` files (`.env.example` stays committed).
- All user-facing text lives in `src/locales/{ru,en}.json`; never hardcode strings.
- Mutations go through Server Actions with Zod, returning `{ ok, data } | { ok:false, error }`.

## Known gotchas
- `/habits` grid: `positionX`/`positionY` are the source of truth; `@dnd-kit/core` only, never `@dnd-kit/sortable`.
- `src/components/ui/dialog.tsx`: never set `pointerEvents` inline while open — breaks the Radix modal; gate on `useIsPresent()`.
- Recharts must be client-only (`ssr: false`), coloured via CSS vars from `chart-theme.ts`.
- Components consume design tokens, never hex; `--primary` as text must be `--primary-text`.
- Reuse `src/lib/*` engines instead of re-implementing streak/schedule/completion math.

## Documentation map (read on demand, do not load everything)
- `docs/architecture.md` — overview, load-bearing patterns, directory layout
- `docs/conventions.md` — code conventions, animation and i18n rules
- `docs/theming.md` — accent tokens, WCAG contrast tables, success/period tokens
- `docs/release.md` — versioning, changelog rules, v1.1.0 publication record
- `docs/feature-history.md` — per-feature notes and rationale
- `docs/desktop.md` — Windows desktop build, install/upgrade, data adoption, troubleshooting
- `docs/archive/AGENTS-original.md` — pre-split AGENTS.md, kept verbatim
- `docs/superpowers/` — implementation plans and specs
