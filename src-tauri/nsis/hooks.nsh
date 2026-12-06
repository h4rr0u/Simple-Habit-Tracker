; Habit Tracker NSIS installer hooks (bundled by tauri's nsis bundler).
;
; Referenced from the generated build config as `bundle > windows > nsis >
; installerHooks`. Hooks are optional macros; tauri inserts only the ones that
; exist, so this file must stay limited to the four supported names.
;
; Verified against tauri-bundler 2 (crates/tauri-bundler/src/bundle/windows/
; nsis/installer.nsi): POSTINSTALL is inserted after files, registry keys and
; the start-menu shortcut are in place; POSTUNINSTALL is inserted after files,
; shortcuts and registry entries are removed.

; Always lay down the desktop shortcut. The stock finish page offers it as a
; pre-checked checkbox (MUI_FINISHPAGE_SHOWREADME) and the silent path creates
; it too, but POSTINSTALL makes it unconditional. CreateOrUpdateDesktopShortcut
; is idempotent and returns early in update mode or with "/NS" (no shortcut).
;
; The "Run Habit Tracker" checkbox on the finish page is the stock NSIS default
; (MUI_FINISHPAGE_RUN); tauri has no `runAfterFinish` option, so nothing here
; changes it.
!macro NSIS_HOOK_POSTINSTALL
  Call CreateOrUpdateDesktopShortcut
!macroend

; Remove only the desktop build's own autostart value. The runtime writes
; `HabitTrackerDesktop` through tauri-plugin-autostart (see src-tauri/src/lib.rs);
; the legacy launcher used a different entry and is not touched here.
;
; Skip update mode so a re-install keeps the user's current choice. The
; uninstaller never deletes %APPDATA%\HabitTracker (user data, config, bot
; token, logs, backups) — only the stock "delete app data" checkbox removes the
; bundle-identifier folders, not that data directory.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "HabitTrackerDesktop"
  ${EndIf}
!macroend
