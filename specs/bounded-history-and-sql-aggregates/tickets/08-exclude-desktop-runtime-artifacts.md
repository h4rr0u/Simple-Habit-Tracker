# 08: Exclude unused artifacts from the desktop runtime package

**What to build:** The packaged desktop runtime omits installer EXEs, sharp/libvips and TypeScript, reducing the runtime by roughly 66 MB while installer builds and development/build tooling keep working.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] The built desktop runtime contains no `installer/*.exe`, sharp/libvips or TypeScript files.
- [x] Installer builds and development tooling still work; installer artifacts are still generated for release.
- [x] The packaged app starts and serves the app and database normally.
- [x] Verification checks the built package contents, and no runtime code depends on the excluded files.

## Result

**What changed**

- `next.config.ts`: `outputFileTracingExcludes["/**"]` now also lists `./installer/**`, `./node_modules/sharp/**`, `./node_modules/@img/**` and `./node_modules/typescript/**`. The installer entry stops the whole-repo trace caused by `process.cwd()` in the autostart route; the package entries document the unreachable trees (Next applies per-route traces only, so pruning below is still required for `next-server.js.nft.json`).
- `scripts/runtime-contents.mjs` (new): `findExcludedArtifacts(root)` reports `installer/` (only when it directly holds an `.exe`), `node_modules/sharp`, `node_modules/@img` and `node_modules/typescript` as POSIX-relative sorted paths; `pruneExcludedArtifacts(root)` removes those trees and returns what it removed. Both are suffix-matched, so they also catch the trees nested under `app/` in the staged runtime. Small CLI for manual inspection.
- `scripts/copy-static.mjs`: prunes the excluded trees from the standalone output after stripping env files, returns `excludedRemoved`, and logs them.
- `scripts/build-desktop.mjs`: `verifyExcludedRuntimeContents()` prunes and then hard-fails the build if any excluded tree survives in `desktop/runtime/package`, called right after `verifyCleanRuntime()`.
- `docs/desktop.md`: stage-scan paragraph records the pruning/re-check and why the files are unreachable (no `next/image`; standalone server embeds its config).
- Tests: `src/build/runtime-contents.test.ts` (finder/pruner, installer false positives, idempotence), `src/build/desktop-runtime.test.ts` (real `desktop/runtime/package` and `dist/resources` contain no excluded trees, plus a guard that no app source imports `next/image` or `sharp`, which is the assumption pruning rests on), `src/build/next-config.test.ts` (trace-exclude patterns), `src/build/standalone-trace.test.ts` (route traces forbid `installer/`).
- `scripts/runtime-contents.mjs` only treats a vanished directory (`ENOENT`) as clean; other read errors (permissions, locks) now propagate so the packaging gate cannot pass silently.

**Evidence**

- `npm run desktop:build` (full, bot bundle included) completed: Telegram bundle built, installer regenerated at 33,063,012 bytes (31.5 MB), staged runtime 42.7 MiB with `app/bot.mjs` present and no `installer/`, `sharp`, `@img` or `typescript` trees.
- `npm run desktop:build:fast` earlier: installer regenerated at 32,798,617 bytes (31.3 MB) vs 40,740,206 bytes (38.9 MB) before.
- `dist/resources` = 40.6 MiB (fast build); `installer/`, `node_modules/sharp`, `node_modules/@img` and `node_modules/typescript` absent, `findExcludedArtifacts` returns `[]`.
- `node scripts/copy-static.mjs` on a real web build printed `unreachable trees removed: node_modules/@img, node_modules/sharp, node_modules/typescript`.
- Boot check on the full-build package: `C:\node22\node.exe desktop/runtime/package/server.mjs` with a temp `HABIT_DATA_DIR`, free `PORT` and startup token served `GET /` → 200, `x-habit-desktop-ready: 1`, 48,564-byte HTML (`<html lang="en">`), created `<temp>/data/habit-tracker.db`, exited cleanly on `shutdown` (exit 0) with no log line mentioning sharp/@img/libvips/typescript.
- No `next/image` or `sharp` import anywhere in `src/`; the only match is the explanatory comment in `desktop-runtime.test.ts`.

**Checks**

- `npm run test` — 50 files / 496 tests passed.
- `npx tsc --noEmit` — clean.
- `npm run lint` — 0 errors, 16 pre-existing warnings.
- `npm run build` — succeeded after the config change (app code unchanged since).
- `npx vitest run src/build/` — 4 files / 11 tests passed against the rebuilt package.

**Not verified**

- The GUI shell (`src-tauri` binary) was not launched; the packaged supervisor/web server was booted directly under Node 22, which is how Tauri spawns it.
- The Telegram bot bundle was built and packaged but not started inside the packaged app (no token configured for the boot check).