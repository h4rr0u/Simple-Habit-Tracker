#!/usr/bin/env node
/**
 * Builds the desktop Telegram bundle (`app/bot.mjs`) from `desktop/bot-entry.mjs`.
 *
 * A single ESM file is emitted for the pinned Node 22 runtime:
 *
 *   - `format: "esm"`, `platform: "node"`, `target: "node22"`;
 *   - better-sqlite3 stays external so the packaged native addon is loaded by
 *     Node (not inlined or rebuilt by esbuild);
 *   - `next/cache` stays external too: the bundle runs inside the staged
 *     standalone app, which already ships Next.js;
 *   - the `@/*` alias from `tsconfig.json` is resolved against `src/`;
 *   - a `createRequire` banner keeps CommonJS dynamic `require()` calls inside
 *     bundled dependencies working from an ES module.
 *
 * Usage: node scripts/build-bot.mjs [outfile]
 * Default outfile: desktop/runtime/bot.mjs
 */

import { mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(ROOT, "src");
const ENTRY = join(ROOT, "desktop", "bot-entry.mjs");
const DEFAULT_OUTFILE = join(ROOT, "desktop", "runtime", "bot.mjs");

const BANNER = [
  'import { createRequire as __habitCreateRequire } from "node:module";',
  "const require = __habitCreateRequire(import.meta.url);",
].join("\n");

/** Resolves `@/...` imports the same way TypeScript does. */
const aliasPlugin = {
  name: "tsconfig-paths",
  setup(build) {
    build.onResolve({ filter: /^@\// }, async (args) => {
      const result = await build.resolve(`./${args.path.slice(2)}`, {
        kind: args.kind,
        importer: args.importer,
        resolveDir: SRC_DIR,
      });
      if (result.errors.length > 0) return { errors: result.errors };
      return { path: result.path, namespace: result.namespace };
    });
  },
};

/**
 * Next has no `exports` map, so an external ESM `import "next/cache"` cannot be
 * resolved by Node (extensionless CJS file). The bot runs outside a request
 * scope where `revalidatePath` has nothing to invalidate, so it is replaced by
 * a no-op shim instead of pulling Next's server internals into the bundle.
 */
const NEXT_CACHE_NS = "next-cache-shim";
const nextCachePlugin = {
  name: "next-cache-shim",
  setup(build) {
    build.onResolve({ filter: /^next\/cache$/ }, () => ({
      path: "next/cache",
      namespace: NEXT_CACHE_NS,
    }));
    build.onLoad({ filter: /.*/, namespace: NEXT_CACHE_NS }, () => ({
      contents: [
        "const noop = () => {};",
        "export const revalidatePath = noop;",
        "export const revalidateTag = noop;",
        "export const unstable_cache = (fn) => fn;",
        "export const unstable_noStore = noop;",
        "export const unstable_expirePath = noop;",
        "export const unstable_expireTag = noop;",
        "export const unstable_cacheLife = noop;",
        "export const unstable_cacheTag = noop;",
      ].join("\n"),
      loader: "js",
    }));
    build.onResolve({ filter: /^next(\/|$)/ }, () => ({ external: true }));
  },
};

/**
 * Builds the bot bundle.
 *
 * @param {string} [outfile] absolute destination (defaults to
 *   `desktop/runtime/bot.mjs`).
 * @returns {Promise<string>} the written file path
 */
export async function buildBot(outfile = DEFAULT_OUTFILE) {
  const { build } = await import("esbuild");
  const destination = resolve(outfile);

  mkdirSync(dirname(destination), { recursive: true });

  await build({
    absWorkingDir: ROOT,
    entryPoints: [ENTRY],
    outfile: destination,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    tsconfig: join(ROOT, "tsconfig.json"),
    external: ["better-sqlite3"],
    banner: { js: BANNER },
    plugins: [aliasPlugin, nextCachePlugin],
    logLevel: "silent",
  });

  return destination;
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const requested = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_OUTFILE;
  buildBot(requested).then(
    (file) => {
      const { size } = statSync(file);
      console.log(`[build-bot] wrote ${file} (${(size / 1024).toFixed(0)} KiB)`);
    },
    (error) => {
      console.error("[build-bot] failed:", error);
      process.exit(1);
    },
  );
}