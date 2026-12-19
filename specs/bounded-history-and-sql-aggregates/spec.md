# Bounded history reads, SQL aggregates and lean client delivery — Spec

Status: approved
Created: 2026-12-18

## Problem Statement

The **Owner**'s **Installation** grows slower or less pleasant to use as habits and check-ins accumulate: profile and analytics reads transfer the whole check-in history to compute long-lived metrics, every visit recomputes those pages with forced-dynamic rendering, the habits page eagerly ships the habit form and both languages, serializes more habit data than its cards use, and the desktop runtime package carries files it never executes. The user-visible behavior of the app should not change; only the cost of producing it should drop.

## Solution

Keep exact **Current streak**, **Longest streak record**, **Experience points (XP)**, **Level** and **Completion-rate records**, but load raw check-ins only for the windows each screen actually shows and compute lifetime metrics in SQLite. Cache the profile and analytics data for 60 seconds with immediate invalidation from Server Actions. On the habits page, load the habit form and the non-selected language only when needed, send each card only the data it renders and acts on, and use a date index instead of repeated searches. Desktop runtime packaging excludes the NSIS installer executable, sharp/libvips and TypeScript.

## User Stories

1. As an **Owner**, I want the habits page to show each card's current streak, today's check-in state, freezes, schedule and controls exactly as today, so that limiting reads changes no visible behavior.
2. As an **Owner**, I want my **Current streak** to remain exact even across a long unbroken run or stored **Streak freezes**, so that optimization never shortens or resets my streak.
3. As an **Owner**, I want the habits page to load only today's check-in for each card rather than every historical check-in row, so that the page stays fast as history grows.
4. As an **Owner**, I want the analytics page's raw check-in reads limited to the data needed by its visible windows — the selected 7/30/90-day period, the fixed 90-day correlations and time patterns, and the 365-day year heatmap — so that older history does not inflate every analytics request.
5. As an **Owner**, I want the analytics **Longest streak record** to remain an exact all-time value for active habits even though raw history is no longer loaded, so that the record never changes because of the optimization.
6. As an **Owner**, I want **Completion-rate records** to stay scoped to the selected analytics period, and **Level** and **Experience points (XP)** on the profile to stay exactly the same as today, including archived habits, negative-habit clean days, weekly quotas, targets and 7/30/100-day streak bonuses, so that my progress history is preserved.
7. As an **Owner**, I want the profile and analytics pages to reflect changes made in the web app as soon as the change succeeds, and changes made by the Telegram bot or another external writer within at most 60 seconds, so that I trade a small bounded delay for cheaper reads without losing freshness.
8. As an **Owner**, I want moving, creating, editing, archiving or deleting a habit, changing check-ins or freeze state, and importing backup data to invalidate cached profile and analytics data immediately, so that my own actions never show stale data.
9. As an **Owner**, I want the habit create/edit dialog to open on demand with its Zod validation loaded only then, so that the `/habits` initial bundle does not carry the form.
10. As an **Owner**, I want the first visit without a saved language choice to use English, while any explicitly saved language choice (ru or en) is left untouched, so that the default changes without overriding my setting.
11. As an **Owner**, I want only the selected language dictionary loaded, with a short loading state when switching, so that the unselected 25–35 kB dictionary is not in the initial client bundle.
12. As an **Owner**, I want each habit card's serialized payload to contain only fields the card renders or needs for check-in actions, not the full habit row, so that HTML size grows less with each card.
13. As an **Owner**, I want the desktop app package to be about 66 MB smaller by excluding the installer executable (39 MB), sharp/libvips (18 MB, unused by `next/image`) and TypeScript (8.7 MB, not needed at runtime) from the standalone runtime, so that installation and updates are smaller.
14. As an **Owner**, I want all existing visible and interactive scenarios — drag-and-drop canvas, templates, check-in controls, editing, habit links, language switching and desktop startup — to keep working, so that these optimizations introduce no regressions.

## Implementation Decisions

- **Bounded raw reads.** The analytics page reads raw check-in rows only back to the earliest date required by its visible windows: at most the 365-day heatmap (aligned back to the Monday of its first ISO week when an active weekly schedule needs the whole week to place quota completions), with the fixed 90-day correlation/time-pattern blocks and selected 7/30/90-day period included. Long-term trends keep their existing SQL aggregation for 12/36/60-month windows. The profile page does not load all history for XP; lifetime metrics are computed by SQLite. The habits page loads each card's today row and only the history needed for the exact current-streak walk; the walk may read as far back as the first uncovered gap and uses the persisted freeze histories separately. No arbitrary day cap is applied to the current-streak walk.
- **Exact lifetime metrics.** XP, total completed count, best current streak and **Longest streak record** keep their current definitions and values exactly; **Completion-rate records** remain period-scoped. SQL-side aggregation may compute counts/streaks, but behavior for daily, weekly, specific-days and flexible schedules, binary/quantitative/timed/negative habits, archived habits, targets, weekly quotas and milestone bonuses must equal today's engine results. Tests must pin edge cases before the read path changes.
- **Caching.** Only `/profile` and `/analytics` stop being forced-dynamic. Their server data reads are cached with a 60-second expiry and a cache dependency that successful Server Actions can invalidate. Mutations that change habits, check-ins, freeze state or imported data invalidate both pages immediately; writes from outside a Next.js request (such as the Telegram bot) rely on the 60-second expiry. Other routes remain unchanged. In desktop builds the cache must not rely on disk-backed route-cache writes, since packaged resources are read-only.
- **Habit form bundle.** The create/edit habit dialog is loaded when first opened rather than imported eagerly by the habits page. Keep the current Zod schema and validation behavior; switching to `zod/mini` is unnecessary unless the lazy dialog chunk itself remains a problem.
- **Habits card payload and lookup.** `HabitCardData` carries only fields needed to render a card and perform its check-in actions (including position, appearance, schedule, target/unit, type, freeze count, labels and today's check-in state); edit dialogs keep receiving the full habit when opened. The today check-in lookup uses a map keyed by date per habit instead of repeated array searches.
- **Default language and lazy dictionaries.** The default interface language becomes `en` for installations with no saved language choice; an explicit saved `ru` or `en` choice is preserved and never rewritten by the default change. The initial HTML language reflects the stored choice as today, with `en` as the fallback. Only the selected dictionary is loaded on the client; choosing the other language fetches its dictionary lazily and may show a brief loading state. Server-only report generation may use dictionary data outside the client bundle.
- **Desktop runtime contents.** The packaged desktop runtime excludes `installer/*.exe`, `sharp`/libvips and `typescript` from the standalone output. Installer artifacts remain generated for release, and build/dev dependencies remain available to tooling. Exclusion must be verified against the built package and a desktop boot check; nothing at runtime may require those files.
- **Behavior preservation.** Unless listed above, UI, copy, animations, data freshness of other routes, API output and Telegram behavior stay unchanged. The boundary choice is recorded in ADR 0002.

## Testing Decisions

- Test observable behavior through the highest server seams, using the existing pure domain engines as oracles. Do not assert SQL text or internal helper structure.
- **Seam 1 — profile data loader with real temporary SQLite (existing).** Keep comparing `loadProfileStats` with `calculateProfileStats` on seeded databases, and extend the fixtures to cover multi-year histories, archived habits, all four habit types and schedule modes, weekly quotas, timed/quantitative targets, negative-habit clean days, freezes, and 7/30/100-day milestone bonuses. Assert profile results are identical to the pure oracle while state tables remain unmodified. Instrument the database boundary to verify the loader does not fetch every historical check-in row to compute XP (aggregate rows only).
- **Seam 2 — analytics page data loader with real temporary SQLite (existing pure analytics tests, exposed loader seam).** Seed more than 365 days of check-ins and compare the loader's returned analytics data with the existing pure analytics calculations for periods 7/30/90, habit filters, year heatmap, records, correlations and time patterns. Observe returned/transferred check-in rows at the database boundary: no raw rows older than the required 365-day window (week-aligned for weekly schedules) may leave SQLite (except aggregate results), and all-time longest streak records must remain exact. Verify long-term trend output for 12/36/60 months is unchanged.
- **Seam 3 — habits page data loader with real temporary SQLite.** Assert card data contains only render/action fields, preserves exact streaks including freeze-covered gaps, reflects today's check-in, and returns equivalent visible data before and after trimming.
- **Seam 4 — Server Actions and cache invalidation (existing seam, `next/cache` mocked).** Assert successful habit/check-in/import mutations invalidate both profile and analytics caches, while failed mutations do not. Exercise the cached page read with controlled time to confirm data is reused within 60 seconds and refreshed after expiry; confirm an external writer (no Server Action) becomes visible within 60 seconds. Tests must not require disk-backed cache writes.
- **Build and manual checks.** Verify `/habits` eager chunks omit the habit form/Zod and the unselected dictionary; verify the dialog opens on first click and language switching shows a brief loading state. Verify the built desktop runtime lacks installer EXEs, sharp/libvips and TypeScript and still starts. Confirm the 1.6.0 baseline bundle/HTML findings improve without setting an invented hard byte target.
- Prior art: profile SQLite integration tests, pure XP/streak/analytics/long-term tests, habits action tests with mocked `next/cache`, and desktop packaging checks.

## Out of Scope

- Adding pagination, archive views or new analytics windows.
- Changing the semantics of XP, levels, streaks, records, freeze rules, habit schedules or analytics calculations.
- Redesigning the habits page, card UI, form, templates or language-switching UX beyond the loading state.
- Switching the validation library or rewriting Zod schemas.
- Caching other routes, changing their freshness, or adding a service worker/offline cache.
- Switching away from SQLite, Drizzle, Next.js or Tauri.
- Pruning user data, adding database schema migrations, or changing backup/export formats.
- Removing installer builds or development dependencies from the project.
- Adding deployment or performance monitoring infrastructure.

## Open Questions

None.
