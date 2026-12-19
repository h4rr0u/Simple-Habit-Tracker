# 02: Analytics loader seam and exact all-time longest streak aggregate

**What to build:** The analytics page gains a testable data-loader seam and computes its all-time **Longest streak record** for active habits from aggregated SQLite data, preserving the exact current result for every schedule mode and habit type.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Analytics loader output matches existing pure analytics calculations for 7/30/90-day periods, habit filters, the year heatmap, records, 90-day correlations and time patterns, and 12/36/60-month trends.
- [x] **Longest streak record** is computed from aggregate data rather than relying on the raw check-in rows loaded for charts.
- [x] Seeded multi-year fixtures cover daily, weekly-quota, specific-days and flexible schedules, targets and negative habits.
- [x] Analytics UI and existing behavior are unchanged.

## Result

Extracted the analytics read path into `src/app/analytics/analytics-data.ts`
(`loadAnalyticsData({ periodDays, habitId, today, trend })`), keeping the same
two reads plus the long-term SQL query, and left `page.tsx` as a thin
search-param/wiring shell with identical output.

Added `src/db/analytics-aggregates.ts`
(`getAnalyticsLongestStreaks(habits, today)`) that computes each active
habit's all-time longest streak in SQLite: daily/specific-days/flexible via
Julian-day indexing plus `ROW_NUMBER` run grouping, weekly quotas via Monday
week ordinals, and negative habits via slip-gap arithmetic (with the creation
and in-progress weeks capped at `today`, matching the pure engine's
today-inclusive semantics). All habits are combined into one compound
`UNION ALL` statement per chunk (under SQLite's compound-select limit), so the
page pays one aggregation round-trip instead of one per habit. Shared
schedule/target SQL helpers in `src/db/profile-aggregates.ts` are now exported
for reuse.

`computeRecords` accepts an optional per-habit longest-streak map; without it
it still calls the pure `calculateLongestStreak`, so the pure module remains
the test oracle. `buildHabitHistory` accepts an optional `today` so negative
histories stop at the analysed day instead of the real clock.

Files touched:
- `src/app/analytics/analytics-data.ts` (new loader seam)
- `src/app/analytics/page.tsx` (wiring only)
- `src/app/analytics/analytics-data.test.ts` (new SQLite integration test)
- `src/db/analytics-aggregates.ts` (new aggregate queries)
- `src/db/profile-aggregates.ts` (export shared helpers)
- `src/lib/analytics.ts` (`buildHabitHistory` today param, `computeRecords` streak map)

Checks run:
- `npx vitest run src/app/analytics/analytics-data.test.ts` — 4 passed
- `npx vitest run src/lib/analytics.test.ts src/app/profile/profile-data.test.ts` — 20 passed
- `npm run test` — 44 files / 449 tests passed
- `npx tsc --noEmit` — clean
- `npm run lint` — 0 errors (16 pre-existing warnings)
- `npm run build` — succeeded
