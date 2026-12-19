# 07: Trim habit card payload and replace per-card history search

**What to build:** The habits page sends each card only the habit and today's check-in data it renders and needs for actions, and finds today's check-in through a date-keyed map instead of searching each habit's full history during the card loop.

**Blocked by:** None (can start immediately)

**Status:** open

- [ ] Card payload excludes fields the card does not use; edit flows still receive the full habit when opened.
- [ ] Visible and interactive card behavior is unchanged: drag/drop positions, streak, freezes, labels, schedule, progress, check-in controls, rest-day badges and habit links.
- [ ] Loader tests confirm the payload shape and exact equivalence of visible data, including the today's check-in lookup.
- [ ] Rendered `/habits` HTML is measurably smaller at the same card count.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
