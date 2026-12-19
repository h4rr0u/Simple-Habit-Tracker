# 04: Cache profile and analytics with 60-second expiry and action invalidation

**What to build:** The **Owner** sees profile and analytics data cached for at most 60 seconds instead of forcing a full dynamic render on every request. Successful habit, check-in, freeze-state and import actions invalidate both pages immediately; writes from outside Next.js, such as the Telegram bot, appear within 60 seconds.

**Blocked by:** 01: Profile lifetime metrics from SQLite aggregates; 03: Bound analytics raw check-in reads to visible windows

**Status:** open

- [ ] Cached profile and analytics reads return the same data within 60 seconds and refresh after expiry; an external database write becomes visible within 60 seconds.
- [ ] Successful habit, check-in, freeze-state and import mutations invalidate profile and analytics immediately; failed mutations leave the cache untouched.
- [ ] Other routes keep their existing freshness behavior.
- [ ] Caching requires no disk-backed route-cache writes in desktop builds.
- [ ] Tests cover invalidation and expiry through the existing action/cache seam.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
