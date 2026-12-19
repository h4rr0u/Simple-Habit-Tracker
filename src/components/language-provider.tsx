"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import en from "@/locales/en.json";
import { syncDesktopLanguage } from "@/lib/desktop-bridge";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  getStoredLanguage,
  loadDictionary,
  type Dictionary,
  type Language,
  type TranslationKey,
} from "@/lib/ui-language";

/**
 * Lightweight client-side i18n: a React context backed by the JSON
 * dictionaries in src/locales. The selected language lives in localStorage,
 * so URLs stay untouched and the choice survives a reload.
 *
 * English ships in the initial bundle; the other dictionary is fetched by
 * `loadDictionary` the first time it is selected, so a brief loading state
 * (previous copy still shown) is possible on that first switch.
 */

export type { Language, TranslationKey } from "@/lib/ui-language";
export {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
} from "@/lib/ui-language";

/** Values interpolated into `{placeholder}` slots of a translation. */
export type TranslationVars = Record<string, string | number>;

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match
  );
}

interface LanguageContextValue {
  /** Currently selected language. */
  language: Language;
  /** Changes the language, persists it and updates <html lang>. */
  setLanguage: (language: Language) => void;
  /** Looks up a dictionary key and interpolates `{placeholders}`. */
  t: (key: TranslationKey, vars?: TranslationVars) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // The server render and the first client render both use the default, so
  // hydration stays consistent; the stored choice is applied after mount.
  const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE);
  const [dictionary, setDictionary] = useState<Dictionary>(en as Dictionary);
  // Drops a late dictionary load when the user picked another language since.
  const request = useRef(0);
  // The language `dictionary` actually holds, so a failed load can fall back
  // to copy we can render instead of claiming a language we cannot.
  const loadedLanguage = useRef<Language>(DEFAULT_LANGUAGE);

  /** Applies a language without persisting it (used for the stored choice). */
  const applyLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    document.documentElement.lang = next;
    // Keep the native tray / error copy in the same language. No-op in browser.
    void syncDesktopLanguage(next);

    const id = ++request.current;
    void loadDictionary(next)
      .then((loaded) => {
        if (request.current !== id) return;
        loadedLanguage.current = next;
        setDictionary(loaded);
      })
      .catch(() => {
        if (request.current !== id) return;
        // Chunk failure: fall back to the dictionary already in memory. The
        // stored choice is left untouched, so the next load retries it.
        const fallback = loadedLanguage.current;
        setLanguageState(fallback);
        document.documentElement.lang = fallback;
        void syncDesktopLanguage(fallback);
      });
  }, []);

  useEffect(() => {
    applyLanguage(getStoredLanguage());
  }, [applyLanguage]);

  const setLanguage = useCallback(
    (next: Language) => {
      applyLanguage(next);
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      } catch {
        // Private mode / disabled storage: the language still changes for this session.
      }
    },
    [applyLanguage]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key, vars) =>
        interpolate(dictionary[key] ?? en[key] ?? key, vars),
    }),
    [dictionary, language, setLanguage]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** Accesses the current language and translation helper. */
export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}
