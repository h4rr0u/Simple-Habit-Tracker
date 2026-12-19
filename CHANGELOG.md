# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.7.0] - 2026-12-19

This release keeps the app fast as history grows: profile and analytics metrics
are computed in SQLite, raw check-ins are read only for the windows each screen
shows, both pages are cached for 60 seconds with immediate invalidation, and the
habits page loads the habit form and the unselected dictionary on demand. The
desktop runtime ships without trees it never executes. English is now the
default UI language. Metrics, streaks and levels are unchanged, existing data is
preserved and no database migration is required.

### Added

- **SQL lifetime metrics** — XP, completed habit count, current streak and the
  longest streak record are aggregated inside SQLite
  (`src/db/profile-aggregates.ts`, `src/db/analytics-aggregates.ts`) instead of
  being recomputed in JavaScript from every historical check-in row. The pure
  engines in `src/lib/*` stay the oracle the integration tests compare against.
  All-time longest streaks include today and the in-progress week, so the record
  matches today's engine output.
- **Shared current-streak walk** — the backward walk that finds the exact
  current streak lives in `src/db/current-streak.ts` and stops at the first
  uncovered gap, serving both the profile loader and the habits page.
- **Analytics loader seam** — `src/app/analytics/analytics-data.ts` owns the
  page's reads, so bounded loading and aggregate records are covered by a real
  SQLite test seam.
- **In-process page cache** — `src/lib/page-cache.ts` caches the `/profile` and
  `/analytics` reads for 60 seconds. Successful habit, check-in, freeze and
  import actions clear it immediately; writes from outside a request (such as
  the Telegram bot) appear within the window. The cache is memory-only because
  packaged desktop resources are read-only.
- **Lazy habit form** — `src/components/lazy-habit-form-dialog.tsx` loads the
  create/edit dialog through `next/dynamic` on first open, keeping
  react-hook-form and Zod out of the `/habits` initial bundle. The wrapper stays
  mounted after closing so the exit animation still plays.
- **Lazy dictionaries** — English ships statically and Russian is fetched with a
  dynamic import the first time it is selected (`src/lib/ui-language.ts`), with
  the English copy shown until it lands.
- **Runtime contents contract** — `scripts/runtime-contents.mjs` prunes the
  `installer/` artifact, `sharp`/`@img` and `typescript` from the staged desktop
  runtime, and the desktop build fails if any of them survives.

### Changed

- **English is the default UI language.** `getStoredLanguage()` returns `en`
  unless an explicit choice is stored and never rewrites it, so existing Russian
  users keep their selection; the pre-paint `html lang` attribute follows the
  same rule.
- **`/profile` and `/analytics` are no longer forced dynamic** — they read
  through the 60-second cache instead of recomputing every aggregate on each
  request.
- **Bounded raw check-in reads** — analytics loads rows only back to its visible
  windows (the selected 7/30/90-day period, the fixed 90-day correlation and
  time-pattern blocks, and the 365-day heatmap, week-aligned when a weekly quota
  needs its first full ISO week); negative clean days are generated from the
  same bound. The habits page loads each card's today row and only the history
  the current-streak walk needs.
- **Leaner habit cards** — `HabitCardData` in `src/types/habits.ts` carries only
  the fields a card renders or acts on, and the today lookup uses a map keyed by
  date per habit instead of repeated array searches. Edit dialogs still receive
  the full habit when opened.
- **Smaller desktop runtime** — the Next trace no longer copies `installer/`
  (followed through `process.cwd()`), `sharp`/`@img` (no route uses
  `next/image`) or `typescript` into the standalone package.

### Fixed

- Desktop release builds no longer fail when
  `src-tauri/target/release/bundle/nsis` still holds an installer from an
  earlier version: `verifyInstaller()` now selects the installer named after the
  version in `tauri.conf.json` instead of requiring the folder to contain
  exactly one executable.

## [1.6.0] - 2026-12-18

This release replaces the flat interface with the "Bento Glass" liquid-glass
skin in the web and desktop builds: one global glass layer, a bento dashboard, a
glass sidebar rail, a phased splash screen and a matching app/installer icon.
This is a presentation change only; existing data is preserved and no database
migration is required.

### Added

- **Liquid-glass skin** — `src/app/glass.css`, loaded once after `globals.css`,
  defines the glass tokens and primitives and restyles shadcn cards, buttons,
  dialogs and selects through their `data-slot` attributes: frosted translucent
  panels, capsule controls, edge highlights and soft shadows in both themes.
- **Bento dashboard** — a progress-ring hero tile, two glass stat circles
  (freezes and best streak) and capsule habit rows in a responsive 2-column
  grid. The existing check-in controls and optimistic updates are unchanged.
- **Glass sidebar rail** — 3rem square navigation buttons with a hover lift and
  a glass-pill active state; the collapsed icon mode stays usable.
- **Phased splash screen** — the glass tile rises and wobbles, the check drops,
  the wordmark fades in, and the pane un-blurs into the app. The same sequence
  covers the web cold load and the desktop shell.
- **Glass app and installer icon** — `src-tauri/icons/icon.svg` is the single
  source; `scripts/build-ico.mjs` generates the PNG set, the multi-size ICO and
  the matching favicon, and NSIS uses the ICO as its installer icon.
- **Shared motion presets** — springs and transitions live in
  `src/lib/motion.ts`; `useGlassMotion()` in `src/lib/glass-motion.ts` applies
  the entrance with a hydration-safe reduced-motion hook.

### Changed

- The light theme now uses a toned cool-grey canvas with glass lighter than the
  canvas, white edge highlights and cool ambient shadows; the dark theme keeps
  foreground-mixed shadows on the deep canvas.
- Dialogs, selects, the checkbox, the completion glow and the check-in icon
  consume the shared presets, and select content opens with a spring through a
  motion wrapper.
- ESLint ignores the desktop staging tree (`dist/**`).

### Fixed

- **Hydration-stable motion** — animation initial state is identical on the
  server and the first client render, so reduced-motion users no longer see a
  mismatch.
- **Reduced-motion surfaces** — the splash is skipped, glass panels and select
  content drop `backdrop-filter` for opaque backgrounds, and select content
  renders at its final opacity and transform immediately.

## [1.5.0] - 2026-12-17

This release makes Telegram bot setup guided in the desktop app: tokens are
validated with Telegram before saving, chats bind through `/start`, and the
connection card refreshes while Settings is open. Existing data is preserved;
no database migration is required.

### Added

- Guided Telegram setup in desktop Settings: validate and save a bot token,
  restart to apply it, and bind a chat with `/start`.
- Desktop controls to replace or delete a connection, enable a saved token and
  enter a chat ID manually in Details.
- Token validation distinguishes Telegram rejection from network failures;
  failed validation leaves the existing connection intact.
- Desktop setup stores the token locally in `config.json` and migrates legacy
  `.env` tokens when enabled. Replacing a token for the same bot preserves the
  bound chat; switching bots requires binding again.

### Changed

- The desktop Telegram card refreshes connection status while visible and reports
  bot failures with a suggested next action.

## [1.4.0] - 2026-12-08

This release adds a Windows desktop app built on Tauri that wraps the Next.js
build, runs the Telegram bot as a managed sidecar and updates itself in-app
through signed release artifacts, plus an animated splash screen. Existing
data is preserved; no database migration is required. Desktop build and
install instructions live in `docs/desktop.md`.

### Added

- **Desktop app (Tauri)** — a native Windows shell that bundles the Next.js
  production build and manages the embedded Telegram bot plus Next server
  lifecycle through a Rust sidecar. Native autostart is configured through
  desktop-only Server Actions with atomic config writes, and the bot no longer
  calls `process.exit` on a missing token (it returns `false` instead). A
  middleware loopback guard restricts desktop-only routes to `127.0.0.1` /
  `localhost`, and `SystemCard` shows a desktop-managed hint when running inside
  the shell. Build scripts, `docs/desktop.md` and colocated Vitest tests are
  included.
- **Animated splash screen** — a brand-reveal choreography on startup with a
  smooth layered dissolve on exit.
- **In-app auto-update** — the desktop app now checks GitHub Releases for
  updates (`tauri-plugin-updater`), downloads the signed installer artifact,
  verifies its signature and restarts. The update feed is `latest.json` on the
  latest GitHub release; unsigned builds never publish a feed.
- **Slip dates for negative habits** — the long-term stats query now populates
  slip dates for negative habits, so due-day filtering activates in production.

### Changed

- **Shared date-key module** — extracted `toKey` / `fromKey` / `weekKeyOf` /
  `WEEK_STARTS_ON` into one module and migrated `streaks`, `xp`, `habit-target`,
  `analytics`, `report` and `long-term-stats` to it.
- **Desktop resources reorganization** — nested `resources/`, staged `dist` and
  the installer, and relocated the legacy launchers.
- **Shared action/schema helpers** — new `action-result.ts` and
  `schedule-schema.ts` (with an `intervalDays` cap of 366); `tsconfig` now
  excludes `desktop/runtime/dist`.

### Fixed

- **DST-safe XP iteration** — replaced raw millisecond math with `date-fns`
  `addDays`, so XP and level progress stay correct across 23- and 25-hour
  daylight-saving transitions.
- **Negative-habit completion rate** — the monthly completed value in long-term
  stats is now clamped to `[0, scheduled]`.
- **Weekly quota** — earned at most once per week in analytics, with the dedup
  and empty-`slipDates` cases locked by tests.
- **Long-term stats slip filtering** — due-day slip filtering now applies
  correctly in long-term stats.
- **Report streak** — persisted freeze history is threaded into the report
  streak calculation.
- **Bot chat id guard** — added a guard on the bot chat id.
- **Splash dissolve** — fixed the layered dissolve transition on splash exit.

## [1.3.0] - 2026-12-05

This release introduces backup format v2 for full-data export/import. Existing
backups and data are preserved; no database migration is required.

### Added

- **Full-data JSON backups (format v2)** — one-click export of everything
  (habits, check-ins, reminders, reminder log, settings, language) to a single
  JSON file in **Settings → Data**, and import that replaces the whole database
  in one transaction. Habit ids are preserved, so history keeps pointing at the
  same habits, and grid positions, categories and tags are included.
- **Legacy backup import** — v1 backup files still import: habits without grid
  coordinates are placed into the first free canvas cells, with duplicate-cell
  and orphaned-reference checks that reject a broken file before anything is
  written.

### Fixed

- Habit correlations no longer depend on habit input order, never return
  non-finite probabilities, and use the usable direction of a pair when the
  other side has too few samples.
- XP calculation for negative habits now honours specific-day, flexible,
  weekly and creation-anchored schedules, excludes the current unfinished day,
  and no longer counts weeks that began before the habit was created.
- Longest-streak bonuses no longer extend historical records through freeze
  gaps, and weekly check-in dates are sorted and deduplicated like other
  schedule modes.

## [1.2.0] - 2026-12-01

This release adds a profile with history-based XP and levels, plus name search
on the habits page. Existing data is preserved; no database migration is required.

### Added

- **Profile and levels** — visit `/profile` to see lifetime XP, level progress, completed habits and streak summaries. XP is calculated from your existing history; no separate XP data is stored.
- **Habit name search** — find habits by name on `/habits`; search works together with the category filter.

## [1.1.0] - 2026-11-22

The second public release. The database schema only gained additive columns, so
existing data is preserved and the new migrations are applied automatically on
start.

### Added

- **Analytics page** — a dedicated `/analytics` view with export to CSV and a
  print-friendly report that saves to PDF through the browser dialog. The
  Russian CSV uses `;` so it opens correctly in Excel.
- **Habit correlations** — a 90-day conditional-probability analysis that
  compares `P(B|A)` with `P(B|~A)` and surfaces the strongest positive and
  negative habit pairs.
- **Time patterns** — completion broken down by ISO weekday and by time of day
  (morning, afternoon, evening, night), rendered as a bar chart and a donut.
- **Long-term trends** — a 12, 36 or 60-month completion chart (up to five
  years) backed by a single grouped SQL aggregation, so history stays fast.
- **Habit templates** — a gallery of ten ready-made habits (health, mindfulness,
  learning, productivity) that pre-fills the habit form; every field stays
  editable and nothing is saved until you submit.
- **Categories and tags** — an optional category and tags on each habit, shown
  as badges on cards and in the dashboard today list, with client-side category
  filtering on `/habits`.
- **Free-form grid canvas** — the habits page is now a 4×N drag-and-drop canvas
  built on `@dnd-kit/core`. Cards keep their exact cell, empty cells and empty
  rows persist, and dropping onto an occupied cell swaps the two habits instead
  of overlapping them. A 250 ms long-press starts a drag so a tap still toggles
  a check-in.
- **Framer Motion animations** — micro-interactions on cards, animated dialogs,
  an animated dashboard progress ring and chart transitions. Every animation
  respects `prefers-reduced-motion`.
- **Theming** — light, dark and system themes plus five accent palettes (blue,
  violet, emerald, orange, rose) via `next-themes`, with a compact density mode.

### Changed

- **Database schema** — added `category` and `tags` to habits, and replaced the
  linear `sortOrder` with `positionX` / `positionY` for the grid canvas. The
  migrations are additive and run automatically on start.
- **Server-side calculations** — heavy dashboard and analytics computations were
  moved to the server, reducing the client bundle and time to first render.
- **Dashboard progress ring** — the Recharts `RadialBarChart` was replaced with a
  lightweight inline SVG ring, removing a chart dependency from the dashboard's
  critical path.
- **Theme-driven charts** — series, heatmap and gradient colours now come from
  CSS tokens, so switching the accent recolours charts without a reload.
- **Print report** — resets colour tokens to the light theme, so a PDF saved from
  the dark theme stays readable even with "Background graphics" enabled.
- **Cleanup** — removed unused shadcn/ui primitives, the `react-day-picker` and
  extraneous `@dnd-kit/sortable` packages, dead helpers and types, and leftover
  Next.js starter assets.

### Fixed

- SQLite transaction race conditions during rapid check-in clicks.
- Midnight date rollover — the new `MidnightRefresh` component re-renders
  day-scoped views when the local date changes.
- Timer state lost on page reload — the running segment is now mirrored to
  `localStorage` and restored on mount.
- Transform conflict between drag-and-drop and Framer Motion — the lifted card
  renders in a `DragOverlay` clone while the source cell only dims.
- Dialog `pointerEvents` bug that made modal content unclickable.
- Touch scroll blocking on mobile during drag-and-drop.
- Memory leak in the `CompletionGlow` component.
- Localization bug where template names did not update on a language change.
- Unreadable tooltip rows on the dark theme — tooltips now use
  `--popover-foreground`.
- Accent picker flashing the default palette's checkmark after hydration; the
  pre-paint script now validates the stored value.

## [1.0.0] - 2026-11-14

- Initial release.

[1.7.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.7.0
[1.6.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.6.0
[1.5.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.5.0
[1.4.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.4.0
[1.3.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.3.0
[1.2.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.2.0
[1.1.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.1.0
[1.0.0]: https://github.com/h4rr0u/Simple-Habit-Tracker/releases/tag/v1.0.0
