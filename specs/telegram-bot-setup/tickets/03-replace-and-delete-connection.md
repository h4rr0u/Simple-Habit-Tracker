# 03: Replace and delete the bot connection

**What to build:** From the desktop Telegram card, "Replace token" opens the token field without a confirmation dialog; the existing **Bot connection** stays intact until the new token passes validation, and Cancel changes nothing. A successful replacement compares the new bot by id from `getMe` with the previous bot: the same bot keeps the **Bound chat**; a different bot, or an old token Telegram can no longer validate, unbinds the chat. The new token is written to app config, the bot stays enabled, the legacy `.env` token line is removed, and the state becomes **Pending restart**. "Delete connection" asks for confirmation explaining that the token and binding are removed while habits and reminders stay (but reminders will not be delivered); confirming removes the token from app config, removes the `TELEGRAM_BOT_TOKEN` line from the data-root `.env` if present while preserving other content, disables the bot, and unbinds the chat, keeping habits and reminders. Actions are available in the states defined by the spec: Replace token and Delete connection in saved-token-disabled, pending restart, awaiting binding, connected, and failed-to-start states.

**Blocked by:** 01 Save, validate, and enable the bot token; 02 Bind the chat after restart

**Status:** done

- [x] Replace token has no confirmation step; Cancel leaves token, bot state, and chat unchanged.
- [x] An invalid or unreachable replacement leaves the existing connection untouched and keeps the entered value in the field.
- [x] A same-bot replacement keeps the bound chat; a different-bot replacement or an invalid old token unbinds it; both end in "Pending restart".
- [x] Successful replacement removes only `TELEGRAM_BOT_TOKEN` from the data-root `.env` and preserves other keys and file content.
- [x] Delete requires confirmation; confirming removes the token from `config.json` and `.env`, disables the bot, unbinds the chat, and leaves habits and reminders intact.
- [x] The token is never included in any action result; non-desktop callers are rejected; new strings exist in Russian and English.
- [x] Tests cover these behaviours through the existing settings-action test seam with mocked database and Telegram HTTP.

## Result

Implemented ticket 03 at the settings-action seam and in the desktop Telegram card.

**What changed**
- Added `replaceTelegramTokenAction`: validates the trimmed new token with `getMe` before any write; on failure returns the rejected/unreachable error and changes nothing. When a chat is bound, re-validates the previous token (from `config.json` or legacy `.env`) and keeps the chat only when the old bot id matches the new bot id; a different bot, invalid/revoked old token, or missing old token calls the new `clearTelegramChatId` query. On success writes token/id/username, enables the bot, removes the legacy `.env` token line, and returns `pendingRestart`.
- Added `deleteTelegramConnectionAction`: clears `telegramBotToken`, `telegramBotId`, and `telegramBotUsername` from `config.json` (preserving other keys), sets `telegramBot: false`, removes only the `TELEGRAM_BOT_TOKEN` line from the data-root `.env`, clears the bound chat setting, and returns `noToken`. It never touches habits or reminders.
- Extended `updateDesktopConfig` to accept `null` for token/identity fields and delete those keys.
- Added `clearTelegramChatId` in `src/db/queries.ts` (deletes the `telegramChatId` setting row).
- Settings card: added "Replace token" (opens the token field inline, with Save/Cancel, no confirmation dialog, and keeps the current card state while editing) and "Delete connection" (confirmation dialog explaining token/binding removal while habits and reminders stay but reminders will not be delivered) in saved-token-disabled, pending-restart, awaiting-binding, and connected states. Extracted a reusable desktop `TokenField`. Token entry stays on validation failure and clears on success; action results never contain the token. Browser card markup unchanged.
- Added English and Russian strings for replace/delete actions, confirmation copy, toasts, and delete failure.
- Review follow-ups: only a Telegram rejection of the old token unbinds the chat — a transient old-token network failure aborts the replacement and leaves everything untouched (identical token skips the second `getMe`); the new token is persisted before any chat unbind; delete removes the legacy env line before clearing config; connection derivation checks the startup snapshot before `noToken` so deleting a connection that was running at startup reports `pendingRestart` until restart; extracted shared `persistDesktopTelegramToken`; replace clears the manual chat-id input when the chat is unbound and only promises a restart when the state is `pendingRestart`; added a `connectionUpdatedToast` string. `AGENTS.md` in the working tree has a pre-existing deletion of one rule that was not made in this ticket and was left untouched.

**Files touched**
- `src/actions/settings.ts`, `src/actions/settings.test.ts`
- `src/lib/desktop-config.ts`
- `src/lib/telegram-connection.ts`, `src/lib/telegram-connection.test.ts`
- `src/db/queries.ts`
- `src/components/settings/settings-client.tsx`
- `src/locales/en.json`, `src/locales/ru.json`
- `specs/telegram-bot-setup/tickets/03-replace-and-delete-connection.md`

**Checks**
- `npx vitest run src/actions/settings.test.ts` — red first for new replace/delete actions, then 23 tests passed; after review follow-ups 24 tests passed.
- `npx vitest run src/actions/settings.test.ts src/lib/desktop-config.test.ts src/lib/action-error.test.ts src/lib/telegram-connection.test.ts` — 4 files, 48 tests passed.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run lint` — 0 errors; 16 pre-existing warnings in `src/actions/data.test.ts` / `src/actions/data.ts`.
- `npm run test` — 35 files, 395 tests passed.
- `npm run build` — compiled successfully, all routes generated; same pre-existing warnings only.
- `node --test desktop/config.test.mjs desktop/server.test.mjs desktop/bot-entry.test.mjs` — 38 tests passed.

**Manual UI scenario to check (not run in a packaged desktop build)**
1. In a desktop state with a saved token (saved-token-disabled, pending restart, awaiting binding, or connected), click "Replace token": expect the masked token field (with show/hide) and Save/Cancel inline, no confirmation dialog, and the existing badge/username/chat id still visible. Enter a rejected token: expect the rejected error toast and the value kept. Enter an unreachable/timeout token: expect the different unreachable error and the value kept; `config.json`/.env unchanged. Click Cancel: expect the field to close and nothing changed.
2. Replace with another token for the same bot (with a bound chat): expect Pending restart, the fixed mask, the bound chat preserved in config/DB, the `TELEGRAM_BOT_TOKEN` line removed from data-root `.env` while other lines/keys remain, and the new token/identity written to `config.json`.
3. Replace with a token for a different bot (or an old revoked token): expect Pending restart and the bound chat unbound (`telegramChatId` removed) so after restart the card shows Awaiting binding.
4. Click "Delete connection": expect the confirmation dialog explaining that the token and binding are removed while habits and reminders stay but reminders will not be delivered. Cancel leaves everything unchanged. Confirm: expect the token/identity keys removed from `config.json`, `telegramBot: false`, the `TELEGRAM_BOT_TOKEN` line removed from `.env` preserving other lines, the chat unbound, and habits/reminders still listed. If the bot was running at startup, expect Pending restart until the app restarts; after restarting expect the no-token guided token setup.
5. Open Settings in a plain browser deployment: the existing browser Telegram card is unchanged.
