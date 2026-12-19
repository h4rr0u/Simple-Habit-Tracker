# 07: Trim habit card payload and replace per-card history search

**What to build:** The habits page sends each card only the habit and today's check-in data it renders and needs for actions, and finds today's check-in through a date-keyed map instead of searching each habit's full history during the card loop.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Card payload excludes fields the card does not use; edit flows still receive the full habit when opened.
- [x] Visible and interactive card behavior is unchanged: drag/drop positions, streak, freezes, labels, schedule, progress, check-in controls, rest-day badges and habit links.
- [x] Loader tests confirm the payload shape and exact equivalence of visible data, including the today's check-in lookup.
- [x] Rendered `/habits` HTML is measurably smaller at the same card count.

## Result

Trimmed the `/habits` card payload and moved the page's data reads behind a
testable loader that no longer reads a habit's whole history.

- A follow-up review found the first version still selected every check-in row
  for the active habits. The loader now reuses the bounded current-streak walk,
  so the page loads only the chunks needed to reach the first uncovered gap or
  the habit's creation day.
- Added `src/app/habits/habits-data.ts` with `loadHabitCards(now)`. Each card is
  built from `loadCurrentStreak` in the new `src/db/current-streak.ts`: 90-day
  backward chunks (13 weeks for weekly schedules, no arbitrary day cap), with
  the exact streak still computed by the pure engine. Today's row comes back
  from that same first chunk through a date-keyed map, so no separate search or
  read is needed.
- That walk was moved out of `src/app/profile/profile-data.ts` and extended to
  return today's row; profile imports the same helper and only takes `.streak`.
- `HabitCardData.habit` is now `HabitCardHabit` (`id`, `name`, `type`, `color`,
  `icon`, `schedule`, `targetValue`, `unit`, `category`, `tags`, `positionX`,
  `positionY`, `freezeBank`); `todayCheckin` is `{ value }` only. The loader's
  `toCardHabit` picks those fields explicitly.
- Shared card types live in `src/types/habits.ts` (not in a `"use client"`
  module): `HabitCardData`, `HabitCardHabit`, `HabitCardCheckin` and
  `HabitCheckinHabit`. The check-in control and timer now type their check-in
  props as `HabitCardCheckin | null`; full habit rows still drive edit/detail
  pages and the loader's streak engine.
- The page and loader derive the day key through `toKey(startOfDay(now))`
  instead of repeating a format string.
- Added `src/app/habits/habits-data.test.ts` against a temporary SQLite database:
  visible data matches full-history `calculateCurrentStreak` /
  `isHabitDueOnDate` results across binary, quantitative, timed, negative,
  weekly-quota, archived, pending-today and freeze-covered habits. The 365-day
  binary fixture crosses several walk chunks, and the weekly-quota and negative
  fixtures place their gap past the first 90-day chunk (streaks pinned to 17 and
  126); payload keys are pinned; the serialized payload is smaller than the
  pre-trim full-row payload.

Files touched:
- `src/db/current-streak.ts` (new)
- `src/types/habits.ts` (new)
- `src/app/habits/habits-data.ts` (new)
- `src/app/habits/habits-data.test.ts` (new)
- `src/app/habits/page.tsx`
- `src/app/profile/profile-data.ts`
- `src/components/habits-page-client.tsx`
- `src/components/habit-card.tsx`
- `src/components/draggable-habit-card.tsx`
- `src/components/habit-checkin-control.tsx`
- `src/components/timer-habit-control.tsx`

Checks run:
- `npx vitest run src/app/habits/habits-data.test.ts src/app/profile/profile-data.test.ts` — 2 files / 6 tests passed
- `npm run test` — 48 files / 488 tests passed
- `npx tsc --noEmit` — clean
- `npm run lint` — 0 errors (16 pre-existing warnings); changed files lint clean
- `npm run build` — succeeded (`/habits` 39 kB route, 307 kB first load)
- Rendered HTML with the 12-habit demo database at 3999: **201,034 → 199,486
  bytes** at the same card count, and the RSC payload no longer contains habit
  descriptions (`description` only in the page meta tag). The payload shape did
  not change during the bounded-read revision, so this measurement stands.
- All four checks were re-run after the bounded-read and shared-types revision;
  the numbers above are from that run.
- Browser checks on `/habits` with the 12-habit demo database (run before the
  bounded-read revision; the loader's equivalence test covers that change): all
  12 cards
  rendered (binary, quantitative, timed, negative, weekly/specific-days/flexible
  schedules, rest-day badges, labels, freeze counts, progress); binary check-in
  toggled to Done/Undo and back; keyboard drag moved `Morning run` from 1/1 to
  1/2 and swapped `Read 30 min` into 1/1 (live region announced the move) and
  the position persisted after reload; quantitative `+1` on Drink water reached
  1/8 glasses; negative No sugar logged and undid a slip; timed Read 30 min
  started, paused, saved `00:01` and became Resume; habit link `a[href="/habits/1"]`
  present; a fresh load showed no console errors.
