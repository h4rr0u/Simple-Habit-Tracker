# 04: Report running bot failures

**What to build:** The desktop bot process distinguishes running, auth failure (Telegram rejected the token), and other failure (network or Telegram unreachable, crash, reminder-cron startup failure) and reports its status — including a crash or token revocation after a successful start — to the desktop web process through a local runtime status channel that never exposes the token. The supervisor keeps the web app running and still emits the existing bot-error signal once on failure. The settings card shows **Failed to start** with the cause; the primary action is "Replace token" for an auth failure and "Restart app" for other failures, with no endless automatic retries; "Delete connection" stays available.

**Blocked by:** 02 Bind the chat after restart; 03 Replace and delete the bot connection

**Status:** done

- [x] Auth rejection at startup and a crash after a successful start both surface as "Failed to start" with the auth-failure cause in the derived state.
- [x] Network/timeout, reminder-cron startup, and other process failures surface as "Failed to start" with the non-auth cause and a "Restart app" suggestion.
- [x] The web server stays up, the existing bot-error signal is still emitted exactly once, and the token never appears in status data, stdout, logs, or HTTP responses.
- [x] The bot entry and supervisor wire the status reporting, verified through the existing injected-loader, stub-child, and real-fork test seams.
- [x] The card's Failed-to-start actions are verified against manual scenarios in the desktop app.

## Result

Implemented ticket 04 at the bot-entry, supervisor, status-derivation, and settings-card seams. Manual Failed-to-start card scenarios were checked against a local desktop-managed settings server (`HABIT_DESKTOP=1`, temporary data dir, real `config.json`/`bot-status.json`) in both Russian and English.

**What changed**
- Added `desktop/bot-status.mjs`: atomic `<dataDir>/bot-status.json` runtime status channel carrying only `{ state: "running" }` or `{ state: "failed", failureKind: "auth" | "other" }` (fixed fields only, never the token), with write/read/clear helpers.
- `desktop/bot-entry.mjs` now reports `running` after authentication and reminder-cron startup, `failed`/`auth` when Telegram rejects the token at startup or during long polling, and `failed`/`other` for network/authentication-unreachable, unusable token, reminder-cron, and later process failures. Status writes are injectable via `reportStatus` for tests and default to the data-dir file when `HABIT_DATA_DIR` is set; status-reporting errors never take the bot down. Shutdown stays idempotent and does not overwrite a failure.
- `src/bot/index.ts` `startBot` accepts optional `{ onFailure }` so the desktop entry reports long-polling failures (including token revocation) before exiting; legacy callers still exit directly as before.
- `desktop/server.mjs` clears stale status at session start, emits `HABIT_EVENT bot_error` at most once per session (deduped across spawn `error` + `exit`), keeps the web child running, and records `failed`/`other` on a bot crash while preserving an explicit `failed`/`auth` status written by the bot.
- `src/lib/desktop-config.ts` reads the validated runtime status file. `src/lib/telegram-connection.ts` adds `failedToStart` with optional `failureKind`; precedence stays `pendingRestart` → `noToken` → `savedTokenDisabled` → `failedToStart` → `awaitingBinding`/`connected`.
- Settings card renders **Failed to start** with the cause: auth failure has primary **Replace token** + **Delete connection**; non-auth failure has primary **Restart app** + **Replace token** + **Delete connection** and a restart suggestion hint; the inline replace form and delete confirmation remain available. Added English and Russian strings.
- Tests added/updated at the bot-entry injected-loader seam, supervisor stub-child and real-fork seams, connection derivation seam, and bot lifecycle seam.
- Review follow-ups: narrowed `isAuthFailure` to an explicit Telegram API rejection (`error_code === 401`, or the plain `401: Unauthorized` form) so an `HttpError`-style network error whose message mentions `401` stays a non-auth failure (regression test added); staged `desktop/bot-status.mjs` in the desktop package copy list, required-file checks, Tauri resource map, and `docs/desktop.md` so packaged `server.mjs` can import it.

**Files touched**
- `desktop/bot-status.mjs` (new)
- `desktop/bot-entry.mjs`, `desktop/bot-entry.test.mjs`
- `desktop/server.mjs`, `desktop/server.test.mjs`
- `scripts/build-desktop.mjs`, `docs/desktop.md`
- `src/bot/index.ts`, `src/bot/lifecycle.test.ts`
- `src/lib/desktop-config.ts`
- `src/lib/telegram-connection.ts`, `src/lib/telegram-connection.test.ts`
- `src/components/settings/settings-client.tsx`
- `src/locales/en.json`, `src/locales/ru.json`
- `specs/telegram-bot-setup/tickets/04-report-running-bot-failures.md`

**Checks**
- `node --test desktop/bot-entry.test.mjs` — red first (7 failing; later 1 failing for the network-401 regression), then 11 tests passed.
- `node --test desktop/server.test.mjs` — red first (4 failing), then 16 tests passed.
- `npx vitest run src/bot/lifecycle.test.ts src/lib/telegram-connection.test.ts src/actions/settings.test.ts src/lib/desktop-config.test.ts` — 4 files, 51 tests passed.
- `node --test desktop/config.test.mjs desktop/server.test.mjs desktop/bot-entry.test.mjs` — 48 tests passed.
- `node --check scripts/build-desktop.mjs` — exit 0; staged `server.mjs` + `config.mjs` + `bot-status.mjs` into a temp dir and imported `startSupervisor` successfully.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run lint` — 0 errors; 16 pre-existing warnings in `src/actions/data.test.ts` / `src/actions/data.ts`.
- `npm run test` — 35 files, 400 tests passed.
- `npm run build` — compiled successfully, all routes generated; same 16 pre-existing warnings only.

**Manual verification**
Checked on 2026-12-17 against a local desktop-managed settings server (`HABIT_DESKTOP=1`, temporary data dir, real `config.json`/`bot-status.json`) in a browser, both Russian and English:
- Auth failure: destructive **Failed to start** badge, localized auth cause, `@username` and fixed mask, primary **Replace token** + **Delete connection**. Replace token opened the inline masked field; Cancel closed it without changing state. Submitting a rejected token kept the entered value and left `config.json` unchanged.
- Non-auth failure: localized non-auth cause with restart hint, primary **Restart app**, plus **Replace token** and **Delete connection**. Clicking **Restart app** invoked `desktop_restart` through the injected Tauri bridge.
- **Delete connection** opened the confirmation dialog with the token/binding-removal copy.

Not run in a packaged Tauri desktop build; supervisor failure reporting and the real-fork seams are covered by the automated tests above, and polling is left to ticket 05.
