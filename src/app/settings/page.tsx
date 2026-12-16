import {
  getTelegramChatId,
  listHabits,
  listReminders,
} from "@/db/queries";
import { readDesktopPublicSettings } from "@/lib/desktop-config";
import { readTelegramConnectionStatus } from "@/lib/telegram-connection";
import { SettingsClient, type ReminderRow } from "@/components/settings/settings-client";

/**
 * Settings page: Telegram binding (chat id) and per-habit reminders.
 */

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [chatId, habits, reminders] = await Promise.all([
    getTelegramChatId(),
    listHabits({ includeArchived: false }),
    listReminders(),
  ]);

  // Optional donation link. Read on the server (the page is dynamic) and passed
  // down as a prop, so the card simply disappears when the variable is unset.
  const donationUrl = process.env.DONATION_URL?.trim() || null;

  // Desktop-only bot state. Only the derived connection state leaves the
  // server; the token stays in config.json. Browser deployments get null and
  // keep the .env / npm run bot:dev instructions instead.
  const desktop = readDesktopPublicSettings();
  const desktopConnection = desktop
    ? readTelegramConnectionStatus(chatId ?? null)
    : null;

  const habitNames = new Map(habits.map((habit) => [habit.id, habit.name]));
  // Reminders of archived/deleted habits are hidden: the archive action keeps
  // the rows for history, but they must not look editable in the UI.
  const rows: ReminderRow[] = reminders.flatMap((reminder) => {
    const habitName = habitNames.get(reminder.habitId);
    if (habitName == null) return [];
    return [
      {
        id: reminder.id,
        habitId: reminder.habitId,
        habitName,
        time: reminder.time,
        daysOfWeek: reminder.daysOfWeek,
        enabled: reminder.enabled,
      },
    ];
  });

  return (
    <SettingsClient
      chatId={chatId ?? null}
      habits={habits.map((habit) => ({ id: habit.id, name: habit.name, color: habit.color }))}
      reminders={rows}
      donationUrl={donationUrl}
      desktopTelegramBot={desktop ? desktop.telegramBot : null}
      desktopConnection={desktopConnection}
      desktopAutostart={desktop ? desktop.autostart : null}
    />
  );
}
