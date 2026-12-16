# 04: Report running bot failures

**What to build:** The desktop bot process distinguishes running, auth failure (Telegram rejected the token), and other failure (network or Telegram unreachable, crash, reminder-cron startup failure) and reports its status — including a crash or token revocation after a successful start — to the desktop web process through a local runtime status channel that never exposes the token. The supervisor keeps the web app running and still emits the existing bot-error signal once on failure. The settings card shows **Failed to start** with the cause; the primary action is "Replace token" for an auth failure and "Restart app" for other failures, with no endless automatic retries; "Delete connection" stays available.

**Blocked by:** 02 Bind the chat after restart; 03 Replace and delete the bot connection

**Status:** open

- [ ] Auth rejection at startup and a crash after a successful start both surface as "Failed to start" with the auth-failure cause in the derived state.
- [ ] Network/timeout, reminder-cron startup, and other process failures surface as "Failed to start" with the non-auth cause and a "Restart app" suggestion.
- [ ] The web server stays up, the existing bot-error signal is still emitted exactly once, and the token never appears in status data, stdout, logs, or HTTP responses.
- [ ] The bot entry and supervisor wire the status reporting, verified through the existing injected-loader, stub-child, and real-fork test seams.
- [ ] The card's Failed-to-start actions are verified against manual scenarios in the desktop app.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
