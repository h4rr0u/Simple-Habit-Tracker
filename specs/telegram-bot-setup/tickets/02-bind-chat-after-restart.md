# 02: Bind the chat after restart

**What to build:** After the app restarts with the bot running, the desktop Telegram card shows the **Bot username**, a link built as `https://t.me/<username>` that opens the bot in Telegram, and a hint to send `/start`. Once a chat is bound (by `/start` or manually), the card shows **Connected** with the **Bound chat** id and the bot username. The manual chat-id entry moves into a collapsed "Details" section available whenever a token is saved (awaiting binding and connected), and is hidden in the no-token state. The existing one-chat `/start` binding rule and the manual save-with-test-message flow behave as before. The browser card is unchanged.

**Blocked by:** 01 Save, validate, and enable the bot token

**Status:** open

- [x] A running bot with no bound chat shows "Awaiting binding", the bot username link, and the `/start` hint.
- [x] A running bot with a bound chat shows "Connected", the bot username, and the bound chat id.
- [x] "Details" is collapsed by default and contains the working manual chat-id field after a token exists; it is not present before a token exists.
- [ ] Following the bot link from the desktop app opens Telegram externally.
- [x] The shared server-side state derivation covers awaiting binding and connected from saved config, the startup snapshot, and chat binding, and is covered through the existing action/status-read test seam.

## Result

Implemented ticket 02.

**What changed**
- Desktop Telegram card now renders `Awaiting binding` with the bot username as a `https://t.me/<username>` link (new pure `telegramBotUrl` helper) and the `/start` hint; `Connected` keeps showing the bot username and bound chat id.
- Added a collapsed-by-default native `<details>` "Details" section in the running states (awaiting binding and connected) containing the existing manual chat-id field and Save flow; it is not rendered in the no-token state, and the browser card markup is unchanged.
- Manual chat-id save in desktop mode updates the local connection status to Connected immediately (with the saved chat id) without waiting for a reload; browser behavior is unchanged.
- Added English and Russian strings for awaiting binding, the `/start` hint, and Details.
- Existing Tauri shell external-link handling already opens non-loopback `https://` links from `target="_blank"` anchors in the system browser; manual verification in a packaged desktop build is still pending.
- Existing server-side derivation test already covers awaiting binding and connected from saved `config.json`, the startup snapshot and chat binding; added unit tests for the bot link helper.
- Review follow-ups: extracted the shared `ChatIdField` to remove duplicated chat-id markup (browser markup unchanged), renamed the identity flag to `{ asLink }`, rendered the fixed token mask even when `botUsername` is missing, restricted the clickable bot link to the awaiting-binding state, and added normalization test cases to `telegram-bot-url.test.ts`.
- Not changed (owner decision): "Details" stays limited to awaiting binding and connected per the ticket/spec state table; spec story 19 could also place it in saved-token-disabled and pending-restart states.

**Files touched**
- `src/components/settings/settings-client.tsx`
- `src/lib/telegram-bot-url.ts` (new)
- `src/lib/telegram-bot-url.test.ts` (new)
- `src/locales/en.json`, `src/locales/ru.json`
- `specs/telegram-bot-setup/tickets/02-bind-chat-after-restart.md`

**Checks**
- `npx vitest run src/lib/telegram-bot-url.test.ts` — red first (missing module), then passed; after review follow-ups 3 tests passed.
- `npx vitest run src/lib/telegram-bot-url.test.ts src/lib/telegram-connection.test.ts src/actions/settings.test.ts` — 3 files, 24 tests passed.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run test` — 35 files, 385 tests passed.
- `npm run lint` — 0 errors; 16 pre-existing warnings in `src/actions/data.test.ts` / `src/actions/data.ts`.
- `npm run build` — compiled successfully, all routes generated; same pre-existing warnings only.
- `node --test desktop/config.test.mjs desktop/server.test.mjs desktop/bot-entry.test.mjs` — 38 tests passed.

**Why open**
- Acceptance criterion "Following the bot link from the desktop app opens Telegram externally" has not been manually verified in a packaged desktop build. The code path exists in the Tauri shell (`on_new_window` → `open_external`), but the criterion stays unchecked until the owner confirms it.

**Manual UI scenario to check (not run in a packaged desktop build)**
1. Save a valid token, restart the app, open Settings while the bot is running with no bound chat: expect the `Awaiting binding` badge, the `@username` link pointing to `https://t.me/<username>`, the `/start` hint, the fixed `••••••••` mask, and a collapsed "Details" section.
2. Click the `@username` link: expect Telegram to open in the system browser, not inside the app window.
3. Expand "Details": expect the manual chat-id field and Save; enter a valid chat id and save: expect the test message delivered and the card switching to `Connected` with the bound chat id and username without reloading.
4. In Telegram send `/start` to the bot while Settings is open (before ticket 05 polling, reload once): expect `Connected`, bot username, and bound chat id, with "Details" still collapsed by default.
5. Check the no-token state: no "Details" section or manual chat-id field is shown.
6. Open Settings in a plain browser deployment: the existing browser Telegram card is unchanged.
