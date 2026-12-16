# Habit Tracker 1.5.0

Suggested tag: `v1.5.0`
Release date: 2026-12-17

## Ready-to-paste GitHub release body

- **Guided Telegram setup in the Windows desktop app** — create a bot with
  @BotFather, paste its token into Settings, validate it with Telegram, restart
  when prompted, then bind your chat with `/start`.
- **Live connection status** — the Telegram card refreshes about every five
  seconds while Settings is visible, showing pending restart, awaiting binding,
  connected, or a failure with the next action to take.
- **Safe connection management** — replace or delete the bot connection, enable
  a saved token, or enter a chat ID manually in Details; habits and reminders
  are kept when you disconnect.
- Existing data is preserved; no database migration is required. The browser /
  source-checkout Telegram flow is unchanged.

### Highlights

- **Guided desktop Telegram setup** — paste a masked token, validate it with
  Telegram's `getMe` before saving, and restart explicitly to apply it. The
  token is stored locally in `config.json` and never shown again.
- **Awaiting binding and live status** — after restart the card shows the bot
  username, a link that opens the bot in Telegram, and the `/start` hint; it
  then switches to Connected on its own once the chat is bound.
- **Replace and delete connections** — replacing a token validates the new one
  first; the same bot keeps the bound chat while a different bot unbinds it.
  Deleting removes the token and binding while preserving habits and reminders.
- **Visible failures** — a running bot that fails or whose token is rejected is
  reported on the card with a cause and a suggested action, while the web app
  keeps running.

### Added

- Guided Telegram setup in desktop Settings: validate and save a bot token,
  restart to apply it, and bind a chat with `/start`.
- Desktop controls to replace or delete a connection, enable a saved token and
  enter a chat ID manually in Details.
- Token validation distinguishes Telegram rejection from network failures;
  failed validation leaves the existing connection intact.
- Desktop setup stores the token locally in `config.json` and migrates legacy
  `.env` tokens when enabled. Replacing a token for the same bot preserves the
  bound chat; switching bots requires binding again.

### Changed

- The desktop Telegram card refreshes connection status while visible and
  reports bot failures with a suggested next action.
- Connection state is derived on the server from saved configuration, the
  startup snapshot and the chat binding; polling pauses while the page is
  hidden and never returns the token.
- The browser deployment keeps its existing `.env` and manual chat ID setup.

### Fixed

- Running desktop bot failures no longer disappear silently: the card now
  explains what happened and offers the relevant action (replace token for
  authentication failures, restart for other failures).
- Stale Telegram status after a restart or `/start` now updates without a
  manual page reload.

### Breaking changes

None.

### Upgrade notes

- No database migration is required; existing data and desktop configuration
  are preserved.
- Legacy tokens in `%APPDATA%\HabitTracker\.env` remain readable. Saving a
  replacement, enabling a legacy token or deleting the connection removes the
  `TELEGRAM_BOT_TOKEN` line from that file.
- Install the new build over the existing desktop installation, or use the
  in-app update check once this release is published with the three assets
  below, tagged `v1.5.0` and marked **latest**.
- Web / source-checkout installations upgrade in place as before; the web
  Telegram card is unchanged.

### Verification

- `npx tsc --noEmit` — passed
- `npm run lint` — passed (0 errors; 16 pre-existing warnings)
- `npm run test` — passed (35 files / 403 tests)
- `npm run build` — passed
- `npm run desktop:build` — passed with Node 22.23.5; produced the signed NSIS
  installer, its `.sig`, the generated `latest.json`, and the portable `dist/`
  staging tree.

## Assets to attach

Upload these three files to the GitHub Release, keeping the exact built names:

| Asset | Size | SHA-256 | Platform / architecture |
| --- | --- | --- | --- |
| `installer/Habit Tracker_1.5.0_x64-setup.exe` | 40,671,932 bytes (38.79 MiB) | `423BF225A92283C441B1A90DCD44AF3B56CF6C617691275A6B6E2C7035219950` | Windows x64 NSIS installer |
| `installer/Habit Tracker_1.5.0_x64-setup.exe.sig` | 444 bytes | `359D12BB22340645C0D5686671845090E52E0B9DCAB3A3686406439E2541A3F0` | Windows x64 updater signature |
| `installer/latest.json` | 709 bytes | `4FA2393D374482DFF5BF672A8FE4D1AA88D3E5624BBAAC849950BB9ACAC9908E` | Windows x64 update feed |

`latest.json` points at
`https://github.com/h4rr0u/Simple-Habit-Tracker/releases/download/v1.5.0/Habit%20Tracker_1.5.0_x64-setup.exe`.
The build also stages a portable tree at `dist/` (`Habit Tracker.exe` plus
`resources/`); it is not part of the GitHub upload set.
