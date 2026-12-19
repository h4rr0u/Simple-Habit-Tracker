# 06: Default to English and load dictionaries lazily

**What to build:** An **Owner** with no saved language choice gets English by default, while an explicitly saved `ru` or `en` choice is preserved. Only the selected dictionary loads on the client; choosing the other language fetches it with a short loading state.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] A fresh profile uses English with `<html lang>` falling back to `en`; a stored explicit `ru` or `en` choice is respected and never overwritten.
- [x] The unselected dictionary is absent from the initial client payload; switching to Russian loads it lazily and may briefly show a loading state.
- [x] Both languages still translate all existing UI, and stored-language pre-paint behavior remains correct.
- [x] Server-only report rendering continues to work.

## Result

- Extracted the language rules out of the React provider into a new plain-TS module `src/lib/ui-language.ts`: `LANGUAGE_STORAGE_KEY`, `Language`, `TranslationKey`, `Dictionary`, `LANGUAGE_OPTIONS`, `DEFAULT_LANGUAGE` (now `"en"`), `isLanguage`, read-only `getStoredLanguage()`, and `loadDictionary()`. The module imports `en` statically and pulls `ru` in through `await import("@/locales/ru.json")`, caching it per session.
- `getStoredLanguage()` never writes, so a stored `ru`/`en` choice survives untouched; missing or unknown values fall back to `en`.
- Rewrote `src/components/language-provider.tsx` to start from English and lazily swap dictionaries via `loadDictionary`. A request counter drops out-of-order loads, and a failed chunk falls back to the dictionary already in memory — selector, `<html lang>` and desktop language all revert with it, so the UI never claims a language it cannot render. It still re-exports `Language`, `TranslationKey`, `DEFAULT_LANGUAGE`, `LANGUAGE_OPTIONS` and `LANGUAGE_STORAGE_KEY`, so all 42 consumers keep their import path and API.
- `src/app/layout.tsx`: `<html lang="en">`, and the pre-paint script now resolves the stored value to `ru`/`en` with an explicit `en` fallback instead of leaving `lang` alone.
- Added `src/lib/ui-language.test.ts` (14 tests, colocated with the module like other `src/lib` logic) covering the default, stored-choice preservation, pre-paint script behaviour (extracted from `layout.tsx` source and executed against a fake storage), dictionary parity, the lazy-import contract (source must use `import()` and must not statically import `ru.json`), and `translateReport` for both languages.
- Known trade-off: a stored-`ru` Owner sees English copy from the server render until the `ru` chunk resolves, because the server cannot read `localStorage` and English is the shipped default. That is the brief loading state the ticket allows; the choice is never rewritten and the reload after it settles is Russian.
- `src/lib/report-i18n.ts` is unchanged; it still bundles both dictionaries server-side for exports and reports.

### Checks run

- `npx vitest run src/lib/ui-language.test.ts` — 14 passed.
- `npm run test` — 47 files / 486 tests passed.
- `npx tsc --noEmit` — clean (exit 0).
- `npm run lint` — 0 errors, 16 pre-existing warnings in `src/actions/data.ts` / `src/actions/data.test.ts` only.
- `npm run build` — succeeded. Russian strings land in a lone chunk (`.next/static/chunks/11a38edcdfcf310b.js`, 34 kB) that appears in no page's initial chunk list; only the shared dynamic-import loader references it, and that loader holds no Russian text.
- Manual prod check (`npx next start -p 3123`): fresh origin shows English UI with `lang="en"` and no `ru` chunk fetched; switching to Русский loads the chunk on demand and translates the UI; reloads keep `ru`; switching back to English persists `en`. No console errors.
- Manual chunk-failure check (same server, script loader patched to 404 the `ru` chunk): after picking Русский the heading, selector and `<html lang>` all stayed English instead of claiming Russian, storage kept `ru`, and the next reload loaded the chunk and rendered Russian. Console showed only the expected 404.

### Manual scenario to re-check

1. Clear `habit-tracker:language` in devtools and reload `/settings` — UI is English and `<html lang="en">`.
2. Pick Русский — UI turns Russian; in the Network tab the `ru.json` chunk arrives on that click, not on load.
3. Reload — still Russian, storage reads `ru`.
4. Pick English, reload — still English, storage reads `en`.
5. Block the `ru` chunk in devtools and pick Русский — copy, selector and `lang` stay English while storage keeps `ru`; unblock and reload — Russian.
