import en from "@/locales/en.json";

/**
 * UI language defaults and dictionary loading.
 *
 * English is the default and ships statically; Russian is fetched through a
 * dynamic import the first time it is selected, so the unused dictionary stays
 * out of the initial client bundle. The selected language lives in
 * localStorage, so URLs stay untouched and the choice survives a reload.
 */

/** localStorage key; keep in sync with the pre-paint script in app/layout.tsx. */
export const LANGUAGE_STORAGE_KEY = "habit-tracker:language";

export type Language = "ru" | "en";

/**
 * Keys are identical in both dictionaries; `language-provider.test.ts` pins
 * that parity so English alone can type every translation call.
 */
export type TranslationKey = keyof typeof en;

export type Dictionary = Record<TranslationKey, string>;

export const LANGUAGE_OPTIONS: Array<{ id: Language; label: string }> = [
  { id: "ru", label: "Русский" },
  { id: "en", label: "English" },
];

export const DEFAULT_LANGUAGE: Language = "en";

export function isLanguage(value: unknown): value is Language {
  return value === "ru" || value === "en";
}

/** Returns the stored language, falling back to the default. Never writes. */
export function getStoredLanguage(): Language {
  if (typeof window === "undefined") return DEFAULT_LANGUAGE;
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

const loaded: Partial<Record<Language, Dictionary>> = {
  en: en as Dictionary,
};

/**
 * Resolves a dictionary, fetching the unselected language on demand. The
 * result is cached for the session, so a second switch is instant.
 */
export async function loadDictionary(language: Language): Promise<Dictionary> {
  if (language === "en") return loaded.en as Dictionary;
  if (!loaded.ru) {
    const russian = await import("@/locales/ru.json");
    loaded.ru = russian.default as Dictionary;
  }
  return loaded.ru;
}
