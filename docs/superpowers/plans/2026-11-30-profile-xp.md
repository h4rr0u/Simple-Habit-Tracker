# Profile XP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `/profile` with history-derived XP, levels, completion/streak summaries, and localized navigation without changing the database schema.

**Architecture:** A pure `src/lib/xp.ts` engine receives all habits/check-ins/freeze histories and a deterministic `now`, and returns summary metrics. A read-only Server Component loads the full history; a client presentation component uses the existing language context. The sidebar links to the profile.

**Tech Stack:** Next.js 15.5.29 App Router, React 19.1, TypeScript 5, Drizzle/better-sqlite3, date-fns, Vitest, Tailwind theme tokens.

**Spec:** `SPEC.md`, section “Профиль, уровни и опыт” (appendix after existing backup/search spec).

## Global Constraints

- Windows PowerShell, Node.js v26.13.0 (project floor >=22.9.0); tests `npm test`, typecheck `npx tsc --noEmit`, lint `npm run lint`, build `npm run build`.
- `npm.cmd` is required for npm in PowerShell; git executable is `C:\Program Files\Git\cmd\git.exe` because the bare-name alias is broken.
- No DB schema/migration, dependency, backup-format, or habit-action changes.
- No XP writes: profile and calculations are read-only; use existing target and streak engines.
- All visible copy in RU/EN dictionaries; consume theme tokens, not hard-coded colors.
- Keep the existing `SPEC.md` progress section and completed checkboxes unchanged; tick new XP checkboxes only after GREEN PASS.

## Review Focus

- Negative weekly schedule must award one 10 XP unit only for a completed week with slips < quota; test quota-1 slips versus quota slips and unfinished week in Task 1.
- Negative day awards must exclude today, future dates, pre-creation dates and unscheduled days; test creation boundary and deterministic `now` in Task 1.
- Quantitative/timed values below target must yield no reward; above target still one 10 XP unit; test target boundary in Task 1.
- A level boundary must not lose cumulative XP or report a >100% progress value; test level 10/11 thresholds in Task 1.
- Freeze histories must be consulted without spending/persisting freezes, while archived habits contribute lifetime and historical but not current streak; test pure inputs in Task 1 and DB read-only behavior in Task 3.

---

### Task 1: Pure XP and level engine

**Files:**
- Create: `src/lib/xp.test.ts`
- Create: `src/lib/xp.ts`

**Interfaces:**
- Consumes: `Habit`, `Checkin`, `FreezeHistory`, `buildCompletionCheckins()`, `calculateCurrentStreak()`, `calculateLongestStreak()`.
- Produces: `calculateProfileStats(habits: Habit[], checkins: Checkin[], freezeHistories: ReadonlyMap<number, FreezeHistory>, now: Date): ProfileStats`.
- `ProfileStats`: `totalXp`, `level`, `xpIntoLevel`, `xpForNextLevel`, `progressPercent`, `completedCount`, `currentBestStreak`, `longestBestStreak` (all numbers).

- [ ] **Step 1: Write the failing test**

Create fixtures following `src/lib/habit-target.test.ts`. Cover empty input; daily positive completion; quant/timed under-target and above-target capped at one reward; per-habit 7/30/100 bonuses (max 150); thresholds 6/7; negative daily/specific/flexible completed units excluding current/future/pre-creation/non-due dates; negative weekly quota-1 vs quota slips and unfinished week; archived versus active summaries; freeze history input/read-only semantics; XP boundaries at 99/100/109/999/1000/1109/1110.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm.cmd test -- src/lib/xp.test.ts`
Expected: FAIL because `src/lib/xp.ts` / `calculateProfileStats` is missing; no unrelated setup failure.

- [ ] **Step 3: Implement `calculateProfileStats(...)` in `src/lib/xp.ts`**

Apply 10 XP per effective positive habit-day; for negative, derive completed units from the existing target helper but bound reward dates to completed local units; weekly negative earns one unit only for finished weeks with slips < quota. Add 50 XP once per habit for each longest-streak threshold 7/30/100. Exclude archived habits only from current-best streak. Level transition cost is `100 + 10 * floor((L - 1) / 10)` for transition out of level L; compute cumulative level boundaries without discarding XP.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm.cmd test -- src/lib/xp.test.ts`
Expected: all XP test cases PASS.

- [ ] **Step 5: Commit**

Before commit inspect `git status --short` and stage only Task 1 files; commit `step 1: add history-derived XP engine`.

### Task 2: Profile route, localized UI, sidebar

**Files:**
- Create: `src/app/profile/page.tsx`
- Create: `src/components/profile-view.tsx` (client component for `useLanguage()`)
- Modify: `src/components/app-sidebar.tsx`
- Modify: `src/locales/ru.json`
- Modify: `src/locales/en.json`

**Interfaces:**
- Consumes: `calculateProfileStats(...)` / `ProfileStats` from Task 1; existing `db`, `habits`, `checkins`, `listHabits`, `getFreezeHistories`, language provider.
- Produces: read-only `/profile` page and localized `nav.profile`, `profile.*` strings in both dictionaries.

- [ ] **Step 1: Add the `/profile` navigation item and dictionary entries**

Use an existing lucide icon, `TranslationKey`, and active path pattern in `app-sidebar.tsx`; add matching RU/EN keys for title, level, XP, progress, completed count, current/longest streak, and empty-history copy.

- [ ] **Step 2: Implement the read-only Server Component loader**

Load all habits including archived via `listHabits({ includeArchived: true })`; query checkins once for those IDs (skip query when empty), group by `habitId`, fetch `getFreezeHistories()`, call `calculateProfileStats`, and pass only serializable `ProfileStats` to the client view. Pin `now` once per request. Do not invoke freeze sync/write paths.

- [ ] **Step 3: Implement the localized profile presentation**

Use client `useLanguage()` because language is held in localStorage. Render one level/XP card with accessible progress semantics and three summary cards; use theme tokens and responsive `grid` utilities. Empty stats remain level 1 and zero summaries with translated explanatory copy.

- [ ] **Step 4: Verify focused checks**

Run: `npm.cmd test -- src/lib/xp.test.ts`; `npx tsc --noEmit`; `npm.cmd run lint`.
Expected: all exit 0; both dictionaries expose identical new keys and no schema/action files are changed.

- [ ] **Step 5: Commit**

Inspect status; stage only Task 2 files; commit `step 2: add localized profile page`.

### Task 3: Read-only integration and full verification

**Files:**
- Modify/create tests only if existing test coverage does not already exercise route data integration; use `src/db/queries.test.ts` patterns or a focused profile loader test.
- Modify `SPEC.md` only to tick this plan's relevant progress item after checker PASS and append Journal evidence.

**Interfaces:**
- Consumes: `/profile` route and `ProfileStats` from prior tasks.
- Produces: verified acceptance of `/profile` data loading and entire project checks.

- [ ] **Step 1: Add read-only integration coverage if not already covered**

Use isolated SQLite fixture, capture habits/checkins/freeze state before the profile loader, exercise data aggregation/loading, compare after; assert active/archive behavior and computed totals. Do not mock away the persistence boundary if the test claims DB immutability.

- [ ] **Step 2: Run full verification**

Run: `npm.cmd test`; `npx tsc --noEmit`; `npm.cmd run lint`; `npm.cmd run build`.
Expected: all four exit 0, full test count reported, no regressions.

- [ ] **Step 3: Manual UI check**

Run the app and inspect empty/nonempty `/profile`, RU/EN, themes/accents, 375 px and desktop. Confirm refresh does not alter DB/freeze records. Record any unverified item as “не проверено”; do not claim it passed.

- [ ] **Step 4: GREEN review and progress update**

Checker verifies full test suite, unchanged test hashes, typecheck/lint/build, route read-only behavior, and manual review evidence. Only on PASS tick completed XP checkboxes in `SPEC.md` and append dated Journal line.

- [ ] **Step 5: Commit verified step**

Before commit check git status; if unrelated preexisting changes exist, ask before staging. Stage only project files changed for the verified step and commit `step 3: verify profile XP feature`.
