"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  clearTelegramChatId,
  createReminder,
  deleteReminder,
  getBotLanguage,
  getHabitById,
  getTelegramChatId,
  setTelegramChatId,
  updateReminderEnabled,
} from "@/db/queries";
import { botDictionaries, DEFAULT_BOT_LANGUAGE } from "@/bot/dictionaries";
import {
  firstIssueMessage,
  toErrorMessage,
  type ActionResult,
} from "@/lib/action-result";
import {
  isDesktopManaged,
  readDesktopTelegramSnapshot,
  readDesktopTelegramTokenWithSource,
  removeLegacyTelegramToken,
  resolveTelegramBotToken,
  updateDesktopConfig,
} from "@/lib/desktop-config";
import {
  readTelegramConnectionStatus,
  type TelegramConnectionStatus,
} from "@/lib/telegram-connection";

/**
 * Server Actions for the /settings page: binding the Telegram chat and
 * managing reminders. Same contract as the habit actions — Zod-validated
 * input returning `{ ok: true, data } | { ok: false, error }`.
 */

/** Shown when Telegram rejects the chat or the user blocked the bot. */
const CHAT_UNREACHABLE_ERROR = "The bot cannot write to this chat";

/** Shown when the bot token is missing, so no test message can be sent. */
const BOT_TOKEN_MISSING_ERROR = "TELEGRAM_BOT_TOKEN is not set in .env";

/** Shown when a desktop-only setting is toggled from a plain browser. */
const DESKTOP_ONLY_ERROR = "This setting is available in the desktop app only";

/** Shown when Telegram answers getMe with an auth/not-found error. */
const BOT_TOKEN_REJECTED_ERROR = "Telegram rejected the bot token";

/** Shown when getMe fails before Telegram gives a verdict (network/timeout). */
const BOT_TOKEN_UNREACHABLE_ERROR =
  "Could not reach Telegram to validate the bot token";

/** Validates a token directly with Telegram and returns its bot identity. */
async function validateTelegramBotToken(
  token: string
): Promise<{ id: number; username: string }> {
  const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);

  if (!response) throw new Error(BOT_TOKEN_UNREACHABLE_ERROR);

  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
    error_code?: number;
    result?: { id?: unknown; username?: unknown };
  } | null;

  if (!response.ok || payload?.ok !== true) {
    // Only a Telegram error payload with 401 proves the token was rejected;
    // proxy/HTML errors and other statuses count as unreachable.
    if (payload?.ok === false && payload.error_code === 401) {
      throw new Error(BOT_TOKEN_REJECTED_ERROR);
    }
    throw new Error(BOT_TOKEN_UNREACHABLE_ERROR);
  }

  const id = payload.result?.id;
  const username = payload.result?.username;
  if (typeof id !== "number" || typeof username !== "string" || !username) {
    throw new Error(BOT_TOKEN_UNREACHABLE_ERROR);
  }
  return { id, username };
}

/**
 * Sends a test message through the Telegram Bot API. Only after this succeeds
 * is the chat id persisted, so a typo or a blocked bot never binds silently.
 */
async function sendChatBindingTest(chatId: number): Promise<void> {
  const token = resolveTelegramBotToken();
  if (!token) throw new Error(BOT_TOKEN_MISSING_ERROR);

  const language = await getBotLanguage();
  const dictionary =
    botDictionaries[language] ?? botDictionaries[DEFAULT_BOT_LANGUAGE];

  const response = await fetch(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: dictionary.chatBindingTest,
      }),
      signal: AbortSignal.timeout(10_000),
    }
  ).catch(() => null);

  if (!response) throw new Error(CHAT_UNREACHABLE_ERROR);

  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
  } | null;
  if (!response.ok || payload?.ok !== true) {
    throw new Error(CHAT_UNREACHABLE_ERROR);
  }
}

/**
 * Writes a validated token and identity to `config.json`, enables the bot and
 * removes the legacy `.env` token line. The startup snapshot is captured
 * before mutating so a later page reload still reports pending restart until
 * the app actually restarts.
 */
function persistDesktopTelegramToken(
  token: string,
  bot: { id: number; username: string }
): void {
  readDesktopTelegramSnapshot();
  updateDesktopConfig({
    telegramBotToken: token,
    telegramBotId: bot.id,
    telegramBotUsername: bot.username,
    telegramBot: true,
  });
  removeLegacyTelegramToken();
}

/* ------------------------------ schemas ------------------------------- */

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:mm (24h)");

const saveChatIdSchema = z.object({
  /** Telegram chat ids are integers (possibly negative for groups). */
  chatId: z
    .string()
    .trim()
    .regex(/^-?\d{1,15}$/, "Chat id must be a number (send /start to the bot to get it)"),
});

const createReminderSchema = z.object({
  habitId: z.number().int().positive(),
  time: timeSchema,
  daysOfWeek: z
    .array(z.number().int().min(0).max(6))
    .min(1, "Pick at least one day")
    .max(7),
});

const reminderIdSchema = z.object({
  id: z.number().int().positive(),
});

const toggleReminderSchema = reminderIdSchema.extend({
  enabled: z.boolean(),
});

const saveTelegramTokenSchema = z.object({
  token: z.string().trim().min(1, "Invalid input"),
});

const enableTelegramBotSchema = z.object({});

const replaceTelegramTokenSchema = saveTelegramTokenSchema;
const deleteTelegramConnectionSchema = z.object({});

const desktopAutostartSchema = z.object({
  enabled: z.boolean(),
});

const getTelegramConnectionStatusSchema = z.object({});

/* ------------------------------- actions ------------------------------ */

/** Saves the Telegram chat id the bot delivers messages to. */
export async function saveChatIdAction(
  input: z.input<typeof saveChatIdSchema>
): Promise<ActionResult<number>> {
  const parsed = saveChatIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const chatId = Number(parsed.data.chatId);
    // Verify delivery first: a wrong id or a blocked bot must not be saved.
    await sendChatBindingTest(chatId);
    await setTelegramChatId(chatId);
    revalidatePath("/settings");
    return { ok: true, data: chatId };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** Creates a reminder for a habit. */
export async function createReminderAction(
  input: z.input<typeof createReminderSchema>
): Promise<ActionResult<Awaited<ReturnType<typeof createReminder>>>> {
  const parsed = createReminderSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const habit = await getHabitById(parsed.data.habitId);
    if (!habit) {
      return { ok: false, error: `Habit ${parsed.data.habitId} not found` };
    }
    const reminder = await createReminder({
      habitId: parsed.data.habitId,
      time: parsed.data.time,
      daysOfWeek: [...parsed.data.daysOfWeek].sort((a, b) => a - b),
      enabled: true,
    });
    revalidatePath("/settings");
    return { ok: true, data: reminder };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** Deletes a reminder. */
export async function deleteReminderAction(
  input: z.input<typeof reminderIdSchema>
): Promise<ActionResult<boolean>> {
  const parsed = reminderIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const deleted = await deleteReminder(parsed.data.id);
    if (!deleted) {
      return { ok: false, error: `Reminder ${parsed.data.id} not found` };
    }
    revalidatePath("/settings");
    return { ok: true, data: true };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/** Enables or disables a reminder without deleting it. */
export async function toggleReminderAction(
  input: z.input<typeof toggleReminderSchema>
): Promise<ActionResult<boolean>> {
  const parsed = toggleReminderSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    await updateReminderEnabled(parsed.data.id, parsed.data.enabled);
    revalidatePath("/settings");
    return { ok: true, data: parsed.data.enabled };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Validates a manually entered bot token with Telegram, saves it to the
 * desktop `config.json`, enables the bot and removes any legacy token line
 * from `.env`. Nothing is written when validation fails.
 */
export async function saveTelegramTokenAction(
  input: z.input<typeof saveTelegramTokenSchema>
): Promise<ActionResult<TelegramConnectionStatus>> {
  const parsed = saveTelegramTokenSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    const token = parsed.data.token;
    const bot = await validateTelegramBotToken(token);
    const chatId = (await getTelegramChatId()) ?? null;
    persistDesktopTelegramToken(token, bot);
    const status = readTelegramConnectionStatus(chatId);
    if (!status) return { ok: false, error: DESKTOP_ONLY_ERROR };
    revalidatePath("/settings");
    return { ok: true, data: status };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Re-validates the saved token (including a legacy `.env` token), stores it
 * in `config.json`, enables the bot and removes the legacy env line.
 */
export async function enableTelegramBotAction(
  input: z.input<typeof enableTelegramBotSchema>
): Promise<ActionResult<TelegramConnectionStatus>> {
  const parsed = enableTelegramBotSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    const saved = readDesktopTelegramTokenWithSource();
    if (!saved) {
      return { ok: false, error: BOT_TOKEN_MISSING_ERROR };
    }
    const bot = await validateTelegramBotToken(saved.token);
    const chatId = (await getTelegramChatId()) ?? null;
    persistDesktopTelegramToken(saved.token, bot);
    const status = readTelegramConnectionStatus(chatId);
    if (!status) return { ok: false, error: DESKTOP_ONLY_ERROR };
    revalidatePath("/settings");
    return { ok: true, data: status };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Replaces the saved bot token after validating the new one with Telegram.
 * Same-bot replacements keep the bound chat; a different bot or an old token
 * Telegram no longer accepts unbinds it.
 */
export async function replaceTelegramTokenAction(
  input: z.input<typeof replaceTelegramTokenSchema>
): Promise<ActionResult<TelegramConnectionStatus>> {
  const parsed = replaceTelegramTokenSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    const token = parsed.data.token;
    const bot = await validateTelegramBotToken(token);
    const chatId = (await getTelegramChatId()) ?? null;
    let sameBot = false;

    if (chatId !== null) {
      const previous = readDesktopTelegramTokenWithSource();
      if (previous) {
        if (previous.token === token) {
          sameBot = true;
        } else {
          try {
            const oldBot = await validateTelegramBotToken(previous.token);
            sameBot = oldBot.id === bot.id;
          } catch (error) {
            // Only a token Telegram rejects proves it is no longer valid.
            // A transient network failure must not wipe the bound chat.
            if (
              !(error instanceof Error) ||
              error.message !== BOT_TOKEN_REJECTED_ERROR
            ) {
              throw error;
            }
          }
        }
      }
    }

    persistDesktopTelegramToken(token, bot);
    let nextChatId = chatId;
    if (chatId !== null && !sameBot) {
      await clearTelegramChatId();
      nextChatId = null;
    }
    const status = readTelegramConnectionStatus(nextChatId);
    if (!status) return { ok: false, error: DESKTOP_ONLY_ERROR };
    revalidatePath("/settings");
    return { ok: true, data: status };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Removes the saved token and legacy `.env` line, disables the bot and
 * unbinds the chat while keeping habits and reminders.
 */
export async function deleteTelegramConnectionAction(
  input: z.input<typeof deleteTelegramConnectionSchema>
): Promise<ActionResult<TelegramConnectionStatus>> {
  const parsed = deleteTelegramConnectionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    // Capture the startup snapshot before mutating so a deleted running
    // connection reports pending restart until the app actually restarts.
    readDesktopTelegramSnapshot();
    removeLegacyTelegramToken();
    updateDesktopConfig({
      telegramBotToken: null,
      telegramBotId: null,
      telegramBotUsername: null,
      telegramBot: false,
    });
    await clearTelegramChatId();
    const status = readTelegramConnectionStatus(null);
    if (!status) return { ok: false, error: DESKTOP_ONLY_ERROR };
    revalidatePath("/settings");
    return { ok: true, data: status };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Reads the current desktop Telegram connection state for settings polling.
 * Only the safe derived projection is returned; the token never leaves the
 * server.
 */
export async function getTelegramConnectionStatusAction(
  input: z.input<typeof getTelegramConnectionStatusSchema>
): Promise<ActionResult<TelegramConnectionStatus>> {
  const parsed = getTelegramConnectionStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    const chatId = (await getTelegramChatId()) ?? null;
    const status = readTelegramConnectionStatus(chatId);
    if (!status) return { ok: false, error: DESKTOP_ONLY_ERROR };
    return { ok: true, data: status };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/**
 * Mirrors the native desktop auto-start state into `config.json`.
 *
 * Called only after the Tauri plugin already applied the change, so the file
 * never claims a state the shell did not accept. Browser deployments are
 * rejected: there the registry flow owns the setting.
 */
export async function setDesktopAutostartAction(
  input: z.input<typeof desktopAutostartSchema>
): Promise<ActionResult<{ autostart: boolean }>> {
  const parsed = desktopAutostartSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (!isDesktopManaged()) {
    return { ok: false, error: DESKTOP_ONLY_ERROR };
  }

  try {
    const config = updateDesktopConfig({ autostart: parsed.data.enabled });
    revalidatePath("/settings");
    return { ok: true, data: { autostart: config.autostart === true } };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}
