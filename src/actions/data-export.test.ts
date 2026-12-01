import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbPath = vi.hoisted(() => {
  const dir = (process.env.TEMP ?? process.env.TMP ?? ".").replace(/\\/g, "/");
  const file = `${dir}/habit-tracker-data-export-test-${process.pid}.db`;
  process.env.DATABASE_URL = file;
  return file;
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/db/index";
import { checkins, habits, reminderLog, reminders, settings, userPreferences } from "@/db/schema";
import { exportDataAction } from "./data";

const migrationsDir = fileURLToPath(new URL("../../drizzle/", import.meta.url));

function applyMigrations(): void {
  for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()) {
    db.$client.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
  }
}

beforeAll(applyMigrations);
beforeEach(async () => {
  await db.delete(reminderLog);
  await db.delete(checkins);
  await db.delete(reminders);
  await db.delete(habits);
  await db.delete(settings);
  await db.delete(userPreferences);
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});

describe("exportDataAction v2", () => {
  it("exports every persisted collection and complete JSON-safe rows as version 2", async () => {
    const createdAt = new Date("2024-05-06T07:08:09.000Z");
    const archivedAt = new Date("2024-05-07T08:09:10.000Z");
    const checkinCreatedAt = new Date("2024-05-08T09:10:11.000Z");
    const sentAt = new Date("2024-05-09T10:11:12.000Z");
    const tappedAt = new Date("2024-05-09T10:13:14.000Z");

    await db.insert(habits).values({
      id: 11,
      name: "Complete habit",
      description: null,
      type: "binary",
      color: "#3b82f6",
      icon: null,
      schedule: { mode: "daily" },
      targetValue: null,
      unit: null,
      freezeBank: 0,
      category: "Health",
      tags: ["daily", "care"],
      positionX: 3,
      positionY: 8,
      createdAt,
      archivedAt,
    });
    await db.insert(habits).values({
      id: 12,
      name: "Empty optional fields",
      description: null,
      type: "binary",
      color: "#3b82f6",
      icon: null,
      schedule: { mode: "daily" },
      targetValue: null,
      unit: null,
      freezeBank: 0,
      category: null,
      tags: [],
      positionX: 0,
      positionY: 9,
      createdAt,
      archivedAt: null,
    });
    await db.insert(checkins).values({
      id: 21,
      habitId: 11,
      date: "2024-05-08",
      value: null,
      note: null,
      createdAt: checkinCreatedAt,
    });
    await db.insert(reminders).values({
      id: 31,
      habitId: 11,
      time: "09:30",
      daysOfWeek: [1, 3, 5],
      enabled: true,
    });
    await db.insert(reminderLog).values({
      id: 41,
      reminderId: 31,
      habitId: 11,
      date: "2024-05-09",
      sentAt,
      tappedAt,
    });
    await db.insert(reminderLog).values({
      id: 42,
      reminderId: null,
      habitId: 12,
      date: "2024-05-10",
      sentAt,
      tappedAt: null,
    });
    await db.insert(settings).values({ key: "language", value: "en" });
    await db.insert(userPreferences).values({ id: 1, language: "ru" });

    const result = await exportDataAction();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const backup = JSON.parse(JSON.stringify(result.data));

    expect(backup.version).toBe(2);
    expect(backup.habits).toEqual([
      {
        id: 11, name: "Complete habit", description: null, type: "binary", color: "#3b82f6", icon: null,
        schedule: { mode: "daily" }, targetValue: null, unit: null, freezeBank: 0,
        category: "Health", tags: ["daily", "care"], positionX: 3, positionY: 8,
        createdAt: createdAt.toISOString(), archivedAt: archivedAt.toISOString(),
      },
      {
        id: 12, name: "Empty optional fields", description: null, type: "binary", color: "#3b82f6", icon: null,
        schedule: { mode: "daily" }, targetValue: null, unit: null, freezeBank: 0,
        category: null, tags: [], positionX: 0, positionY: 9,
        createdAt: createdAt.toISOString(), archivedAt: null,
      },
    ]);
    expect(backup.checkins).toEqual([
      { id: 21, habitId: 11, date: "2024-05-08", value: null, note: null, createdAt: checkinCreatedAt.toISOString() },
    ]);
    expect(backup.reminders).toEqual([
      { id: 31, habitId: 11, time: "09:30", daysOfWeek: [1, 3, 5], enabled: true },
    ]);
    expect(backup.reminderLog).toEqual([
      { id: 41, reminderId: 31, habitId: 11, date: "2024-05-09", sentAt: sentAt.toISOString(), tappedAt: tappedAt.toISOString() },
      { id: 42, reminderId: null, habitId: 12, date: "2024-05-10", sentAt: sentAt.toISOString(), tappedAt: null },
    ]);
    expect(backup.settings).toEqual([{ key: "language", value: "en" }]);
    expect(backup.userPreferences).toEqual([{ id: 1, language: "ru" }]);
  });

  it("exports version 2 with empty collections when the database has no rows", async () => {
    const result = await exportDataAction();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const backup = JSON.parse(JSON.stringify(result.data));

    expect(backup.version).toBe(2);
    expect(backup.habits).toEqual([]);
    expect(backup.checkins).toEqual([]);
    expect(backup.reminders).toEqual([]);
    expect(backup.reminderLog).toEqual([]);
    expect(backup.settings).toEqual([]);
    expect(backup.userPreferences).toEqual([]);
  });
});
