# Windows desktop build

> Phase 6 packaging notes. The desktop shell is a Tauri 2 app in `src-tauri/`;
> this file covers how it is built, where files land, and how to install,
> upgrade and troubleshoot it.

## Prerequisites

Supported target: **Windows x64 only** (no arm64, no other OS).

- **Node 22 LTS (x64)** — the runtime bundled into the installer and used for
  the Next build. Set `HABIT_NODE22` to `node.exe` (or its install folder), or
  put it at `C:\node22\node.exe`. The current Node is accepted only when it is
  itself 22.x **and** x64. The orchestrator refuses to build with the system
  Node 26.
- **Rust** — rustup with host exactly `x86_64-pc-windows-msvc`
  (`rustup default stable-x86_64-pc-windows-msvc`). A fresh shell often lacks
  `%USERPROFILE%\.cargo\bin` on `PATH`; the script adds it itself, so no terminal
  setup is needed.
- **Visual Studio Build Tools** with *Desktop development with C++* (MSVC v143
  x64) and the **Windows 10/11 SDK**. `vswhere.exe` and the SDK headers are
  probed; missing pieces are reported before any build starts.
- **WebView2** — see [Installer behaviour](#installer-behaviour).

## Commands

`package.json` owns these; the scripts are just thin wrappers over
`scripts/build-desktop.mjs`.

| Command | What it does |
| --- | --- |
| `npm run desktop:dev` | `tauri dev` with `src-tauri/tauri.dev.conf.json` (no bundled resources/binaries, `npm run dev` as `beforeDevCommand`) |
| `npm run desktop:build` | full packaging: Next build, bot bundle, Tauri release, NSIS installer |
| `npm run desktop:build:fast` | same without the Telegram bundle (`node scripts/build-desktop.mjs --fast`) |

`node scripts/build-desktop.mjs [--fast] [--no-bundle]` can be run directly.
`--no-bundle` compiles the release exe and skips the installer, which is the
cheap smoke stage after Rust/UI changes.

The build works when launched from the package by the system Node 26: the
script resolves Node 22 itself, builds one normalized `PATH` (Node 22 first,
then `%USERPROFILE%\.cargo\bin` when present, then the inherited Windows `Path`),
and uses it both for its Rust/MSVC preflight and for every child — npm, Next
and the Tauri CLI, which is launched with the Node 22 `node.exe`.

## What the build touches

The repo is treated as read-only except for generated, git-ignored folders:

- `desktop/runtime/package/` — staged resources (`server.mjs`, `config.mjs`,
  `bot-status.mjs`, `app/` standalone server, `app/bot.mjs` unless `--fast`, `drizzle/`,
  `Node-LICENSE.txt`).
- `desktop/runtime/tauri.build.conf.json` — generated Tauri config passed with
  `--config`.
- `src-tauri/binaries/node-x86_64-pc-windows-msvc.exe` — exact Node 22 exe.
- `src-tauri/target/` — Cargo output (`CARGO_TARGET_DIR` is pinned to it, so a
  target triple does not add a path segment).
- `dist/` — portable distribution (`Habit Tracker.exe` + `resources/`).
- `installer/` — the single NSIS `*_x64-setup.exe`.

The root `node_modules`, `.next`, `data/` and `.env*` are never written. The
Next build runs in an isolated temp workspace (`.env*`, databases, `.next` and
`node_modules` excluded) populated from an explicit allowlist: `src/`,
`drizzle/`, `public/` (when present), `package.json`, `package-lock.json`,
`next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `components.json`.
It runs `npm ci`, `npm run build`, then `copyStandalone()` from
`scripts/copy-static.mjs`, loads `better-sqlite3` from the standalone tree
under Node 22 (ABI check), and stages the runtime as a separate
`desktop/runtime/package` folder so the default bot output
`desktop/runtime/bot.mjs` cannot race. Before Tauri runs, the stage is scanned:
any `.env*`, `*.db`/`*.sqlite*` or `.git` folder is a hard error, and the
unreachable `installer/`, `sharp`/`@img` (libvips) and `typescript` trees are
pruned and re-checked (`scripts/runtime-contents.mjs`) because no route uses
`next/image` and the standalone server embeds its config. Installer artifacts
still land in `installer/` separately.

Only `next build` gets its own environment: `DATABASE_URL=:memory:` and
`RUN_MIGRATIONS=0`, with any inherited `HABIT_*`, `MIGRATIONS_DIR` and
Telegram/donation variables removed. `src/db/index.ts` opens the database and
switches it to WAL at import time, and page-data collection runs in several
workers; a shared file database makes them fail with
`SqliteError: database is locked`. The packaged runtime still runs migrations
on its own. The Tauri CLI is launched with an explicit `--ci` flag and without
an inherited `CI` value, because clap only accepts `true`/`false` there.

## Why resources, not `frontendDist`

The Tauri CLI rejects a `frontendDist` that contains `node_modules` or
`src-tauri`, and it wants self-contained web assets. The shell therefore keeps
its tiny bootstrap page in `src-tauri/frontend/` and ships the server as
`bundle.resources`, mapped relative to `src-tauri/`:

| Source (generated) | Installed as |
| --- | --- |
| `../desktop/runtime/package/server.mjs` | `resources/server.mjs` |
| `../desktop/runtime/package/config.mjs` | `resources/config.mjs` |
| `../desktop/runtime/package/bot-status.mjs` | `resources/bot-status.mjs` |
| `../desktop/runtime/package/app` | `resources/app/` (`server.js`, `node_modules/`, `bot.mjs`) |
| `../desktop/runtime/package/drizzle` | `resources/drizzle/` (`meta/_journal.json` required) |
| `../desktop/runtime/package/Node-LICENSE.txt` | `resources/Node-LICENSE.txt` |

The map lives in the generated `desktop/runtime/tauri.build.conf.json`; it also
sets `bundle.windows.nsis.installerHooks` to `nsis/hooks.nsh` and
`installerIcon` to `icons/icon.ico`. The icon set is generated from
`src-tauri/icons/icon.svg` by `node scripts/build-ico.mjs` (PNG set, multi-size
ICO and `src/app/favicon.ico`), so change the SVG and regenerate instead of
editing the binaries.

## Outputs

After `npm run desktop:build` / `npm run desktop:build:fast`:

- Release exe (intermediate): `src-tauri/target/release/habit-tracker.exe`.
- Installer (intermediate): `src-tauri/target/release/bundle/nsis/` — exactly
  one `.exe`, expected well under 250 MB. Anything else fails `desktop:build`.
- `dist/` — portable distribution: `Habit Tracker.exe` plus `resources/`
  (`server.mjs`, `config.mjs`, `bot-status.mjs`, `app/`, `drizzle/`, `Node-LICENSE.txt`).
- `installer/` — the single `*_x64-setup.exe` copied from the NSIS bundle, plus
  (release builds only) its `.sig` and `latest.json`.

## In-app updates

`tauri-plugin-updater` + `tauri-plugin-process` are registered in
`src-tauri/src/lib.rs`; the frontend reaches them through the web-origin
capability (`updater:default`, `process:allow-restart`) that
`add_web_capability()` grants for the sidecar port. The endpoint and the public
key live in `plugins.updater` in `src-tauri/tauri.conf.json`; the pubkey there is
an empty placeholder and `scripts/build-desktop.mjs` injects the real one from
`TAURI_UPDATER_PUBKEY`.

`bundle.createUpdaterArtifacts` is enabled in the generated build config, so a
build with `TAURI_SIGNING_PRIVATE_KEY` set produces the signed NSIS updater
artifact (`*-setup.exe` + `.sig`). The script then stages the signed `.exe`, its
`.sig` and a generated `latest.json` (`version` from `tauri.conf.json`, one
`windows-x86_64` entry) into `installer/`. Without the key the step logs a skip
and no feed is written.

Key generation, env var names, the exact upload set and the manual old-version →
new-version verification steps are in `docs/release.md` ("Desktop updater
signing"). The asset named inside `latest.json` is the signed `.exe` itself:
the updater downloads and verifies the installer directly. The `latest.json`
builder is mirrored by the pure functions in `src/lib/update-feed.ts`.

## Installed layout

Per-user NSIS install (`installMode: currentUser`), so no elevation:

- Program: `%LOCALAPPDATA%\Habit Tracker\` — the exe and uninstaller sit at the
  top; all runtime files live under `resources/` (`server.mjs`, `config.mjs`,
  `bot-status.mjs`, `app/`, `drizzle/`, `Node-LICENSE.txt`). A previous install location is
  restored by the NSIS template on upgrades.
- Shortcut: Start menu, plus a desktop shortcut `Habit Tracker.lnk`
  (`NSIS_HOOK_POSTINSTALL` calls the template's own
  `CreateOrUpdateDesktopShortcut`, so it exists even for silent installs).
- User data: `%APPDATA%\HabitTracker\`
  - `config.json` (`telegramBot`, `autostart`; defaults are `false` / `true`,
    plus the saved Telegram token and bot identity when configured)
  - `.env` (optional keys; legacy `TELEGRAM_BOT_TOKEN` is still read as a fallback)
  - `data/habit-tracker.db` (WAL/SHM alongside)
  - `backups/`
  - `logs/app.log` (`[web]`, `[bot]`, `[supervisor]` lines; tokens redacted)

`autostart: true` is only the runtime config default; the installer never
writes an autostart entry. Tauri's autostart plugin writes
`HKCU\...\Run\HabitTrackerDesktop` only after the user enables the toggle in
Settings. Uninstall removes that value (not update mode) and keeps
`%APPDATA%\HabitTracker` untouched.

## Install, upgrade, uninstall

- **New install:** run the installer, optionally tick "Run Habit Tracker" on
  the finish page (stock NSIS checkbox; Tauri has no `runAfterFinish` option).
- **Manual upgrade:** run the newer installer over the existing install. The
  data directory is not touched; the database is migrated on first launch
  (`RUN_MIGRATIONS=1`). Do not uninstall first — that is only needed for a
  clean reinstall.
- **Uninstall:** Settings → Apps → Habit Tracker. Files/shortcuts/registry are
  removed; `%APPDATA%\HabitTracker` (habits, config, bot token, backups, logs)
  survives. Delete that folder manually only if the data is no longer wanted.
  The stock "delete app data" checkbox removes the bundle-id folders, not this
  directory.

The desktop build sets `experimental.isrFlushToDisk: false` (via
`HABIT_DESKTOP_BUILD=1`, set only for the isolated Next child in
`scripts/build-desktop.mjs`), so the installed resources stay read-only: no
`app/.next/server/route-cache` ISR bodies are written at runtime, and a plain
uninstall leaves nothing behind. Browser builds keep Next's default.

## First run and adopting existing data

On start the supervisor creates `%APPDATA%\HabitTracker\{data,backups,logs}`,
writes a default `config.json` only if absent, and copies a legacy database
only when `data/habit-tracker.db` does not exist yet. Sources, in order:

1. `HABIT_LEGACY_DATA_DIR\habit-tracker.db` (set by the packaged shell to the
   directory the old launcher was started from, when known);
2. `<resourceDir>\data\habit-tracker.db` (a copy placed next to the installed
   resources).

Nothing is scanned or discovered automatically: a desktop shortcut to an old
repo does not feed the app. If the old data lives elsewhere, copy it manually
and never overwrite an existing database:

```powershell
$src = "D:\OldRepo\data\habit-tracker.db"           # old repo data folder
$dst = "$env:APPDATA\HabitTracker\data"
New-Item -ItemType Directory -Force -Path $dst | Out-Null
if (Test-Path "$dst\habit-tracker.db") {
  Write-Host "Destination already exists - close the app and rename it first."
} else {
  Copy-Item $src "$dst\habit-tracker.db"
}
```

Stop the app before copying. The old copy is never modified; the import runs
through SQLite's online backup when the addon is available, with a plain copy
fallback. Existing user config/token: copy `%APPDATA%\HabitTracker\config.json`
or `.env` separately, again without overwriting.

## Legacy launchers

`legacy/start.bat`, `legacy/start.ps1`, `legacy/start-hidden.vbs`,
`legacy/update.bat`, `legacy/scripts/start.mjs`, `legacy/scripts/update.mjs`,
the `auto-launch` based autostart and `npm run start:all` remain in the repo,
marked legacy: they still work for a source checkout but are not part of the
desktop product. The desktop app does not use, patch or delete them.

## Telegram bot

The bot bundle is built from `scripts/build-bot.mjs` (`buildBot(outfile)`) and
staged as `app/bot.mjs`; `--fast` / `desktop:build:fast` omits it (the desktop
supervisor then has no bot child). In desktop Settings, create a bot with
[@BotFather](https://t.me/BotFather), paste its token into the Telegram card
and save. The app validates the token with Telegram before saving it locally.
Choose Restart app when prompted, then open the bot link and send `/start` to
bind the chat. The visible card refreshes its status about every five seconds.

Use Replace token to change the token, or Delete connection to remove the
token and chat binding. Deleting keeps habits and reminders, but reminders will
not be delivered. Once a token is saved, Details also offers manual chat ID
entry. A saved but disabled bot can be enabled from the card. If the bot fails,
the card suggests replacing the token for authentication failures or restarting
for other failures. Bot failures do not stop the web UI. Use a full build when
testing bot changes.

The token is stored in `config.json` and is not displayed after saving.
Legacy tokens in `%APPDATA%\HabitTracker\.env` remain readable; saving a
replacement, enabling a legacy token or deleting the connection removes the
`TELEGRAM_BOT_TOKEN` line from that file.

## Installer behaviour (WebView2)

`webviewInstallMode` is `embedBootstrapper`: the installer carries the small
bootstrapper and, on **Windows 10**, downloads the WebView2 runtime at install
time when it is missing, so the first install needs network access on such
machines. Windows 11 normally ships the runtime. The app itself is offline —
it only needs WebView2 already present. If the download fails, the installer
aborts; install the WebView2 Evergreen Runtime manually and rerun the
installer. No extra installers are produced.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `Node 22 LTS (x64) was not found` | Set `HABIT_NODE22` or install the x64 build to `C:\node22`; system Node 26 is rejected on purpose |
| `Rust ... missing` / MSVC / SDK message | Install rustup MSVC toolchain and VS Build Tools with C++ + Windows SDK |
| `@tauri-apps/cli is missing` | `npm ci` in the repo root |
| `better-sqlite3` ABI error | The workspace was installed with the wrong Node; delete the temp workspace and rebuild with Node 22 |
| Installer aborts on WebView2 | No network to the bootstrapper; install the Evergreen Runtime manually |
| Window opens blank | Check `%APPDATA%\HabitTracker\logs\app.log` for `[web]` startup errors |
| Old habits missing | Data was not adopted; copy `habit-tracker.db` manually (above) |
| Bot silent | Check the Telegram card for status and suggested action; `--fast` builds omit `app/bot.mjs` |
