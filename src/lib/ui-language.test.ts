import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  getStoredLanguage,
  loadDictionary,
} from "@/lib/ui-language";
import en from "@/locales/en.json";
import ru from "@/locales/ru.json";

/**
 * Language defaults and lazy dictionaries.
 *
 * A fresh install renders English, an explicit stored choice is never
 * rewritten, and only the selected dictionary ships in the client bundle.
 * These tests cover the module's observable pieces: the stored-language
 * reader, the dictionary loader, the pre-paint script that runs before React
 * mounts, and the import graph that decides what reaches the client.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

interface FakeStorage {
  values: Map<string, string>;
  writes: string[];
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function fakeStorage(initial?: Record<string, string>): FakeStorage {
  const values = new Map(Object.entries(initial ?? {}));
  const writes: string[] = [];
  return {
    values,
    writes,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      writes.push(key);
      values.set(key, value);
    },
  };
}

/** Extracts and runs the pre-paint script from the root layout. */
function runAppearanceInitScript(storedLanguage?: string) {
  const source = read("src/app/layout.tsx");
  const match = source.match(/const appearanceInitScript = `([\s\S]*?)`;/);
  expect(match).not.toBeNull();

  const storage = fakeStorage(
    storedLanguage === undefined ? {} : { [LANGUAGE_STORAGE_KEY]: storedLanguage }
  );
  const documentElement = { lang: "en", setAttribute: () => {} };
  const document = { documentElement };

  new Function("localStorage", "document", match![1])(storage, document);

  return documentElement.lang;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("default language", () => {
  it("defaults to English", () => {
    expect(DEFAULT_LANGUAGE).toBe("en");
  });

  it("reads English when nothing is stored", () => {
    vi.stubGlobal("window", { localStorage: fakeStorage() });

    expect(getStoredLanguage()).toBe("en");
  });

  it.each(["ru", "en"])("preserves an explicitly stored %s choice", (language) => {
    const storage = fakeStorage({ [LANGUAGE_STORAGE_KEY]: language });
    vi.stubGlobal("window", { localStorage: storage });

    expect(getStoredLanguage()).toBe(language);
    expect(storage.writes).toEqual([]);
  });

  it("ignores an unknown stored value and never rewrites it", () => {
    const storage = fakeStorage({ [LANGUAGE_STORAGE_KEY]: "de" });
    vi.stubGlobal("window", { localStorage: storage });

    expect(getStoredLanguage()).toBe("en");
    expect(storage.writes).toEqual([]);
  });
});

describe("pre-paint language", () => {
  it.each([
    [undefined, "en"],
    ["en", "en"],
    ["ru", "ru"],
    ["de", "en"],
  ])("falls back correctly for stored value %s", (stored, expected) => {
    expect(runAppearanceInitScript(stored as string | undefined)).toBe(expected);
  });
});

describe("lazy dictionaries", () => {
  it("keeps both dictionaries key-compatible", () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  });

  it("loads the default dictionary without a network chunk", async () => {
    expect(await loadDictionary("en")).toEqual(en);
  });

  it("loads the Russian dictionary on demand", async () => {
    expect(await loadDictionary("ru")).toEqual(ru);
  });

  it("does not import the unselected dictionary eagerly", () => {
    const source = read("src/lib/ui-language.ts");

    expect(source).not.toMatch(/from\s+["']@\/locales\/ru\.json["']/);
    expect(source).toMatch(/import\(\s*["']@\/locales\/ru\.json["']\s*\)/);
  });
});

describe("server-side report translations", () => {
  it("keeps both languages available outside the client bundle", async () => {
    const { translateReport } = await import("@/lib/report-i18n");

    expect(translateReport("en", "schedule.everyDay")).toBe(en["schedule.everyDay"]);
    expect(translateReport("ru", "schedule.everyDay")).toBe(ru["schedule.everyDay"]);
  });
});
