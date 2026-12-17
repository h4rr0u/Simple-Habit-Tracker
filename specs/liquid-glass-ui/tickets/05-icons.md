# 05: Icons: source-of-truth SVG → ICO/favicon + installer wiring

**What to build:** the glass app icon (already designed as
`src-tauri/icons/icon.svg`) becomes the single source of truth with a repeat
-able pipeline: generate the PNG set + multi-size `icon.ico` from the SVG
(`scripts/build-ico.mjs` + sharp-cli), refresh `src/app/favicon.ico`, and keep
NSIS `installerIcon: "icons/icon.ico"` wired in `tauri.conf.json` and the
desktop build config generator. Desktop build shows the new mark for the app
exe, the installer and the taskbar/window.

**Blocked by:** None (independent of the CSS tickets; can start immediately).

**Status:** open

- [ ] Icon pipeline documented in the icon script header (regenerate command
      sequence) and reproducible from `icon.svg` alone.
- [ ] `favicon.ico` equals the generated `icon.ico` (32px+ embedded).
- [ ] `installerIcon` present in both `tauri.conf.json` and the generated
      build config path (`scripts/build-desktop.mjs`).
- [ ] One `npm run desktop:build:fast` run: Explorer shows the new icon for
      `habit-tracker.exe` and the installer (Owner-verified screenshot).
- [ ] All four checks pass (desktop build itself is not part of the gate).

## Result

