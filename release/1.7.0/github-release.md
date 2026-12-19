# Habit Tracker 1.7.0

Suggested tag: `v1.7.0`
Release date: 2026-12-19

## Ready-to-paste GitHub release body

- **Faster as history grows** — profile and analytics metrics (XP, completed
  count, current streak, longest streak record) are now aggregated inside
  SQLite, and raw check-ins are read only for the windows each screen shows.
- **Cached pages, instant invalidation** — `/profile` and `/analytics` read
  through a 60-second in-process cache that every habit, check-in, freeze and
  import action clears immediately.
- **English by default, lighter client** — English is the default UI language
  and the only dictionary in the initial bundle; Russian loads on demand. The
  habit form loads when you open it.
- **Smaller desktop runtime** — the packaged app no longer carries the local
  `installer/` folder, `sharp`/libvips or TypeScript. Existing data is preserved
  and no database migration is required.

### Highlights

- **SQL lifetime metrics** — `src/db/profile-aggregates.ts` and
  `src/db/analytics-aggregates.ts` compute XP, completed habits, current streak
  and the all-time longest streak record in SQLite instead of walking every
  historical check-in in JavaScript. The pure engines in `src/lib/*` stay the
  oracle: integration tests compare the SQL against them on a real temporary
  database. All-time records include today and the in-progress week, so they
  match today's engine output.
- **Bounded reads** — analytics loads raw rows only back to its visible
  windows: the selected 7/30/90-day period, the fixed 90-day correlation and
  time-pattern blocks, and the 365-day heatmap (week-aligned when a weekly quota
  needs its first full ISO week). Negative-habit clean days are generated from
  the same bound. The habits page loads each card's today row plus only the
  history the current-streak walk needs, and cards now receive just the fields
  they render or act on (`HabitCardData`).
- **Page cache** — `src/lib/page-cache.ts` holds `/profile` and `/analytics`
  reads for 60 seconds. Successful Server Actions clear it, a generation counter
  refuses to store a stale in-flight load, and the cache is memory-only because
  packaged desktop resources are read-only. Writes made outside a request
  (Telegram bot) appear within the window.
- **English default** — `src/lib/ui-language.ts` returns `en` unless a language
  choice is stored and never rewrites it, so existing Russian users keep theirs.
  The pre-paint `html lang` attribute follows the same rule, Russian is fetched
  with a dynamic import on first selection, and a failed fetch falls back to the
  dictionary already in memory.
- **Lazy habit form** — `src/components/lazy-habit-form-dialog.tsx` loads the
  create/edit dialog through `next/dynamic` on first open; the wrapper stays
  mounted afterwards so the exit animation still plays.
- **Runtime contents contract** — `scripts/runtime-contents.mjs` prunes the
  `installer/` artifact, `sharp`/`@img` and `typescript` from the staged desktop
  runtime, and the desktop build fails if any of them survives.

### Added

- SQL aggregates for profile lifetime metrics and the analytics all-time
  longest streak record, verified against the pure engines.
- Shared current-streak walk in `src/db/current-streak.ts`, used by the profile
  loader and the habits page.
- Analytics loader seam (`src/app/analytics/analytics-data.ts`) covered by a
  SQLite integration test.
- 60-second in-process page cache for `/profile` and `/analytics` with
  action-driven invalidation.
- Lazy habit form dialog and on-demand Russian dictionary loading.
- Runtime contents contract plus `outputFileTracingExcludes` for
  `installer/` and the build-only package trees.

### Changed

- English is the default UI language; a stored choice is preserved.
- `/profile` and `/analytics` are no longer forced dynamic and read through the
  cache instead of recomputing every aggregate per request.
- Habit cards carry a trimmed payload, and today lookups use a per-habit date
  map instead of repeated array searches. Edit dialogs still receive the full
  habit when opened.
- The desktop runtime is smaller because trees it never executes are excluded.

### Fixed

- No user-visible fixes in this release; metrics, streaks and levels are
  unchanged.

### Breaking changes

None. Existing habits, check-ins, freezes, backups and desktop configuration are
preserved; no database migration is required.

### Upgrade notes

- Install the new desktop build over the existing installation, or use
  **Settings → Check for updates** once this release is published with the three
  assets below, tagged `v1.7.0` and marked **latest**.
- Web and source-checkout installations update in place as before.
- If you preferred Russian, your stored choice still applies. Fresh installs
  start in English; change it in Settings.

### Verification

- `npx tsc --noEmit` — passed
- `npm run lint` — passed (0 errors; 16 pre-existing warnings)
- `npm run test` — passed (50 files / 496 tests)
- `npm run build` — passed
- `npm run desktop:build` — passed; produced the signed NSIS installer, its
  `.sig`, the generated `latest.json`, and the portable `dist/` staging tree.
- Verified the staged runtime (`dist/resources`) contains no `installer/`,
  `sharp`, `@img` or `typescript` tree.
- The first desktop build attempt failed because a leftover 1.6.0 installer in
  `src-tauri/target/release/bundle/nsis` tripped the single-installer check;
  `verifyInstaller()` now picks the installer named after the version in
  `tauri.conf.json`, and the rerun completed.

## Assets to attach

| Asset | Size | SHA-256 | Platform / architecture |
| --- | --- | --- | --- |
| `installer/Habit Tracker_1.7.0_x64-setup.exe` | 33,056,179 bytes (31.52 MiB) | `146A093EDFB8A9E43B079EA943ADB8D0E4EC2ABB19DF4BCA5BD0F561AD4BCD80` | Windows x64 NSIS installer |
| `installer/Habit Tracker_1.7.0_x64-setup.exe.sig` | 444 bytes | `A405A73417C9F77ABAC5CC2B33332765A5190A962D057A3BFA437693EC954F5E` | Windows x64 updater signature |
| `installer/latest.json` | 709 bytes | `A1FDC15DA3F42EF31DD38B065B1723BCDE90B5B2486F937EE363CBCC5DCCC18F` | Windows x64 update feed |

`latest.json` points at
`https://github.com/h4rr0u/Simple-Habit-Tracker/releases/download/v1.7.0/Habit%20Tracker_1.7.0_x64-setup.exe`.
The build also stages a portable tree at `dist/` (`Habit Tracker.exe` plus
`resources/`); it is not part of the GitHub upload set.