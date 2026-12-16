# Telegram bot setup — Spec

Status: approved
Created: 2026-12-16

## Problem Statement

The **Owner** of a desktop **Installation** has to create a Telegram bot with `@BotFather`, find the token, put it into a `.env` file next to the app's data, understand `node-cron` reminders, and manually discover a chat id before the **Bot connection** does anything. Most people give up or misconfigure a token without any feedback, and the settings card shows only "Connected / Not connected" with no indication of whether the bot is actually running or why it failed.

## Solution

In the desktop app, the Telegram settings card becomes a guided setup: the **Owner** pastes a **Bot token** into one masked field (with a link to `@BotFather`), the app validates it with Telegram, saves it locally, enables the bot, and asks for an app restart. After the restart the card shows the **Bot username**, a link to open the bot, and waits for `/start` in Telegram; once the chat is bound the card shows Connected, the bot's public username and the **Bound chat**. The token is never shown again; replacing or deleting the **Bot connection** are explicit actions, and a running bot that fails or whose token is revoked is reported with a cause and a next action. The web deployment keeps its current instructions unchanged.

## User Stories

1. As an **Owner** in the desktop app with no token, I want one masked "Bot token" field with a link to `@BotFather` and short steps, so that I can create a bot and paste its token without editing files.
2. As an **Owner**, I want whitespace around a pasted token trimmed and a show/hide toggle, so that a pasted token is accepted and I can check what I pasted.
3. As an **Owner**, I want the token validated with Telegram before anything is saved, so that an invalid or revoked token never becomes the saved configuration.
4. As an **Owner**, I want distinct messages when Telegram rejects the token (invalid or revoked) and when Telegram cannot be reached (network or timeout), so that I know whether to fix the token or check my connection.
5. As an **Owner**, when validation fails, I want my entered value kept in the field, so that I can correct a typo without pasting again.
6. As an **Owner**, when the token is valid, I want it saved in the app's local storage with the bot enabled and the card showing "Pending restart" with a Restart button, so that no silent restart surprises me and I control when it takes effect.
7. As an **Owner** after restart, I want the card to show the **Bot username** and a link that opens the bot in Telegram plus the hint to send `/start`, so that binding the chat takes one tap and one message.
8. As an **Owner**, I want the card to switch to Connected on its own once `/start` is received, so that I don't have to guess whether it worked.
9. As an **Owner** with a running bot, I want the card to detect within about 5 seconds when the bot process fails or its token is revoked, and show "Failed to start" with a cause, so that reminders silently stopping never goes unnoticed.
10. As an **Owner**, when the failure is Telegram rejecting the token, I want the primary action to be "Replace token"; for network, unreachable or process-crash failures I want a "Restart app" suggestion and no endless automatic retries.
11. As an **Owner**, I want "Replace token" to open the token field without a confirmation dialog, and the existing connection to stay intact until the new token passes validation and is saved, so that cancelling changes nothing.
12. As an **Owner** replacing the token with another token for the same Telegram bot, I want the **Bound chat** kept; when the new token belongs to a different bot, or the old token can no longer be read by Telegram, I want the chat unbound and the bot connection to start over as "Awaiting binding".
13. As an **Owner** who replaces a token that also existed in the legacy data-directory `.env`, I want the `TELEGRAM_BOT_TOKEN` line removed from that `.env` as soon as the replacement is saved, so that stale credentials don't linger.
14. As an **Owner** with a saved token but the bot disabled (`telegramBot` false), I want "Not connected" with an "Enable bot" action that re-validates the saved token, enables the bot and shows "Pending restart"; if the token exists only in the legacy `.env`, enabling validates it, moves it into the app config, removes the line from `.env`, and shows "Pending restart".
15. As an **Owner** in "Pending restart", I want "Restart app" as the primary action while "Replace token" and "Delete connection" remain available, with the token field hidden until "Replace token" is clicked, so that pre-restart corrections are possible.
16. As an **Owner** deleting the connection, I want a confirmation explaining that the token and binding are removed while habits and reminders stay (but will not be delivered), so that the destructive action is predictable.
17. As an **Owner** who confirms "Delete connection", I want the token removed from local storage, the `TELEGRAM_BOT_TOKEN` line removed from the data-directory `.env` if present, the bot disabled and the chat unbound, while habits and reminders are kept.
18. As an **Owner**, I want the saved token shown only as a fixed mask (`••••••••`) next to the **Bot username**, never the token itself, and the entered field cleared after a successful save.
19. As an **Owner**, I want a manual chat id entry to stay available in a collapsed "Details" section after a token is saved (including while Connected), so that I can correct a binding by hand when the automatic flow is not enough.
20. As an **Owner** in "Not connected" with no token, I want the token field visible immediately with only Save, and no manual chat id entry before a token exists.
21. As an **Owner** watching the settings page while open and visible, I want the connection state refreshed about every 5 seconds across all desktop states, pausing while the page is hidden or closed, so that binding, restart effects and crashes appear without reloading.
22. As a web deployment user, I want the Telegram settings card to look and behave exactly as it does today (`.env` and `npm run bot:dev` instructions, manual chat id, no desktop fields), so that nothing regresses outside the desktop app.
23. As an **Owner**, I want every new user-facing string in both Russian and English, so that the setup matches the app language.

## Implementation Decisions

- **Desktop-only setup.** All new token fields, actions and status reporting apply only when the app is desktop-managed; browser deployments keep the current Telegram card unchanged. Desktop-only server actions reject non-desktop callers, like the existing bot toggle.
- **Storage.** The **Bot token** lives in the desktop `config.json` as `telegramBotToken`, written atomically with mode `0600` and never returned to the client or logged (per ADR 0001). `<dataDir>/.env` stays a read-compatible fallback for the token; a new token is always written to `config.json` and the `TELEGRAM_BOT_TOKEN` line is removed from `<dataDir>/.env` on successful replace, legacy-enable migration, or delete. Other keys in both files are preserved. Deleting the connection removes `telegramBotToken` from `config.json`, removes the `TELEGRAM_BOT_TOKEN` line (not the whole file) from `<dataDir>/.env`, sets `telegramBot: false`, and unbinds the chat. Enabling or replacing sets `telegramBot: true`.
- **Validation.** Token validation calls Telegram's `getMe` with a 10 second timeout (matching the existing binding test). Outcomes are classified as: valid (returns the **Bot username** and bot id), rejected by Telegram (invalid/revoked token), or unreachable (network error, timeout, non-Telegram failure). Rejected and unreachable produce different errors; the token is never saved on failure. The stored token may also be re-validated by "Enable bot" before migration or enabling.
- **Token input.** Single password-type input with paste allowed and a show/hide toggle; input is trimmed before use; on any validation error the entered value stays in the field. After a successful save the field is cleared and only the bot username and a fixed `••••••••` mask are shown. The token field is hidden behind "Replace token" once a token is saved, except in the initial no-token state where it is open.
- **Separation between saved configuration and running bot.** Saved configuration (`config.json`: token presence, `telegramBot`, chat id) determines whether the bot should run; the running bot's reported state determines whether it is actually running, awaiting binding, connected, or failed. A saved change that differs from the running configuration shows **Pending restart** instead of a connection state, until the app restarts. Restart must be an explicit user action (existing restart bridge), never automatic.
- **Connection state derivation.** One server-side derivation (shared by the settings page load and the polling status read) maps saved config, chat binding, and the running bot's reported status to exactly one of: Not connected (no token), Not connected with saved token (token present, `telegramBot` false — action "Enable bot"), Pending restart, Awaiting binding (bot running, no bound chat), Connected (bot running, bound chat), Failed to start (running bot failed or token rejected, with an auth-vs-other failure kind). The derivation is the single source of truth for which actions the card shows:
  - No token: token field + Save.
  - Saved token, bot disabled: Enable bot (primary), Replace token, Delete connection.
  - Pending restart: Restart app (primary), Replace token, Delete connection.
  - Awaiting binding: bot link + `/start` hint, Replace token, Delete connection, Details (manual chat id).
  - Connected: status, bot username, bound chat id, Replace token, Delete connection, Details (manual chat id).
  - Failed to start: cause; primary is Replace token for auth failure, Restart app for other failures; Delete connection always available.
- **Status reporting from the bot process.** The bot child distinguishes three startup outcomes — running, auth failure (Telegram rejected the token) and other failure (network, Telegram unreachable, crash, reminder cron failure) — and publishes its current status to the desktop web process through a local runtime status channel that does not expose the token. A later crash or revocation of a running bot updates the status to failed (auth failure when the process exits after an authentication error). The status distinguishes an explicit auth rejection from generic process exit; on failure the supervisor still keeps the web app running and emits the existing bot error signal as today.
- **Polling.** The settings client polls a server-side status read about every 5 seconds (5000 ms) while the page is open and the document is visible, regardless of the current desktop state, so crashes of a running bot are noticed. Polling stops when the page is hidden or unmounted. When polling observes a state change (for example `/start` bound the chat, or a restart completed), the card updates to the new state.
- **Replace token.** No confirmation dialog. The existing connection is untouched until the new token passes validation. After validation, the new bot is compared with the previously saved bot by bot id from `getMe`: same bot keeps the **Bound chat**; a different bot unbinds the chat. If the old token can no longer be validated by Telegram (revoked/invalid), the chat is also unbound. Saving the replacement writes the new token, enables the bot, removes the legacy `.env` line and shows Pending restart.
- **Enable bot.** Validates the saved token (from `config.json` or legacy `.env`) with `getMe`. On success, if the token came only from `.env`, migrates it to `config.json` and removes the `.env` line; sets `telegramBot: true`; shows Pending restart. On failure nothing changes and a validation error is shown.
- **Bot link.** The "open bot" link is built from the **Bot username** as `https://t.me/<username>`; installing the desktop app opens external links in the system browser, so the link works from the Tauri webview.
- **i18n and action contract.** All new user-facing text is added to both locale files. New mutations are Server Actions validated with Zod, returning the existing `{ ok: true, data } | { ok: false, error }` shape; new error kinds are mapped in the action-error translator. Action results sent to the client never contain the token.
- **Chat binding.** The existing `/start` binding rule (one bound chat per **Installation**; a second chat gets the "binding taken" reply) and manual chat-id saving with a test message stay as they are. The manual chat-id block moves into the collapsed Details section in desktop mode.

## Testing Decisions

- Test observable behaviour through existing seams; assert returned results, on-disk `config.json`/`.env` contents, and reported state — not internal helper structure.
- **Seam 1 — settings Server Actions and status read (existing seam).** Existing tests fake the database module and `next/cache`, enter desktop mode with temporary `HABIT_DESKTOP=1`/`HABIT_DATA_DIR`, and control Telegram HTTP responses via a mocked `fetch`. Cover: browser rejection of every new action; token validation outcomes (valid, rejected, unreachable, timeout) and that nothing is saved on failure; save/enable/replace/delete effects on `config.json`, `<dataDir>/.env` (including preserving other lines and keys), and chat binding; same-bot vs different-bot replacement; legacy `.env` migration; state derivation and allowed actions for every connection state, including saved-token-disabled and Failed to start with both failure kinds; that no action result contains the token.
- **Seam 2 — bot child entry `run()` with injected env, bot loader, events and exit (existing seam).** Exercise startup outcome reporting and exit codes for: token accepted → running; auth rejection → auth failure; network/time reachability failure → other failure; missing token → clean exit without touching the database; crash after start → failed status noticed by the status read; shutdown stays idempotent. Existing lifecycle tests cover the bot's own `/start` binding and authentication.
- **Seam 3 — supervisor harness with injected children (existing seam).** Extend the stub-child supervisor tests to verify the bot's reported status is surfaced to the web app without leaking the token into stdout, logs, or HTTP responses, and that bot failure still leaves the web app running.
- UI states, the masked input, the Restart button, the confirmation dialog and polling behaviour are verified by the user against concrete manual scenarios (desktop app, both languages); no component-level tests are required.
- Prior art: existing settings action tests (desktop gating, config merge, token preservation), desktop-config tests (browser fallback, precedence `config.json` over `.env`), bot lifecycle tests, desktop supervisor stub and real-fork tests.

## Out of Scope

- Changing the Telegram card or setup flow in the web/browser deployment, or removing the `.env` + `npm run bot:dev` path there.
- Multi-user, multi-chat or multi-tenant bot support; more than one **Bound chat** per **Installation**.
- Automating `@BotFather` bot creation or importing the token from Telegram.
- Windows Credential Manager or OS keychain storage (rejected in ADR 0001).
- Automatic or silent app restart after saving a token.
- QR-code login, deep-link tokens or Telegram Login Widget.
- Replacing Wizard-like onboarding outside the settings card.
- Changing reminder scheduling, quick check-in behaviour, or language handling in the bot.

## Open Questions

- [ ] Exact English and Russian wording for the new states, errors and steps — final copy chosen during implementation with the **Owner**.
- [ ] Whether a user with a saved token that Telegram rejects during "Enable bot" should be offered automatic removal of the saved token or only "Replace token" — owner to decide if it matters in practice.
