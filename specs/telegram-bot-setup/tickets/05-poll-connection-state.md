# 05: Poll connection state while settings is open

**What to build:** While the desktop settings page is open and the document is visible, the Telegram card refreshes the server-derived **Connection state** about every 5000 ms across all states, so a `/start` binding, a completed restart, or a running-bot failure appears without reloading the page. Polling stops while the page is hidden and on unmount, resumes when visible, fails silently without disrupting the form, and updates the state and allowed actions when it changes.

**Blocked by:** 04 Report running bot failures

**Status:** open

- [ ] With settings open and visible, the state and actions update within about 5 seconds of a `/start` binding, a completed restart, or a bot failure, with no reload.
- [ ] Hiding the page or navigating away stops polling; returning to the page resumes it.
- [ ] Poll results never expose the token, and a failed poll does not show a disruptive error or wipe an in-progress form.
- [ ] The server-side status read is covered through the existing settings-action test seam; polling behaviour is verified manually in the desktop app.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
