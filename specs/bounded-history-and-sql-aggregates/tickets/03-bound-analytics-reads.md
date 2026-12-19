# 03: Bound analytics raw check-in reads to visible windows

**What to build:** The analytics page loads raw check-in rows only from the earliest date its visible blocks need — at most the 365-day heatmap window, including the fixed 90-day blocks and the selected 7/30/90-day period — while preserving exact all-time records and long-term trends.

**Blocked by:** 02: Analytics loader seam and exact all-time longest streak aggregate

**Status:** done

- [x] With more than 365 days of history, no raw check-in row older than the required 365-day window leaves SQLite; aggregate results still cover all-time records.
- [x] All analytics outputs match the pure oracle across periods, filters and trend windows.
- [x] **Longest streak record** stays exact for active habits and **Completion-rate records** stay scoped to the selected period.
- [x] Long-term trend queries and visible UI behavior remain unchanged.

## Result

Bounded the analytics raw check-in read to the visible-window start instead of
loading every historical row.

- `loadAnalyticsData` now filters `checkins.date >= windowStart`. The window is
  the 365-day year heatmap start (`today - 364`), since the selected 7/30/90-day
  period and the fixed 90-day correlation/time-pattern blocks all sit inside it.
  When any active habit uses a weekly schedule, the fetch starts on the Monday
  of the heatmap's first ISO week so weekly-quota completion days in the partial
  first week stay exact (same week-alignment rule the profile loader uses). The
  spec and Seam 2 wording were clarified to record this week-aligned bound.
- `buildHabitHistory` accepts an optional lower bound and generates negative
  clean days from it (`buildCompletionCheckinsSince`), so bounded readers no
  longer synthesize years of pre-window completions.
- The loader reuses `getHabitSchedule`, shares `heatmapStart` with
  `buildYearCells`, and keeps all-time longest streaks
  (`getAnalyticsLongestStreaks`) and long-term trends (`getLongTermStats`)
  aggregate-only, so neither depends on raw rows.
- Added integration tests that capture database-boundary rows: the oldest raw
  check-in date is pinned to a literal date (`2025-12-15` week-aligned for
  weekly schedules; `2025-12-16` when no habit is weekly, covering the
  non-weekly branch), and the full bounded loader output is compared against
  the pure-engine oracle.

Files touched:
- `src/app/analytics/analytics-data.ts`
- `src/app/analytics/analytics-data.test.ts`
- `src/lib/analytics.ts` (optional bounded lower bound for negative histories)
- `src/lib/analytics.test.ts` (bounded negative history test)
- `specs/bounded-history-and-sql-aggregates/spec.md` (clarified week-aligned boundary)

Checks run:
- `npx vitest run src/lib/analytics.test.ts src/app/analytics/analytics-data.test.ts` — 24 passed
- `npm run test` — 44 files / 452 tests passed
- `npx tsc --noEmit` — clean
- `npm run lint` — 0 errors (16 pre-existing warnings)
- `npm run build` — succeeded; `/analytics` route unchanged (17.3 kB, 284 kB first load)
