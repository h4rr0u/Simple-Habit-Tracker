import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbPath = vi.hoisted(() => {
  const dir = (process.env.TEMP ?? process.env.TMP ?? ".").replace(/\\/g, "/");
  const file = `${dir}/habit-tracker-data-action-test-${process.pid}.db`;
  process.env.DATABASE_URL = file;
  return file;
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/db/index";
import { checkins, habits, reminderLog, reminders, settings } from "@/db/schema";
import { exportDataAction, importDataAction } from "./data";

const migrationsDir = fileURLToPath(new URL("../../drizzle/", import.meta.url));

function applyMigrations(): void {
  for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()) {
    db.$client.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
  }
}

const timestamp = "2024-05-06T07:08:09.000Z";
function dbHabit(id: number, name: string) {
  return {
    id, name, description: null, type: "binary" as const, color: "#3b82f6", icon: null,
    schedule: { mode: "daily" }, targetValue: null, unit: null, freezeBank: 0,
    createdAt: new Date(timestamp), archivedAt: null,
  };
}
function backupHabit(id: number, name: string) {
  return { ...dbHabit(id, name), createdAt: timestamp };
}
function validBackup(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    exportedAt: timestamp,
    habits: [backupHabit(10, "Imported")],
    checkins: [{ id: 20, habitId: 10, date: "2024-05-07", value: null, note: "done", createdAt: timestamp }],
    reminders: [{ id: 30, habitId: 10, time: "09:30", daysOfWeek: [1, 3, 5], enabled: true }],
    settings: [{ key: "language", value: "en" }],
    ...overrides,
  };
}

async function tableSnapshot() {
  return {
    habits: await db.select().from(habits),
    checkins: await db.select().from(checkins),
    reminders: await db.select().from(reminders),
    settings: await db.select().from(settings),
    reminderLog: await db.select().from(reminderLog),
  };
}

async function seedExistingRows() {
  await db.insert(habits).values(dbHabit(1, "Existing"));
  await db.insert(checkins).values({ id: 2, habitId: 1, date: "2020-01-02", value: 1, note: "old", createdAt: new Date(timestamp) });
  await db.insert(reminders).values({ id: 3, habitId: 1, time: "08:00", daysOfWeek: [1], enabled: true });
  await db.insert(settings).values({ key: "old-setting", value: { retained: true } });
  await db.insert(reminderLog).values({ id: 4, reminderId: 3, habitId: 1, date: "2020-01-02", sentAt: new Date(timestamp), tappedAt: null });
}

beforeAll(applyMigrations);
beforeEach(async () => {
  await db.delete(reminderLog);
  await db.delete(checkins);
  await db.delete(reminders);
  await db.delete(habits);
  await db.delete(settings);
});

describe("JSON backup actions", () => {
  it("exports version 1, all four collections, and JSON-roundtrippable timestamps", async () => {
    await seedExistingRows();
    const result = await exportDataAction();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const backup = JSON.parse(JSON.stringify(result.data));
    expect(backup.version).toBe(1);
    expect(backup).toHaveProperty("habits");
    expect(backup).toHaveProperty("checkins");
    expect(backup).toHaveProperty("reminders");
    expect(backup).toHaveProperty("settings");
    expect(backup.habits[0].createdAt).toBe(timestamp);
    expect(backup.checkins[0].createdAt).toBe(timestamp);
  });

  it("imports a valid backup as a true replacement and returns collection counts", async () => {
    await seedExistingRows();
    const result = await importDataAction({ json: JSON.stringify(validBackup()) });
    expect(result).toEqual({ ok: true, data: { habits: 1, checkins: 1, reminders: 1, settings: 1 } });
    const rows = await tableSnapshot();
    expect(rows.habits.map(({ id, name }) => ({ id, name }))).toEqual([{ id: 10, name: "Imported" }]);
    expect(rows.checkins.map(({ id, habitId }) => ({ id, habitId }))).toEqual([{ id: 20, habitId: 10 }]);
    expect(rows.reminders.map(({ id, habitId }) => ({ id, habitId }))).toEqual([{ id: 30, habitId: 10 }]);
    expect(rows.settings).toEqual([{ key: "language", value: "en" }]);
    expect(rows.reminderLog).toEqual([]);
  });

  it.each([
    ["malformed JSON", "{"],
    ["unsupported version", JSON.stringify(validBackup({ version: 2 }))],
    ["schema-invalid backup", JSON.stringify(validBackup({ habits: [{ ...backupHabit(10, "Imported"), schedule: { mode: "impossible" } }] }))],
    ["orphan habit reference", JSON.stringify(validBackup({ checkins: [{ id: 20, habitId: 999, date: "2024-05-07", value: null, note: null, createdAt: timestamp }] }))],
  ])("rejects %s without changing any preexisting table", async (_case, json) => {
    await seedExistingRows();
    const before = await tableSnapshot();
    const result = await importDataAction({ json });
    expect(result.ok).toBe(false);
    expect(await tableSnapshot()).toEqual(before);
  });

  it("rolls back every table when a real check-in uniqueness error occurs mid-transaction", async () => {
    await seedExistingRows();
    const before = await tableSnapshot();
    const duplicatedCheckins = [
      { id: 20, habitId: 10, date: "2024-05-07", value: 1, note: null, createdAt: timestamp },
      { id: 21, habitId: 10, date: "2024-05-07", value: 2, note: null, createdAt: timestamp },
    ];
    const result = await importDataAction({ json: JSON.stringify(validBackup({ checkins: duplicatedCheckins })) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/unique|constraint/i);
    expect(await tableSnapshot()).toEqual(before);
  });
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});
