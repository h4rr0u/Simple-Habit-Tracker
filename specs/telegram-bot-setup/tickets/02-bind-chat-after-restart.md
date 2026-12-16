# 02: Bind the chat after restart

**What to build:** After the app restarts with the bot running, the desktop Telegram card shows the **Bot username**, a link built as `https://t.me/<username>` that opens the bot in Telegram, and a hint to send `/start`. Once a chat is bound (by `/start` or manually), the card shows **Connected** with the **Bound chat** id and the bot username. The manual chat-id entry moves into a collapsed "Details" section available whenever a token is saved (awaiting binding and connected), and is hidden in the no-token state. The existing one-chat `/start` binding rule and the manual save-with-test-message flow behave as before. The browser card is unchanged.

**Blocked by:** 01 Save, validate, and enable the bot token

**Status:** open

- [ ] A running bot with no bound chat shows "Awaiting binding", the bot username link, and the `/start` hint.
- [ ] A running bot with a bound chat shows "Connected", the bot username, and the bound chat id.
- [ ] "Details" is collapsed by default and contains the working manual chat-id field after a token exists; it is not present before a token exists.
- [ ] Following the bot link from the desktop app opens Telegram externally.
- [ ] The shared server-side state derivation covers awaiting binding and connected from saved config, the startup snapshot, and chat binding, and is covered through the existing action/status-read test seam.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
