# 01: Save, validate, and enable the bot token

**What to build:** In the desktop app's Telegram settings card, the **Owner** can set up their bot from one masked "Bot token" field — with a link to `@BotFather` and short steps — instead of editing `.env`. Saving trims the token, validates it with Telegram (`getMe`, 10 second timeout), shows distinct messages for a token Telegram rejects versus Telegram being unreachable (network/timeout), keeps the entered value on failure, and saves nothing. On success it saves the token to local app storage, stores the bot's identity (id and **Bot username**), enables the bot, clears the field, shows the username with a fixed `••••••••` mask, and shows **Pending restart** with a primary "Restart app" action. A saved token with the bot disabled (including one found only in the legacy data-root `.env`) shows "Not connected" with an "Enable bot" action that re-validates, migrates a legacy `.env` token into the app config and removes the `TELEGRAM_BOT_TOKEN` line from `.env`, enables the bot, and shows "Pending restart"; failure changes nothing. The separate enable-bot switch is removed. The token never appears in the UI, action results, or logs. The browser deployment's card is unchanged. All new user-facing strings exist in Russian and English.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Desktop with no token: the card shows only the token field, the `@BotFather` link and steps, and Save; no manual chat-id entry.
- [x] A valid token is saved, the bot is enabled, the field is cleared, the bot username and fixed mask are shown, and the state is "Pending restart" with "Restart app".
- [x] A rejected token and an unreachable/timed-out Telegram show different errors; nothing is saved; the entered value remains in the field.
- [x] Leading and trailing whitespace is trimmed; a show/hide toggle works; the submitted token is never returned to the client or logged.
- [x] A saved token with the bot disabled shows "Not connected" with "Enable bot"; enabling validates it, migrates it from `.env` when that is the only source (removing only the token line and preserving other lines), enables the bot, and shows "Pending restart"; on failure nothing changes.
- [x] Pending restart is detected against the app's startup snapshot, so reloading the page before restarting still shows "Pending restart".
- [x] The browser deployment renders the existing Telegram card unchanged, and every Telegram action rejects non-desktop callers.
- [x] Tests cover validation outcomes, `config.json`/`.env` effects, desktop gating, and that no action result contains the token, through the existing settings-action and desktop-config test seams.

## Result

Implemented ticket 01 end-to-end.

**What changed**
- Added server-side Telegram connection derivation (`noToken`, `savedTokenDisabled`, `pendingRestart`, `awaitingBinding`, `connected`) from config, legacy `.env`, startup snapshot and chat id; the snapshot is a SHA-256 token fingerprint, never the raw token.
- Extended desktop config helpers with token source resolution, legacy `TELEGRAM_BOT_TOKEN` line removal (preserving other lines/keys), startup snapshot env parsing/fallback, and token identity fields.
- Added `saveTelegramTokenAction` and `enableTelegramBotAction` with Zod input, desktop gating, trimmed token, `getMe` validation with a 10 s timeout, distinct rejected vs unreachable errors, no writes on failure, token never returned or logged. Removed the old `setTelegramBotAction` switch.
- Added localized rejected/unreachable error kinds and new English/Russian strings for the desktop guided setup, show/hide token, Enable bot, Pending restart, identities and errors.
- Settings page/server now pass the derived connection status. Desktop card shows guided token setup when no token, Not connected + Enable bot for a saved disabled token, Pending restart + primary Restart app with `@username` and fixed `••••••••` mask for pending changes; browser card markup is unchanged.
- Desktop supervisor now passes a hashed startup Telegram snapshot to the web child only, so pending restart survives page reloads before an app restart.
- Tests added/updated at the settings-action, action-error, desktop-config, telegram-connection and supervisor-config seams.
- Review follow-ups: only a Telegram JSON `ok: false` / `error_code: 401` response is classified as rejected (non-Telegram 404/timeouts are unreachable); enable always removes a stale legacy `.env` token line even when config already holds a token; config/`.env` token precedence is shared between supervisor enablement and startup snapshot (blank config token falls back to `.env`); legacy `.env` cleanup writes atomically; connection-state tests live in their own colocated file; unused locale keys removed and test env/temp-dir isolation tightened.

**Files touched**
- `src/actions/settings.ts`, `src/actions/settings.test.ts`
- `src/lib/desktop-config.ts`, `src/lib/desktop-config.test.ts`
- `src/lib/telegram-connection.ts`, `src/lib/telegram-connection.test.ts` (new)
- `src/lib/action-error.ts`, `src/lib/action-error.test.ts`
- `src/app/settings/page.tsx`
- `src/components/settings/settings-client.tsx`
- `src/locales/en.json`, `src/locales/ru.json`
- `desktop/config.mjs`, `desktop/config.test.mjs`
- `specs/telegram-bot-setup/tickets/01-save-validate-enable-token.md`

**Checks**
- `npx vitest run src/actions/settings.test.ts src/lib/action-error.test.ts src/lib/desktop-config.test.ts src/lib/telegram-connection.test.ts` — 4 files, 38 tests passed.
- `npm run test` — 34 files, 382 tests passed.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run lint` — 0 errors; 16 pre-existing warnings in `src/actions/data.test.ts` / `src/actions/data.ts`.
- `npm run build` — compiled successfully, all routes generated; same pre-existing warnings only.
- `node --test desktop/config.test.mjs desktop/server.test.mjs desktop/bot-entry.test.mjs` — 38 tests passed.

**Manual UI scenario to check (not run in a packaged desktop build)**
1. Launch the packaged desktop app with a fresh data dir and open Settings. Expect a masked Bot token field, show/hide eye button, 3 short setup steps with a clickable `@BotFather` link (`https://t.me/BotFather`), and Save disabled while empty; no manual chat-id field or enable switch.
2. Enter a valid token with surrounding spaces, toggle show/hide, save. Expect the field to clear, `@username` and fixed `••••••••` to appear, Pending restart badge with primary Restart app, trimmed token + identity + `telegramBot: true` in `config.json`, `TELEGRAM_BOT_TOKEN` line removed from legacy `.env` while other lines remain, and no token in logs.
3. Reload Settings before restarting: still Pending restart. Click Restart app; the app restarts.
4. Try a rejected token, then try with Telegram unreachable/timeout: expect two different localized error messages, the entered value kept in the field, and `config.json` unchanged.
5. With `telegramBot: false` saved config (and separately only a legacy data-root `.env` token), open Settings: expect Not connected + Enable bot. Enable it: expect validation, `.env` migration/line cleanup, and Pending restart; a failing validation leaves config and `.env` unchanged.
6. Open Settings in a plain browser deployment (no `HABIT_DESKTOP`): the existing browser Telegram card remains unchanged.
