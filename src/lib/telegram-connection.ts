import {
  hashTelegramToken,
  isDesktopManaged,
  readDesktopBotStatus,
  readDesktopConfig,
  readDesktopTelegramSnapshot,
  readDesktopTelegramToken,
  type DesktopBotFailureKind,
  type DesktopBotRuntimeStatus,
  type DesktopTelegramSnapshot,
} from "@/lib/desktop-config";

/**
 * Server-side derivation of the desktop Telegram connection state.
 *
 * Saved configuration (`config.json` / legacy `.env`) is compared with the
 * startup snapshot passed by the desktop supervisor. A mismatch means the
 * saved change is waiting for an app restart. The browser deployment never
 * calls this: it keeps the legacy card driven by `chatId` alone.
 */

export type TelegramConnectionState =
  | "noToken"
  | "savedTokenDisabled"
  | "pendingRestart"
  | "awaitingBinding"
  | "connected"
  | "failedToStart";

/** Serializable projection sent to the settings card; never contains a token. */
export interface TelegramConnectionStatus {
  state: TelegramConnectionState;
  botUsername: string | null;
  botId: number | null;
  chatId: number | null;
  /** Present only for failedToStart: Telegram rejected the token vs other. */
  failureKind?: DesktopBotFailureKind;
}

export function deriveTelegramConnectionStatus(input: {
  hasToken: boolean;
  telegramBot: boolean;
  tokenHash: string;
  botUsername: string | null;
  botId: number | null;
  snapshot: DesktopTelegramSnapshot | null;
  chatId: number | null;
  botStatus?: DesktopBotRuntimeStatus | null;
}): TelegramConnectionStatus {
  const base = {
    botUsername: input.botUsername,
    botId: input.botId,
    chatId: input.chatId,
  };
  const stale =
    input.snapshot !== null &&
    (input.telegramBot !== input.snapshot.telegramBot ||
      input.tokenHash !== input.snapshot.tokenHash);
  if (stale) return { state: "pendingRestart", ...base };
  if (!input.hasToken) return { state: "noToken", ...base };
  if (!input.telegramBot) return { state: "savedTokenDisabled", ...base };
  if (input.botStatus?.state === "failed") {
    return {
      state: "failedToStart",
      failureKind: input.botStatus.failureKind,
      ...base,
    };
  }
  if (input.chatId !== null) return { state: "connected", ...base };
  return { state: "awaitingBinding", ...base };
}

/** Reads the current desktop connection state, or null outside desktop. */
export function readTelegramConnectionStatus(
  chatId: number | null
): TelegramConnectionStatus | null {
  if (!isDesktopManaged()) return null;

  const config = readDesktopConfig();
  const token = readDesktopTelegramToken();
  return deriveTelegramConnectionStatus({
    hasToken: token !== null,
    telegramBot: config.telegramBot === true,
    tokenHash: hashTelegramToken(token),
    botUsername:
      typeof config.telegramBotUsername === "string"
        ? config.telegramBotUsername
        : null,
    botId: typeof config.telegramBotId === "number" ? config.telegramBotId : null,
    snapshot: readDesktopTelegramSnapshot(),
    chatId,
    botStatus: readDesktopBotStatus(),
  });
}
