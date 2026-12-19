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
import { checkins, habits, reminderLog, reminders, settings, userPreferences } from "@/db/schema";
import { cachedPageData, resetPageCache } from "@/lib/page-cache";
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
    category: null, tags: [], positionX: id % 4, positionY: Math.floor(id / 4),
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
    reminderLog: [{ id: 40, reminderId: 30, habitId: 10, date: "2024-05-08", sentAt: timestamp, tappedAt: null }],
    settings: [{ key: "language", value: "en" }],
    userPreferences: [],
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
    userPreferences: await db.select().from(userPreferences),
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
  await db.delete(userPreferences);
});

describe("JSON backup actions", () => {
  it("exports complete v2 habit, preference, and reminder-log rows as JSON", async () => {
    const createdAt = new Date("2024-05-06T07:08:09.000Z");
    const sentAt = new Date("2024-05-08T09:10:11.000Z");
    const tappedAt = new Date("2024-05-08T09:12:13.000Z");
    await db.insert(habits).values([
      {
        ...dbHabit(11, "Tagged habit"),
        category: "Health",
        tags: ["daily", "care"],
        positionX: 3,
        positionY: 8,
        createdAt,
      },
      {
        ...dbHabit(12, "Uncategorized habit"),
        category: null,
        tags: [],
        positionX: 0,
        positionY: 9,
        createdAt,
      },
    ]);
    await db.insert(userPreferences).values({ id: 1, language: "ru" });
    await db.insert(reminderLog).values([
      { id: 31, reminderId: null, habitId: 11, date: "2024-05-08", sentAt, tappedAt },
      { id: 32, reminderId: null, habitId: 12, date: "2024-05-09", sentAt, tappedAt: null },
    ]);

    const result = await exportDataAction();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const backup = JSON.parse(JSON.stringify(result.data));

    expect(backup.habits).toEqual([
      {
        id: 11, name: "Tagged habit", description: null, type: "binary", color: "#3b82f6", icon: null,
        schedule: { mode: "daily" }, targetValue: null, unit: null, freezeBank: 0,
        category: "Health", tags: ["daily", "care"], positionX: 3, positionY: 8,
        createdAt: createdAt.toISOString(), archivedAt: null,
      },
      {
        id: 12, name: "Uncategorized habit", description: null, type: "binary", color: "#3b82f6", icon: null,
        schedule: { mode: "daily" }, targetValue: null, unit: null, freezeBank: 0,
        category: null, tags: [], positionX: 0, positionY: 9,
        createdAt: createdAt.toISOString(), archivedAt: null,
      },
    ]);
    expect(backup.userPreferences).toEqual([{ id: 1, language: "ru" }]);
    expect(backup.reminderLog).toEqual([
      { id: 31, reminderId: null, habitId: 11, date: "2024-05-08", sentAt: sentAt.toISOString(), tappedAt: tappedAt.toISOString() },
      { id: 32, reminderId: null, habitId: 12, date: "2024-05-09", sentAt: sentAt.toISOString(), tappedAt: null },
    ]);
  });

  it("exports version 2, all collections, and JSON-roundtrippable timestamps", async () => {
    await seedExistingRows();
    const result = await exportDataAction();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const backup = JSON.parse(JSON.stringify(result.data));
    expect(backup.version).toBe(2);
    expect(backup).toHaveProperty("userPreferences");
    expect(backup).toHaveProperty("habits");
    expect(backup).toHaveProperty("checkins");
    expect(backup).toHaveProperty("reminders");
    expect(backup).toHaveProperty("reminderLog");
    expect(backup.reminderLog).toEqual([
      { id: 4, reminderId: 3, habitId: 1, date: "2020-01-02", sentAt: timestamp, tappedAt: null },
    ]);
    expect(backup).toHaveProperty("settings");
    expect(backup.habits[0].createdAt).toBe(timestamp);
    expect(backup.checkins[0].createdAt).toBe(timestamp);
    expect(JSON.stringify(backup)).toContain("Existing");
    expect(JSON.stringify(backup)).toContain("old-setting");
    expect(JSON.stringify(backup)).toContain("2020-01-02");
  });

  it("accepts a valid v2 backup with category, tags, and explicit grid coordinates", async () => {
    const v2Habit = {
      ...backupHabit(10, "V2 habit"),
      category: "Health",
      tags: ["daily", "care"],
      positionX: 3,
      positionY: 8,
    };
    const result = await importDataAction({
      json: JSON.stringify(validBackup({ version: 2, habits: [v2Habit], userPreferences: [] })),
    });

    expect(result.ok).toBe(true);
    expect(await db.select().from(habits)).toMatchObject([
      { id: 10, name: "V2 habit", category: "Health", tags: ["daily", "care"], positionX: 3, positionY: 8 },
    ]);
  });

  it("imports a valid backup as a true replacement and returns collection counts", async () => {
    await seedExistingRows();
    const result = await importDataAction({ json: JSON.stringify(validBackup()) });
    expect(result).toEqual({ ok: true, data: { habits: 1, checkins: 1, reminders: 1, reminderLog: 1, settings: 1, userPreferences: 0 } });
    const rows = await tableSnapshot();
    expect(rows.habits.map(({ id, name }) => ({ id, name }))).toEqual([{ id: 10, name: "Imported" }]);
    expect(rows.checkins.map(({ id, habitId }) => ({ id, habitId }))).toEqual([{ id: 20, habitId: 10 }]);
    expect(rows.reminders.map(({ id, habitId }) => ({ id, habitId }))).toEqual([{ id: 30, habitId: 10 }]);
    expect(rows.settings).toEqual([{ key: "language", value: "en" }]);
    expect(rows.reminderLog).toEqual([
      { id: 40, reminderId: 30, habitId: 10, date: "2024-05-08", sentAt: new Date(timestamp), tappedAt: null },
    ]);
    expect(rows.userPreferences).toEqual([]);
  });

  it("round-trips reminder logs with ISO timestamps and nullable tappedAt", async () => {
    const sentAt = new Date("2024-05-08T09:10:11.000Z");
    const tappedAt = new Date("2024-05-08T09:12:13.000Z");
    await db.insert(habits).values(dbHabit(1, "Reminder habit"));
    await db.insert(reminders).values([
      { id: 2, habitId: 1, time: "09:30", daysOfWeek: [1, 3, 5], enabled: true },
    ]);
    await db.insert(reminderLog).values([
      { id: 3, reminderId: 2, habitId: 1, date: "2024-05-08", sentAt, tappedAt },
      { id: 4, reminderId: null, habitId: 1, date: "2024-05-09", sentAt, tappedAt: null },
    ]);

    const exported = await exportDataAction();
    expect(exported.ok).toBe(true);
    if (!exported.ok) throw new Error(exported.error);
    expect(JSON.parse(JSON.stringify(exported.data)).reminderLog).toEqual([
      { id: 3, reminderId: 2, habitId: 1, date: "2024-05-08", sentAt: sentAt.toISOString(), tappedAt: tappedAt.toISOString() },
      { id: 4, reminderId: null, habitId: 1, date: "2024-05-09", sentAt: sentAt.toISOString(), tappedAt: null },
    ]);

    await db.delete(reminderLog);
    const imported = await importDataAction({ json: JSON.stringify(exported.data) });
    expect(imported).toEqual({ ok: true, data: { habits: 1, checkins: 0, reminders: 1, reminderLog: 2, settings: 0, userPreferences: 0 } });
    expect(await db.select().from(reminderLog)).toEqual([
      { id: 3, reminderId: 2, habitId: 1, date: "2024-05-08", sentAt, tappedAt },
      { id: 4, reminderId: null, habitId: 1, date: "2024-05-09", sentAt, tappedAt: null },
    ]);
  });

  it("round-trips every habit field and preserves unique grid cells", async () => {
    const first = { ...dbHabit(11, "Tagged"), category: "Health", tags: ["daily", "care"], positionX: 3, positionY: 8, archivedAt: new Date(timestamp) };
    const second = { ...dbHabit(12, "Empty labels"), category: null, tags: [], positionX: 0, positionY: 9 };
    await db.insert(habits).values([first, second]);

    const exported = await exportDataAction();
    expect(exported.ok).toBe(true);
    if (!exported.ok) throw new Error(exported.error);
    const roundTrip = await importDataAction({ json: JSON.stringify(exported.data) });
    expect(roundTrip.ok).toBe(true);
    const rows = await db.select().from(habits);
    expect(rows).toEqual([first, second]);
    expect(new Set(rows.map(({ positionX, positionY }) => `${positionX},${positionY}`)).size).toBe(rows.length);
  });

  it("imports legacy v1 habits with defaults and deterministic collision-free cells", async () => {
    const habitsWithoutV2Fields = [
      backupHabit(10, "Legacy A"),
      backupHabit(11, "Legacy B"),
      backupHabit(12, "Legacy C"),
    ].map((habit) => {
      const { category: _category, tags: _tags, positionX: _positionX, positionY: _positionY, ...legacyHabit } = habit;
      return legacyHabit;
    });
    const legacy = validBackup({ habits: habitsWithoutV2Fields, userPreferences: undefined });
    const firstImport = await importDataAction({ json: JSON.stringify(legacy) });
    expect(firstImport.ok).toBe(true);
    const firstRows = await db.select().from(habits);
    expect(firstRows.map(({ category, tags }) => [category, tags])).toEqual([[null, []], [null, []], [null, []]]);
    const firstCells = firstRows.map(({ positionX, positionY }) => [positionX, positionY]);
    expect(new Set(firstCells.map(([x, y]) => `${x},${y}`)).size).toBe(firstCells.length);

    await db.delete(habits);
    const secondImport = await importDataAction({ json: JSON.stringify(legacy) });
    expect(secondImport.ok).toBe(true);
    const secondRows = await db.select().from(habits);
    expect(secondRows.map(({ positionX, positionY }) => [positionX, positionY])).toEqual(firstCells);
  });

  it("preserves explicit v1 cells while assigning missing positions around them deterministically", async () => {
    const legacyHabits = [
      (() => { const { category: _category, tags: _tags, positionX: _positionX, positionY: _positionY, ...habit } = backupHabit(10, "Missing first"); return habit; })(),
      (() => { const { category: _category, tags: _tags, ...habit } = backupHabit(11, "Explicit first cell"); return { ...habit, positionX: 0, positionY: 0 }; })(),
      (() => { const { category: _category, tags: _tags, positionX: _positionX, positionY: _positionY, ...habit } = backupHabit(12, "Missing second"); return habit; })(),
    ];
    const legacy = validBackup({ habits: legacyHabits, userPreferences: undefined });

    const result = await importDataAction({ json: JSON.stringify(legacy) });

    expect(result.ok).toBe(true);
    const rows = await db.select().from(habits);
    const cells = rows.map(({ positionX, positionY }) => `${positionX},${positionY}`);
    expect(new Set(cells).size).toBe(rows.length);
    expect(rows.find(({ id }) => id === 11)).toMatchObject({ positionX: 0, positionY: 0 });
    expect(rows.find(({ id }) => id === 10)).toMatchObject({ positionX: 1, positionY: 0 });
    expect(rows.find(({ id }) => id === 12)).toMatchObject({ positionX: 2, positionY: 0 });
  });

  it.each([
    ["duplicate cells", [{ ...backupHabit(10, "A"), category: null, tags: [], positionX: 1, positionY: 2 }, { ...backupHabit(11, "B"), category: null, tags: [], positionX: 1, positionY: 2 }]],
    ["out-of-range x", [{ ...backupHabit(10, "A"), category: null, tags: [], positionX: 4, positionY: 0 }]],
    ["negative y", [{ ...backupHabit(10, "A"), category: null, tags: [], positionX: 0, positionY: -1 }]],
    ["non-integer y", [{ ...backupHabit(10, "A"), category: null, tags: [], positionX: 0, positionY: 1.5 }]],
  ])("rejects v2 %s coordinates without changing any table", async (_case, v2Habits) => {
    await seedExistingRows();
    const before = await tableSnapshot();
    const result = await importDataAction({ json: JSON.stringify(validBackup({ version: 2, habits: v2Habits })) });
    expect(result.ok).toBe(false);
    expect(await tableSnapshot()).toEqual(before);
  });

  it("round-trips user preferences and leaves singleton preferences absent for legacy v1", async () => {
    await db.insert(userPreferences).values({ id: 1, language: "en" });
    const exported = await exportDataAction();
    expect(exported.ok).toBe(true);
    if (!exported.ok) throw new Error(exported.error);
    expect(exported.data.version).toBe(2);
    expect(exported.data.userPreferences).toEqual([{ id: 1, language: "en" }]);
    await db.delete(userPreferences);
    expect((await importDataAction({ json: JSON.stringify(exported.data) })).ok).toBe(true);
    expect(await db.select().from(userPreferences)).toEqual([{ id: 1, language: "en" }]);

    const legacy = validBackup();
    delete (legacy as Record<string, unknown>).userPreferences;
    expect((await importDataAction({ json: JSON.stringify(legacy) })).ok).toBe(true);
    expect(await db.select().from(userPreferences)).toEqual([]);
  });

  it.each([
    ["malformed JSON", "{"],
    ["unsupported version", JSON.stringify(validBackup({ version: 3 }))],
    ["schema-invalid backup", JSON.stringify(validBackup({ habits: [{ ...backupHabit(10, "Imported"), schedule: { mode: "impossible" } }] }))],
    ["orphan habit reference", JSON.stringify(validBackup({ checkins: [{ id: 20, habitId: 999, date: "2024-05-07", value: null, note: null, createdAt: timestamp }] }))],
  ])("rejects %s without changing any preexisting table", async (_case, json) => {
    await seedExistingRows();
    const before = await tableSnapshot();
    const result = await importDataAction({ json });
    expect(result.ok).toBe(false);
    expect(await tableSnapshot()).toEqual(before);
  });

  it("rolls back reminder logs and every other table when a real uniqueness error occurs mid-transaction", async () => {
    await seedExistingRows();
    await db.insert(userPreferences).values({ id: 1, language: "en" });
    const before = await tableSnapshot();
    const duplicatedCheckins = [
      { id: 20, habitId: 10, date: "2024-05-07", value: 1, note: null, createdAt: timestamp },
      { id: 21, habitId: 10, date: "2024-05-07", value: 2, note: null, createdAt: timestamp },
    ];
    const duplicateReminderLogs = [
      { id: 50, reminderId: null, habitId: 10, date: "2024-05-07", sentAt: timestamp, tappedAt: null },
      { id: 51, reminderId: null, habitId: 10, date: "2024-05-07", sentAt: timestamp, tappedAt: null },
    ];
    const result = await importDataAction({ json: JSON.stringify(validBackup({ checkins: duplicatedCheckins, reminderLog: duplicateReminderLogs })) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/unique|constraint/i);
    expect(await tableSnapshot()).toEqual(before);
  });
});

describe("profile and analytics cache after import", () => {
  async function loadsAround(action: () => Promise<unknown>) {
    const loadProfile = vi.fn().mockResolvedValue("profile");
    const loadAnalytics = vi.fn().mockResolvedValue("analytics");
    const read = async (now: number) => {
      await cachedPageData("profile", "probe", loadProfile, now);
      await cachedPageData("analytics", "probe", loadAnalytics, now);
    };

    await read(0);
    await action();
    await read(1_000);

    return {
      profile: loadProfile.mock.calls.length,
      analytics: loadAnalytics.mock.calls.length,
    };
  }

  beforeEach(() => {
    resetPageCache();
  });

  it("invalidates both pages after a successful import", async () => {
    const loads = await loadsAround(() =>
      importDataAction({ json: JSON.stringify(validBackup()) })
    );

    expect(loads).toEqual({ profile: 2, analytics: 2 });
  });

  it("leaves both pages cached when the import is rejected", async () => {
    const loads = await loadsAround(() =>
      importDataAction({ json: JSON.stringify(validBackup({ version: 3 })) })
    );

    expect(loads).toEqual({ profile: 1, analytics: 1 });
  });
});

afterAll(() => {
  db.$client.close();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
});
