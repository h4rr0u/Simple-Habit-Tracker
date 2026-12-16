# 05: Poll connection state while settings is open

**What to build:** While the desktop settings page is open and the document is visible, the Telegram card refreshes the server-derived **Connection state** about every 5000 ms across all states, so a `/start` binding, a completed restart, or a running-bot failure appears without reloading the page. Polling stops while the page is hidden and on unmount, resumes when visible, fails silently without disrupting the form, and updates the state and allowed actions when it changes.

**Blocked by:** 04 Report running bot failures

**Status:** done

- [x] With settings open and visible, the state and actions update within about 5 seconds of a `/start` binding, a completed restart, or a bot failure, with no reload.
- [x] Hiding the page or navigating away stops polling; returning to the page resumes it.
- [x] Poll results never expose the token, and a failed poll does not show a disruptive error or wipe an in-progress form.
- [x] The server-side status read is covered through the existing settings-action test seam; polling behaviour is verified manually in the desktop app.

## Result

Implemented ticket 05 at the settings-action and settings-card seams.

**What changed**
- Added `getTelegramConnectionStatusAction` (`src/actions/settings.ts`): Zod-validated, desktop-only server action that reads the bound chat id, derives the safe `TelegramConnectionStatus` via `readTelegramConnectionStatus`, and returns it without the token; browser callers get the existing desktop-only error.
- Added connection-state polling in the desktop `TelegramCard` (`src/components/settings/settings-client.tsx`): 5000 ms interval while mounted and visible, stops on `visibilitychange` hidden and unmount, polls immediately on becoming visible again, silently ignores failed polls, and only updates `connection` so in-progress token/chat forms and dialogs are left untouched. Browser card (`desktopConnection === null`) does not poll.
- Added settings-action tests for browser rejection, derived `awaitingBinding` → `connected` transition from config/snapshot/DB, running-bot failure status on a later read, and no token in results.

**Files touched**
- `src/actions/settings.ts`, `src/actions/settings.test.ts`
- `src/components/settings/settings-client.tsx`
- `specs/telegram-bot-setup/tickets/05-poll-connection-state.md`

**Checks**
- `npx vitest run src/actions/settings.test.ts` — red first (3 failing: missing action); then 27 tests passed.
- `npx vitest run src/actions/settings.test.ts src/lib/telegram-connection.test.ts` — 2 files, 38 tests passed.
- `npx tsc --noEmit` — exit 0, no output.
- `npm run lint` — 0 errors; same 16 pre-existing warnings in `src/actions/data.test.ts` / `src/actions/data.ts`.
- `npm run test` — 35 files, 403 tests passed.
- `npm run build` — compiled successfully, all routes generated; same pre-existing warnings only.

**Manual verification**
Checked on 2026-12-17 against a local dev server in desktop-managed mode (`HABIT_DESKTOP=1`, temporary data dir/DB, real `config.json` and startup snapshot) in a browser:
- Settings started in "Awaiting binding"; server action POSTs arrived every ~5 s.
- Inserting `telegramChatId=555` in the temp DB changed the card to Connected with `555` on the next poll with no reload.
- Overriding `document.hidden` and dispatching `visibilitychange` stopped POSTs for 6.5 s; restoring visibility immediately produced a poll and resumed the interval.
- Inspected a poll request/response: `state: "connected"` payload contained no token and neither body contained it.
- Not run in a packaged Tauri desktop build; the server derivation is covered by the automated tests above.
