# Store the bot token in the desktop config.json

The desktop app stores the **Owner**'s bot token in its local data directory `config.json` (mode 0600, never sent to the UI or written to logs) instead of the Windows credential store or WebView storage. This keeps existing installations compatible and the implementation small; a token in the data-directory `.env` remains a read-compatible fallback and is removed when the connection is deleted.

## Considered Options

- `config.json` in the app data directory (chosen)
- Windows Credential Manager
- `.env` file only

## Consequences

Protection relies on Windows user-profile file permissions, and backup copies of the data directory contain the token.
