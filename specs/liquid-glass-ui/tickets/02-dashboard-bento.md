# 02: Bento Glass dashboard

**What to build:** the Owner lands on the dashboard and sees the validated
variant A: a hero glass tile with the daily progress ring, two size-16 glass
stat circles (Snowflake + total freezes, Trophy + best streak), and habit
rows as glass capsules in a 2-column grid with the check-in motion from the
prototype. Data comes from the same server queries as today — only the
presentation changes. Streak chips, empty states and loading states restyle
to match.

**Blocked by:** 01 (glass layer must exist to build on).

**Status:** open

- [ ] Dashboard renders variant A layout with live data (progress ring, two
      stat circles, capsule rows, 2-col grid) in both themes.
- [ ] Check-in still goes through the existing Server Action with Zod
      (`{ ok, data } | { ok:false, error }`); optimistic mirror behaves like
      the current dashboard.
- [ ] i18n: no hardcoded strings; all labels via `src/locales/{ru,en.json}`.
- [ ] Reduced motion: check-in motion collapses to a simple state change.
- [ ] Owner-verified manual pass: light + dark, mobile-narrow window (grid
      collapses to 1 column), long habit names truncate.
- [ ] All four checks pass.

## Result

