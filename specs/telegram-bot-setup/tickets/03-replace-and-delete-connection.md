# 03: Replace and delete the bot connection

**What to build:** From the desktop Telegram card, "Replace token" opens the token field without a confirmation dialog; the existing **Bot connection** stays intact until the new token passes validation, and Cancel changes nothing. A successful replacement compares the new bot by id from `getMe` with the previous bot: the same bot keeps the **Bound chat**; a different bot, or an old token Telegram can no longer validate, unbinds the chat. The new token is written to app config, the bot stays enabled, the legacy `.env` token line is removed, and the state becomes **Pending restart**. "Delete connection" asks for confirmation explaining that the token and binding are removed while habits and reminders stay (but reminders will not be delivered); confirming removes the token from app config, removes the `TELEGRAM_BOT_TOKEN` line from the data-root `.env` if present while preserving other content, disables the bot, and unbinds the chat, keeping habits and reminders. Actions are available in the states defined by the spec: Replace token and Delete connection in saved-token-disabled, pending restart, awaiting binding, connected, and failed-to-start states.

**Blocked by:** 01 Save, validate, and enable the bot token; 02 Bind the chat after restart

**Status:** open

- [ ] Replace token has no confirmation step; Cancel leaves token, bot state, and chat unchanged.
- [ ] An invalid or unreachable replacement leaves the existing connection untouched and keeps the entered value in the field.
- [ ] A same-bot replacement keeps the bound chat; a different-bot replacement or an invalid old token unbinds it; both end in "Pending restart".
- [ ] Successful replacement removes only `TELEGRAM_BOT_TOKEN` from the data-root `.env` and preserves other keys and file content.
- [ ] Delete requires confirmation; confirming removes the token from `config.json` and `.env`, disables the bot, unbinds the chat, and leaves habits and reminders intact.
- [ ] The token is never included in any action result; non-desktop callers are rejected; new strings exist in Russian and English.
- [ ] Tests cover these behaviours through the existing settings-action test seam with mocked database and Telegram HTTP.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
