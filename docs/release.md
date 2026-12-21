# Release & versioning

> Moved from `AGENTS.md`. How the version is stored, changelog rules, and the
> full v1.1.0 release/publication record.

## Versioning

The canonical version lives in `version` in `package.json` for the web app;
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` mirror it for the desktop
build (see the table below). The UI reads it through `src/lib/version.ts`
(`APP_VERSION` / `APP_VERSION_LABEL`), and the README badges use the
`shields.io/github/package-json/v` endpoint, so the web side of a release bump
only edits `package.json` + `CHANGELOG.md`.

The desktop shell carries the same number twice more, because Cargo and Tauri
cannot read `package.json`:

| File | Field |
| --- | --- |
| `package.json` | `version` — canonical, read by the UI |
| `src-tauri/tauri.conf.json` | `version` — the NSIS installer/registry version and the updater `latest.json` version |
| `src-tauri/Cargo.toml` | `[package] version` — must match, else the updater compares the wrong build |

All three are hand-synced in the release checklist below; `src-tauri/Cargo.lock`
follows on the next `cargo build` (a lock edit by hand is not a release step).

### Release checklist (desktop included)

1. `package.json` → `version` (canonical).
2. `src-tauri/tauri.conf.json` → `version` — same value.
3. `src-tauri/Cargo.toml` → `[package] version` — same value.
4. `CHANGELOG.md` → dated `## [x.y.z]` section; tag `x.y.z` (bare
   version — the updater download URL uses it as-is).
5. If `src-tauri/icons/icon.svg` changed, regenerate the icon set with
   `node scripts/build-ico.mjs` (PNGs, ICO and `src/app/favicon.ico`).
6. `npm ci && npx tsc --noEmit && npm run lint && npm run test && npm run build`.
7. `npm run desktop:build` with the env below, then upload the artifacts.

### Desktop updater signing

The in-app updater is `tauri-plugin-updater` (v2); it reads `plugins.updater`
from `src-tauri/tauri.conf.json`:

- endpoint: `https://github.com/h4rr0u/Simple-Habit-Tracker/releases/latest/download/latest.json`
  — so whichever release is marked *latest* must carry `latest.json`;
- `pubkey` is committed as an **empty placeholder**; JSON has no comments, this
  doc is the note. Never fill it in the repo — it is injected at build time.

One-time key setup (maintainer machine, never committed):

```powershell
npx @tauri-apps/cli signer generate -w $env:USERPROFILE\.tauri\habit-tracker.key
```

The command prints the public key and writes the private key (plus a `.pub`
sibling). Keep the private key out of the repository. A lost key means existing
installs can never verify another build and users must reinstall manually.

Release build:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $env:USERPROFILE\.tauri\habit-tracker.key -Raw
$env:TAURI_UPDATER_PUBKEY      = "<public key printed by signer generate>"
npm run desktop:build
```

`scripts/build-desktop.mjs` injects `pubkey` from `TAURI_UPDATER_PUBKEY` into the
generated `desktop/runtime/tauri.build.conf.json` (the committed config stays
placeholder-only). With `TAURI_SIGNING_PRIVATE_KEY` present the Tauri CLI emits
and signs the NSIS installer; the script then copies the signed
`*_x64-setup.exe` + its `.sig` into `installer/` and writes
`installer/latest.json` — `version` from `src-tauri/tauri.conf.json`, `pub_date`,
and one `windows-x86_64` entry whose `url` is
`.../releases/download/<version>/<exe>` and whose `signature` embeds the
base64 signature straight from the `.sig`. The tag is the bare version (no
leading `v`), and GitHub stores the NSIS file name with spaces replaced by dots
(`Habit Tracker_...exe` → `Habit.Tracker_...exe`); `scripts/updater-feed.mjs`
builds the URL in that published form. An unsigned build skips the feed and
logs it, so a release can never publish an unverifiable `latest.json`.

Upload these **three** files to the GitHub Release: `*_x64-setup.exe`,
`*_x64-setup.exe.sig`, and `latest.json`. The updater fetches only `latest.json`
and the `.exe` (the signature lives inside `latest.json`); the `.sig` is kept on
the release for manual verification. Older v1 builds shipped a `*.nsis.zip` +
`.sig` pair instead — v1.4.0 uses the signed `.exe` directly.

Manual verification (CI cannot build the desktop app):

1. Install an older build (e.g. `v1.3.0`).
2. Publish the newer release with the three files and mark it *latest*.
3. Start the old install: the update prompt appears, the updater downloads the
   signed `.exe`, verifies the signature, restarts, and the app reports the new
   version.
4. Retest with the network blocked: the check fails quietly, no dialog loop.


`CHANGELOG.md` is the single source of release history. It follows
[Keep a Changelog](https://keepachangelog.com/) and Semantic Versioning: every
release adds a dated `## [x.y.z] - YYYY-MM-DD` section with `Added` / `Changed`
/ `Fixed` (plus `Removed` when applicable) before the previous one. The project
moved from **v1.0.0** to **v1.1.0** on 2026-11-22; the `1.0.0` entry stays at
the bottom of the file as the initial release.

Historical code-audit reports (files named `Code Audit … .txt` and similar
archives) keep their original draft numbering and are **not** renamed — that
numbering came from the internal draft phase and never described a public
release. The public line is v1.0.0 → v1.1.0 → … Do not rewrite the draft number
inside those archives; do replace it in live code, docs, badges and release
notes.

### Release 1.1.0

- `package.json` + `package-lock.json` (`version` and `packages[""].version`)
  both read `1.1.0`; `node -p "require('./package.json').version"` is the
  acceptance check.
- `package.json` also carries the publishing metadata: `description` (one English
  sentence), `keywords`, `author`, `license: "MIT"` (matching `LICENSE`),
  `repository` / `bugs` / `homepage` pointing at
  `github.com/h4rr0u/Simple-Habit-Tracker`, and `engines.node: ">=22.9.0"`
  (same floor as `CONTRIBUTING.md` and the CI `node-version: 22`). `private:
  true` stays — the app is distributed as a repository, not as an npm package.
  `npm install --package-lock-only` mirrors `license` into
  `package-lock.json`'s root entry; that single line is expected, do not drop it.
- The sidebar footer renders `APP_VERSION_LABEL` (`v1.1.0`) next to the app
  name — `src/app/layout.tsx` passes it into `AppSidebar`. No other component
  hardcodes a version string.
- README badges use the dynamic `shields.io/github/package-json/v` endpoint, so
  they follow `package.json` and never need a manual edit.
- `start.bat` / `update.bat` / `.github/workflows/ci.yml` carry no version
  literal; `scripts/update.mjs` only reads `git --version`.
- `package-lock.json` legitimately contains third-party dependency versions in
  the 1.2/1.3 range (Radix packages, for example). Those are dependency pins,
  not the app version — never "normalize" them.
- Cleanup pass before the release: no `console.log` / `debugger` / `TODO` in
  `src` except the intentional daemon status logs in `src/bot/*`, no orphan
  components, no unused dependencies (`react-day-picker` was removed together
  with `ui/calendar.tsx`), and no tracked build artifacts or databases. `.gitignore`
  covers `.turbo/`, `.idea/`, `.vscode/`, `Thumbs.db`, `*.sqlite`, `*.sqlite3`
  and `*.db-journal`; `.env.example` stays committed (see the feature-history
  entry below for the exact list).
- Docs 1.1.0: README почищен (дубль бота удалён), ссылки проверены. `README.md`
  and `README.ru.md` each have exactly one Telegram-bot section (the install
  walkthrough now points to it instead of repeating the token setup) and a
  `Contents` / `Содержание` TOC that matches the headings; the RU developer
  heading is `## Локальный запуск` so a literal `[Бб]от` heading grep returns
  one hit. All repository URLs point to `h4rr0u/Simple-Habit-Tracker`; the
  feature list covers analytics (CSV/PDF, correlations, weekday/time-of-day,
  12/36/60-month trends), templates, categories/tags, the 4-column grid, motion,
  five accents + density, Windows launchers and DonationAlerts. Install and
  update instructions were verified against `package.json`, `start.bat`,
  `update.bat` and `scripts/*.mjs`; screenshots in `docs/screenshots/` exist.
  The stale `RELEASES_URL` in `scripts/update.mjs` now points to
  `h4rr0u/Simple-Habit-Tracker` as well, and the `CHANGELOG.md` link definitions
  use the same repository name.
  `LICENSE` (2026, MIT), `.env.example` (TELEGRAM_BOT_TOKEN, DONATION_URL,
  WEB_APP_URL, DATABASE_URL, NO_COLOR) and `CONTRIBUTING.md` (Node.js ≥ 22.9)
  are current. `CHANGELOG.md` documents the v1.1.0 release and is the file to
  extend for every future version.

### Релиз 1.1.0 — публикация

Подготовка к публикации выполнена локально на ветке `release/1.1.0`. Агент
готовит репозиторий и **не публикует** его: тег `v1.1.0` создан аннотированным
и остаётся локальным, GitHub Release не создан, ветка не запушена и не влита в
`main`. Черновик тела релиза — `.github/release-notes/v1.1.0.md` (ссылки внутри
абсолютные, чтобы файл работал и как Markdown в репозитории, и как тело GitHub
Release, где относительные пути ломаются).

Чек-лист публикации (`[x]` — проверено локально 2026-11-22, `[ ]` — остаётся
за человеком при публикации):

- [ ] CI зелёный на `release/1.1.0` — единственный открытый пункт, см. ниже
- [x] `CHANGELOG.md` содержит `[1.1.0]` с датой
- [x] `package.json` → `version` = `1.1.0`
- [x] README (RU/EN) без дубля бота, версия `1.1.0`
- [x] Тег `v1.1.0` создан (аннотированный, локально)
- [x] Release Notes готовы
- [x] `.env.example` актуален
- [x] Нет секретов в репозитории (`git grep`)
- [x] Скриншоты из README существуют
- [x] БД, `.env` и `node_modules` не в git
- [x] `npm ci && npm run build` с нуля — ok

Что уже проверено локально (Node 26.13.0, npm 11.20.0, Windows 11):
`npm ci`, `npx tsc --noEmit`, `npm run lint`, `npm test` (18 файлов / 248
тестов), `npm run build`, `npm run db:migrate` на пустой БД, dev- и
prod-сервер на `/`, `/habits`, `/analytics`, `/analytics/print`, `/settings`
(`/dashboard` не существует — дашборд это `/`), CSV-экспорт во всех шести
комбинациях `period × lang` (BOM + `sep=;` для RU), блок `@media print` в
собранном CSS, старт бота с реальным токеном, поиск секретов `git grep`,
`git ls-files`. Вне CI и вручную: визуальная проверка 5 акцентов × 2 темы,
диалог печати в PDF, двойной клик по `start.bat` / `update.bat`, интерактивные
сценарии бота (`/start`, напоминание, инлайн-отметка).

**Ограничение CI:** `.github/workflows/ci.yml` триггерится только на
`push: main` и `pull_request`, поэтому на push в `release/1.1.0` проверки не
запустятся. Первый пункт чек-листа закрывается после PR в `main` (или после
ручного добавления ветки в триггер — это отдельное изменение, не часть
релизной подготовки).

**Порядок публикации (делает человек после ревью):**

1. `git push origin release/1.1.0`
2. `git push origin v1.1.0`
3. `gh release create v1.1.0 --title "Habit Tracker v1.1.0" --notes-file .github/release-notes/v1.1.0.md` (или вставить файл в UI)
4. Merge `release/1.1.0` → `main`

