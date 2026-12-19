# 04: Cache profile and analytics with 60-second expiry and action invalidation

**What to build:** The **Owner** sees profile and analytics data cached for at most 60 seconds instead of forcing a full dynamic render on every request. Successful habit, check-in, freeze-state and import actions invalidate both pages immediately; writes from outside Next.js, such as the Telegram bot, appear within 60 seconds.

**Blocked by:** 01: Profile lifetime metrics from SQLite aggregates; 03: Bound analytics raw check-in reads to visible windows

**Status:** done

- [x] Cached profile and analytics reads return the same data within 60 seconds and refresh after expiry; an external database write becomes visible within 60 seconds.
- [x] Successful habit, check-in, freeze-state and import mutations invalidate profile and analytics immediately; failed mutations leave the cache untouched.
- [x] Other routes keep their existing freshness behavior.
- [x] Caching requires no disk-backed route-cache writes in desktop builds.
- [x] Tests cover invalidation and expiry through the existing action/cache seam.

## Result

Profile and analytics reads now go through an in-process read-through cache with
a 60-second window, and Server Actions clear it immediately.

- Added `src/lib/page-cache.ts`: `cachedPageData(tag, key, load, now)` keeps
  values in a module-level `Map` (no disk-backed route-cache writes), and
  `invalidatePageCache(tag?)` clears one or both pages. A per-tag generation
  guard stops an in-flight load from writing stale data after a mutation.
- Added `loadCachedProfileStats` in `src/app/profile/profile-data.ts` and
  `loadCachedAnalyticsData` in `src/app/analytics/analytics-data.ts`; cache keys
  include the local day, and analytics keys also include period, habit filter
  and trend window.
- `/profile` and `/analytics` no longer export `dynamic = "force-dynamic"`.
  The profile page awaits `connection()` so it renders per request instead of
  prerendering at build; analytics stays request-rendered through
  `searchParams`.
- `revalidateDashboard` in `src/actions/habits.ts` invalidates both pages after
  successful create/update/archive/delete, check-in, value and freeze-sync
  mutations. `importDataAction` in `src/actions/data.ts` invalidates after a
  successful import. Failed validations and mutations return before reaching
  the invalidation call.
- Tests: `src/lib/page-cache.test.ts` (6 cases: reuse, expiry, key separation,
  full/tag invalidation, in-flight guard); action invalidation cases in
  `src/actions/habits.test.ts` and `src/actions/data.test.ts`; cached-loader
  freshness (external writer visible after 60 s) in the profile and analytics
  loader suites, including a filtered analytics view.

Checks:
- `npm run test` — 45 files, 468 tests passed.
- `npx tsc --noEmit` — clean.
- `npm run lint` — 0 errors (16 pre-existing warnings in `src/actions/data.ts`).
- `npm run build` — passed; `/profile` and `/analytics` are `ƒ` (dynamic,
  server-rendered on demand). `prerender-manifest.json` lists only
  `/favicon.ico` and `/_not-found`, so neither page is prerendered at build.

Not run: desktop packaging/boot (`npm run desktop:build`). The cache is a plain
in-memory `Map`, so these pages perform no disk-backed route-cache writes; the
existing `isrFlushToDisk: false` desktop setting is untouched.
