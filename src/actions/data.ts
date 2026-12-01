"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/actions/settings";
import { db } from "@/db/index";
import {
  checkins,
  habits,
  reminderLog,
  reminders,
  settings,
  habitTypeEnum,
  userPreferences,
} from "@/db/schema";
import type {
  BackupCheckin,
  BackupFile,
  BackupHabit,
  BackupReminderLog,
  BackupReminder,
  BackupUserPreferences,
} from "@/types/backup";
import { HABIT_GRID_COLUMNS, nextFreeCell } from "@/lib/habit-grid";

/**
 * Server Actions for full-data export / import (backups and migration) in
 * /settings. Same contract as the other actions — Zod-validated input
 * returning `{ ok: true, data } | { ok: false, error }`.
 *
 */

/** Flattens a ZodError into a single human-readable message. */
function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

/** Extracts a message from an unknown thrown value. */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

/* ------------------------------- schemas ------------------------------- */

const scheduleSchema = z.object({
  mode: z.enum(["daily", "weekly", "specific_days", "flexible"]),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  timesPerWeek: z.number().int().min(1).max(7).optional(),
  intervalDays: z.number().int().min(1).max(366).optional(),
});

const backupHabitBaseSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).nullable().default(null),
  type: z.enum(habitTypeEnum).default("binary"),
  color: z.string().min(1).max(32).default("#3b82f6"),
  icon: z.string().max(64).nullable().default(null),
  schedule: scheduleSchema,
  targetValue: z.number().int().min(0).nullable().default(null),
  unit: z.string().max(32).nullable().default(null),
  freezeBank: z.number().int().min(0).max(99).default(0),
  positionX: z.number().int().min(0).max(HABIT_GRID_COLUMNS - 1).optional(),
  positionY: z.number().int().min(0).optional(),
  createdAt: z.coerce.date(),
  archivedAt: z.coerce.date().nullable().default(null),
});

const backupHabitV1Schema = backupHabitBaseSchema.superRefine((habit, context) => {
  if ((habit.positionX === undefined) !== (habit.positionY === undefined)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Legacy habit grid coordinates must include both positionX and positionY",
    });
  }
});

const backupHabitV2Schema = backupHabitBaseSchema.extend({
  category: z.string().max(50).nullable().default(null),
  tags: z.array(z.string().max(20)).default([]),
  positionX: z.number().int().min(0).max(HABIT_GRID_COLUMNS - 1),
  positionY: z.number().int().min(0),
});

const backupCheckinSchema = z.object({
  id: z.number().int().positive(),
  habitId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  value: z.number().int().min(0).nullable().default(null),
  note: z.string().max(2000).nullable().default(null),
  createdAt: z.coerce.date(),
});

const backupReminderSchema = z.object({
  id: z.number().int().positive(),
  habitId: z.number().int().positive(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:mm (24h)"),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  enabled: z.boolean().default(true),
});

const backupSettingSchema = z.object({
  key: z.string().min(1).max(128),
  value: z.unknown(),
});

const backupReminderLogSchema = z.object({
  id: z.number().int().positive(),
  reminderId: z.number().int().positive().nullable(),
  habitId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  sentAt: z.coerce.date(),
  tappedAt: z.coerce.date().nullable(),
});

const backupUserPreferencesSchema = z.object({
  id: z.number().int().positive(),
  language: z.enum(["ru", "en"]),
});

const backupV1FileSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().min(1),
  habits: z.array(backupHabitV1Schema).default([]),
  checkins: z.array(backupCheckinSchema).default([]),
  reminders: z.array(backupReminderSchema).default([]),
  reminderLog: z.array(backupReminderLogSchema).default([]),
  settings: z.array(backupSettingSchema).default([]),
  userPreferences: z.array(backupUserPreferencesSchema).default([]),
});

const backupV2FileSchema = z.object({
  version: z.literal(2),
  exportedAt: z.string().min(1),
  habits: z.array(backupHabitV2Schema).default([]),
  checkins: z.array(backupCheckinSchema).default([]),
  reminders: z.array(backupReminderSchema).default([]),
  reminderLog: z.array(backupReminderLogSchema).default([]),
  settings: z.array(backupSettingSchema).default([]),
  userPreferences: z.array(backupUserPreferencesSchema).default([]),
});

const backupFileSchema = z.discriminatedUnion("version", [
  backupV1FileSchema,
  backupV2FileSchema,
]);

const importInputSchema = z.object({
  /** Raw contents of the uploaded backup file. */
  json: z.string().min(2),
});

/* -------------------------------- export ------------------------------- */

/** Serializes a row's timestamps to ISO strings for the JSON backup. */
function toBackupHabit(habit: typeof habits.$inferSelect): BackupHabit {
  return {
    id: habit.id,
    name: habit.name,
    description: habit.description,
    type: habit.type,
    color: habit.color,
    icon: habit.icon,
    schedule: habit.schedule as BackupHabit["schedule"],
    targetValue: habit.targetValue,
    unit: habit.unit,
    freezeBank: habit.freezeBank,
    category: habit.category,
    tags: habit.tags,
    positionX: habit.positionX,
    positionY: habit.positionY,
    createdAt: habit.createdAt.toISOString(),
    archivedAt: habit.archivedAt ? habit.archivedAt.toISOString() : null,
  };
}

function toBackupCheckin(
  checkin: typeof checkins.$inferSelect
): BackupCheckin {
  return {
    id: checkin.id,
    habitId: checkin.habitId,
    date: checkin.date,
    value: checkin.value,
    note: checkin.note,
    createdAt: checkin.createdAt.toISOString(),
  };
}

function toBackupReminder(
  reminder: typeof reminders.$inferSelect
): BackupReminder {
  return {
    id: reminder.id,
    habitId: reminder.habitId,
    time: reminder.time,
    daysOfWeek: reminder.daysOfWeek,
    enabled: reminder.enabled,
  };
}

function toBackupReminderLog(
  row: typeof reminderLog.$inferSelect
): BackupReminderLog {
  return {
    id: row.id,
    reminderId: row.reminderId,
    habitId: row.habitId,
    date: row.date,
    sentAt: row.sentAt.toISOString(),
    tappedAt: row.tappedAt ? row.tappedAt.toISOString() : null,
  };
}

function toBackupUserPreferences(
  row: typeof userPreferences.$inferSelect
): BackupUserPreferences {
  return {
    id: row.id,
    language: row.language,
  };
}

/** Returns every table as a versioned JSON-safe backup object. */
export async function exportDataAction(): Promise<ActionResult<BackupFile>> {
  try {
    const snapshot = db.transaction((tx) => ({
      habitRows: tx.select().from(habits).all(),
      checkinRows: tx.select().from(checkins).all(),
      reminderRows: tx.select().from(reminders).all(),
      reminderLogRows: tx.select().from(reminderLog).all(),
      settingRows: tx.select().from(settings).all(),
      userPreferencesRows: tx.select().from(userPreferences).all(),
    }));

    return {
      ok: true,
      data: {
        version: 2,
        exportedAt: new Date().toISOString(),
        habits: snapshot.habitRows.map(toBackupHabit),
        checkins: snapshot.checkinRows.map(toBackupCheckin),
        reminders: snapshot.reminderRows.map(toBackupReminder),
        reminderLog: snapshot.reminderLogRows.map(toBackupReminderLog),
        settings: snapshot.settingRows.map((row) => ({
          key: row.key,
          value: row.value,
        })),
        userPreferences: snapshot.userPreferencesRows.map(toBackupUserPreferences),
      },
    };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}

/* -------------------------------- import ------------------------------- */

/**
 * Replaces the whole database contents with the uploaded backup, inside a
 * single transaction. Ids are preserved, so historical references keep
 * pointing at the same habits.
 */
export async function importDataAction(
  input: z.input<typeof importInputSchema>
): Promise<
  ActionResult<{
    habits: number;
    checkins: number;
    reminders: number;
    reminderLog: number;
    settings: number;
    userPreferences: number;
  }>
> {
  const parsedInput = importInputSchema.safeParse(input);
  if (!parsedInput.success) {
    return { ok: false, error: firstIssueMessage(parsedInput.error) };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(parsedInput.data.json);
  } catch {
    return { ok: false, error: "Backup file is not valid JSON" };
  }

  const parsed = backupFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid backup file: ${firstIssueMessage(parsed.error)}`,
    };
  }
  const data = parsed.data;

  if (data.version === 2) {
    const cells = new Set<string>();
    for (const habit of data.habits) {
      const cell = `${habit.positionX}:${habit.positionY}`;
      if (cells.has(cell)) {
        return { ok: false, error: "Backup contains duplicate habit grid cells" };
      }
      cells.add(cell);
    }
  } else {
    const cells = new Set<string>();
    for (const habit of data.habits) {
      if (habit.positionX === undefined || habit.positionY === undefined) continue;
      const cell = `${habit.positionX}:${habit.positionY}`;
      if (cells.has(cell)) {
        return { ok: false, error: "Backup contains duplicate habit grid cells" };
      }
      cells.add(cell);
    }
  }

  const habitsToInsert = data.version === 1
    ? (() => {
        const cells = new Set<string>();
        const placed = data.habits.map((habit) => {
          if (habit.positionX === undefined || habit.positionY === undefined) {
            return null;
          }
          const cell = `${habit.positionX}:${habit.positionY}`;
          cells.add(cell);
          return { positionX: habit.positionX, positionY: habit.positionY };
        });

        return data.habits.map((habit, index) => {
          const position = placed[index] ?? (() => {
            const next = nextFreeCell([...cells].map((cell) => {
              const [x, y] = cell.split(":").map(Number);
              return { positionX: x, positionY: y };
            }));
            cells.add(`${next.x}:${next.y}`);
            return { positionX: next.x, positionY: next.y };
          })();
          const { positionX: _positionX, positionY: _positionY, ...legacyHabit } = habit;
          return { ...legacyHabit, category: null, tags: [], ...position };
        });
      })()
    : data.habits;

  // Foreign keys would reject orphans mid-transaction; fail early with a
  // clear message instead.
  const habitIds = new Set(data.habits.map((habit) => habit.id));
  const orphan = [...data.checkins, ...data.reminders, ...data.reminderLog].find(
    (row) => !habitIds.has(row.habitId)
  );
  if (orphan) {
    return {
      ok: false,
      error: `Backup references habit ${orphan.habitId} which is not in the file`,
    };
  }

  {
    const reminderIds = new Set(data.reminders.map((reminder) => reminder.id));
    const orphanLog = data.reminderLog.find(
      (row) => row.reminderId !== null && !reminderIds.has(row.reminderId)
    );
    if (orphanLog) {
      return {
        ok: false,
        error: `Backup references reminder ${orphanLog.reminderId} which is not in the file`,
      };
    }
  }

  try {
    // better-sqlite3 is synchronous: the transaction callback must be sync
    // and execute statements with .run().
    db.transaction((tx) => {
      tx.delete(reminderLog).run();
      tx.delete(checkins).run();
      tx.delete(reminders).run();
      tx.delete(habits).run();
      tx.delete(settings).run();
      tx.delete(userPreferences).run();

       if (habitsToInsert.length > 0) {
         tx.insert(habits).values(habitsToInsert).run();
      }
      if (data.checkins.length > 0) {
        tx.insert(checkins).values(data.checkins).run();
      }
      if (data.reminders.length > 0) {
        tx.insert(reminders).values(data.reminders).run();
      }
      if (data.reminderLog.length > 0) {
        tx.insert(reminderLog).values(data.reminderLog).run();
      }
      const settingsRows = data.settings.filter(
        (row) => row.value !== undefined && row.value !== null
      );
      if (settingsRows.length > 0) {
        tx
          .insert(settings)
          .values(settingsRows.map((row) => ({ key: row.key, value: row.value })))
          .run();
      }
      if (data.userPreferences.length > 0) {
        tx.insert(userPreferences).values(data.userPreferences).run();
      }
    }, { behavior: "immediate" });
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: {
      habits: data.habits.length,
      checkins: data.checkins.length,
      reminders: data.reminders.length,
      reminderLog: data.reminderLog.length,
      settings: data.settings.length,
      userPreferences: data.userPreferences.length,
    },
  };
}
