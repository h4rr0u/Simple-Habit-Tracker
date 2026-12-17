# 05: Icons: source-of-truth SVG → ICO/favicon + installer wiring

**What to build:** the glass app icon (already designed as
`src-tauri/icons/icon.svg`) becomes the single source of truth with a repeat
-able pipeline: generate the PNG set + multi-size `icon.ico` from the SVG
(`scripts/build-ico.mjs` + sharp-cli), refresh `src/app/favicon.ico`, and keep
NSIS `installerIcon: "icons/icon.ico"` wired in `tauri.conf.json` and the
desktop build config generator. Desktop build shows the new mark for the app
exe, the installer and the taskbar/window.

**Blocked by:** None (independent of the CSS tickets; can start immediately).

**Status:** done

- [x] Icon pipeline documented in the icon script header (regenerate command
      sequence) and reproducible from `icon.svg` alone.
- [x] `favicon.ico` equals the generated `icon.ico` (32px+ embedded).
- [x] `installerIcon` present in both `tauri.conf.json` and the generated
      build config path (`scripts/build-desktop.mjs`).
- [ ] One `npm run desktop:build:fast` run: Explorer shows the new icon for
      `habit-tracker.exe` and the installer (Owner-verified screenshot).
- [x] All four checks pass (desktop build itself is not part of the gate).

## Result

Completed the icon pipeline that was partially staged in the working tree.

- `scripts/build-ico.mjs` rewritten so `icon.svg` is the only input: its
  header documents the regenerate sequence (`node scripts/build-ico.mjs`) and
  outputs. Using the `sharp` module installed with Next.js it renders
  `32x32.png`, `128x128.png`, `128x128@2x.png` (256) and `icon.png` (512),
  assembles `icon.ico` with 16/32/48/64/128/256 PNG entries, and copies it
  byte-for-byte to `src/app/favicon.ico`. Re-running it reproduces the
  existing assets byte-identically.
- `installerIcon: "icons/icon.ico"` was already wired in
  `src-tauri/tauri.conf.json` and in `writeTauriConfig` in
  `scripts/build-desktop.mjs`; kept and contract-tested. The generated
  `desktop/runtime/tauri.build.conf.json` carries the same value.
- Removed the temporary debug helper `scripts/check-installer-icon.mjs`
  (hardcoded temp directory, not part of the pipeline).
- Added `src/app/icon-pipeline-contract.test.ts` (5 contracts, red on the old
  script first): multi-size PNG-embedded ICO, favicon parity, Tauri PNG
  dimensions, script header/single SVG input, both `installerIcon` seams.

Files touched:

- `scripts/build-ico.mjs` (rewritten), `scripts/check-installer-icon.mjs`
  (deleted)
- `src/app/icon-pipeline-contract.test.ts` (new)
- `src-tauri/icons/{icon.svg,icon.ico,icon.png,32x32.png,128x128.png,128x128@2x.png}`
- `src/app/favicon.ico`
- `scripts/build-desktop.mjs`, `src-tauri/tauri.conf.json`
- ticket markdown

Checks:

- `npx vitest run src/app/icon-pipeline-contract.test.ts` — 5/5 passed
- `npm run test` — 42 files, 439 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 18 pre-existing warnings (prototype leftovers)
- `npm run build` — succeeded

Manual verification: the `desktop:build:fast` output staged earlier in this
ticket's working tree (`dist/Habit Tracker.exe` and the 1.5.0 NSIS installer,
built after the `installerIcon` wiring; no bot bundle staged) was inspected by
extracting the associated icon from both executables — both show the new
glass tile/ring/check mark and match `32x32.png`. Not verified: the Owner's
Explorer screenshot of the exe and installer (left as the Owner's visual
sign-off; the build artifacts are in `dist/` and `installer/`).

Review follow-up:

- Contract test now reads `src-tauri/icons/icon.svg` itself (exists, `<svg>`
  root, 512 viewBox) instead of only grepping script text; the untracked
  `icon.svg` and `icon.png` must be included in the commit.
- Criterion 4 is unchecked while the Owner's Explorer screenshot is pending;
  the agent-side icon extraction from both built executables is recorded above.
- `sharp` stays an undeclared direct import on purpose: it is Next.js's
  lockfile-pinned dependency and `AGENTS.md` forbids package-lock edits outside
  a release bump. The script header now states that provenance explicitly.
- `src/components/prototype/` remains untouched (untracked throwaway files);
  its removal belongs to ticket 06 and it must not be swept into this commit.

