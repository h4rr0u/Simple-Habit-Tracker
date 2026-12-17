# Habit Tracker 1.6.0

Suggested tag: `v1.6.0`
Release date: 2026-12-18

## Ready-to-paste GitHub release body

- **Liquid-glass redesign** — every card, dialog, select and button now shares
  one frosted-glass skin, with a rebalanced light theme and the same language in
  dark mode.
- **Bento dashboard** — a progress-ring hero, two glass stat circles (freezes
  and best streak) and capsule habit rows in a responsive two-column grid.
- **Glass sidebar, splash and icon** — a square-button navigation rail with a
  usable collapsed mode, a phased splash screen on web and desktop, and a new
  app/installer icon drawn from a single SVG source.
- Existing data is preserved; no database migration is required. This release
  changes presentation only.

### Highlights

- **One glass layer** — `src/app/glass.css` defines the glass tokens, primitives
  and the `data-slot` skin for shadcn surfaces, so pages inherit the look without
  page-level overrides. The light theme uses a toned cool-grey canvas, glass
  lighter than the canvas, white edge highlights and cool ambient shadows; the
  dark theme keeps foreground-mixed shadows.
- **Bento dashboard** — the daily progress ring anchors a hero tile, freezes and
  best streak become `size-16` glass circles, and habits render as capsule rows
  in a two-column grid. The existing check-in controls and optimistic updates are
  unchanged.
- **Glass sidebar** — 3rem square navigation buttons, a hover lift and a
  glass-pill active state; collapsing to icons still works.
- **Phased splash screen** — the tile rises and wobbles, the check drops, the
  wordmark fades in, and the pane un-blurs into the app. Reduced motion skips the
  splash entirely.
- **New icon pipeline** — `src-tauri/icons/icon.svg` is the single source;
  `scripts/build-ico.mjs` generates the PNG set, multi-size ICO and favicon, and
  NSIS uses the ICO as the installer icon.
- **Shared motion presets** — springs and transitions live in
  `src/lib/motion.ts`; `useGlassMotion()` applies the entrance through a
  hydration-safe reduced-motion hook.

### Added

- Liquid-glass skin for cards, buttons, dialogs and selects in both themes.
- Bento dashboard with a progress-ring hero, freeze/best-streak stat circles and
  capsule habit rows in a two-column grid.
- Glass sidebar rail with square nav buttons and a collapsed icon mode.
- Phased splash screen for the web cold load and the desktop shell.
- Glass app/installer icon generated from one SVG, plus a matching favicon.
- Shared motion presets and the `useGlassMotion()` entrance helper.

### Changed

- The light theme now uses a toned cool-grey canvas with lighter glass, white
  edge highlights and cool ambient shadows.
- Dialogs, selects, the checkbox, completion glow and check-in icon consume the
  shared presets; select content opens with a spring.
- README, changelog, theming/architecture notes and screenshots are updated for
  the new interface.

### Fixed

- Animation initial state is identical on the server and the first client
  render, removing the reduced-motion hydration mismatch.
- Reduced-motion users get opaque surfaces without `backdrop-filter`, no splash,
  and select content at its final opacity and transform immediately.

### Breaking changes

None.

### Upgrade notes

- No database migration is required; existing habits, check-ins, backups and
  desktop configuration are preserved.
- Install the new build over the existing desktop installation, or use
  **Settings → Check for updates** once this release is published with the three
  assets below, tagged `v1.6.0` and marked **latest**.
- Web and source-checkout installations update in place as before.
- The UI is a presentation change only; there are no new settings or data
  fields.

### Verification

- `npx tsc --noEmit` — passed
- `npm run lint` — passed (0 errors; 16 pre-existing warnings)
- `npm run test` — passed (43 files / 444 tests)
- `npm run build` — passed
- Screenshots regenerated at 1920 px from the demo dataset against the production
  build, then copied into `docs/screenshots/`.
- `npm run desktop:build` — passed with Node 22.23.5; produced the signed NSIS
  installer, its `.sig`, the generated `latest.json`, and the portable `dist/`
  staging tree.

## Assets to attach

Upload these three files to the GitHub Release, keeping the exact built names:

| Asset | Size | SHA-256 | Platform / architecture |
| --- | --- | --- | --- |
| `installer/Habit Tracker_1.6.0_x64-setup.exe` | 40,740,206 bytes (38.85 MiB) | `8B6294EE13D05E73D28870F804A40C13C1F7A15EB926971C611F4C24228FE4CD` | Windows x64 NSIS installer |
| `installer/Habit Tracker_1.6.0_x64-setup.exe.sig` | 444 bytes | `5670463F13C826327B2E591F467AB50FB2AEFAC04FBA23916C2C2EBE25195833` | Windows x64 updater signature |
| `installer/latest.json` | 709 bytes | `6D3429088740358FAB115DF9239C24EA87C24683D14BDD80D348405215A28013` | Windows x64 update feed |

`latest.json` points at
`https://github.com/h4rr0u/Simple-Habit-Tracker/releases/download/v1.6.0/Habit%20Tracker_1.6.0_x64-setup.exe`.
The build also stages a portable tree at `dist/` (`Habit Tracker.exe` plus
`resources/`); it is not part of the GitHub upload set.