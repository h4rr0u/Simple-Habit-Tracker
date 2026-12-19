# 01: Profile lifetime metrics from SQLite aggregates

**What to build:** The **Owner**'s profile keeps exactly the same **Experience points (XP)**, **Level**, completed count, best current streak and best **Longest streak record** for active and archived habits, but XP and lifetime totals come from SQLite aggregates instead of transferring every check-in row into the app. The exact **Current streak** still walks backwards as far as needed through stored **Streak freezes**.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Profile output matches the existing pure XP engine across multi-year histories, archived habits, all habit types and schedule modes, weekly quotas, targets, negative-habit clean days, freezes and 7/30/100-day streak bonuses.
- [x] Database-boundary instrumentation confirms the full historical check-in set is not returned for XP computation; aggregate results arrive instead.
- [x] Profile loading remains read-only and no schema migration is required.
- [x] The profile page renders the same values and UI as before; existing and extended profile integration tests pass.

## Result

Implemented exact lifetime profile aggregates in SQLite and bounded current-streak reads.

- Added `src/db/profile-aggregates.ts`: per-habit SQL aggregates for completion count and longest streak across daily/flexible/specific-days/weekly schedules, binary/quantitative/timed/negative habits, targets and weekly quotas.
- Added `calculateProfileStatsFromLifetime` in `src/lib/xp.ts`; existing `calculateProfileStats` remains the test oracle.
- Added `buildCompletionCheckinsSince` in `src/lib/habit-target.ts` for windowed negative-habit clean days.
- Reworked `src/app/profile/profile-data.ts` to use 90-day / 13-week backward chunks for the exact current streak and SQL aggregates for lifetime totals.
- Extended `src/app/profile/profile-data.test.ts` with a multi-year fixture covering every habit type/schedule, archived habits, targets, weekly quotas, freezes, milestone bonuses and DB-boundary instrumentation.

Checks: `npm run test` (43 files, 445 tests), `npx tsc --noEmit`, `npm run lint`, `npm run build` all pass. No schema migration. UI untouched; no separate browser pass was needed.
