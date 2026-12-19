# 03: Bound analytics raw check-in reads to visible windows

**What to build:** The analytics page loads raw check-in rows only from the earliest date its visible blocks need — at most the 365-day heatmap window, including the fixed 90-day blocks and the selected 7/30/90-day period — while preserving exact all-time records and long-term trends.

**Blocked by:** 02: Analytics loader seam and exact all-time longest streak aggregate

**Status:** open

- [ ] With more than 365 days of history, no raw check-in row older than the required 365-day window leaves SQLite; aggregate results still cover all-time records.
- [ ] All analytics outputs match the pure oracle across periods, filters and trend windows.
- [ ] **Longest streak record** stays exact for active habits and **Completion-rate records** stay scoped to the selected period.
- [ ] Long-term trend queries and visible UI behavior remain unchanged.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
