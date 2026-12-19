#!/usr/bin/env node
/**
 * Post-build step for `output: "standalone"` (Next.js 15).
 *
 * `next build` emits a self-contained server under `.next/standalone` but does
 * not copy runtime assets, nor does it prune the env files it auto-copies. This
 * script finishes the bundle:
 *   - `.next/static` -> `.next/standalone/.next/static` (browser bundles),
 *   - `public/`      -> `.next/standalone/public` (static files, if present),
 *   - `drizzle/`     -> `.next/standalone/drizzle` (runtime migrations),
 *   - ensures the better-sqlite3 native addon is present in the traced tree,
 *   - removes auto-copied `.env*` files so no secrets ship in the package,
 *   - prunes trees the runtime never executes (installer artifacts, sharp/libvips,
 *     TypeScript) via `runtime-contents.mjs`.
 *
 * CLI:    node scripts/copy-static.mjs [projectDir]
 * Module: import { copyStandalone } from "./scripts/copy-static.mjs"
 *
 * No third-party dependencies: only node:* modules.
 */

import { cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { pruneExcludedArtifacts } from "./runtime-contents.mjs";

const ENV_FILE = /^\.env(\..*)?$/;
const NATIVE_ADDON = "better_sqlite3.node";
const NATIVE_PACKAGE = "better-sqlite3";

/** Copies a file tree, preserving the destination on Windows copy semantics. */
function copyTree(source, destination) {
  // On Windows, cpSync over an existing directory merges into it; recursive
  // keeps nested dirs and force overwrites files. That matches `cp -R`.
  cpSync(source, destination, { recursive: true, force: true });
}

/** Recursively collect every `better_sqlite3.node` under a directory. */
function findNativeAddons(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === NATIVE_ADDON) found.push(full);
    }
  };
  if (existsSync(root) && statSync(root).isDirectory()) walk(root);
  return found;
}

/** Removes auto-copied env files from the standalone tree without reading them. */
function stripEnvFiles(root) {
  if (!existsSync(root)) return [];
  const removed = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || !ENV_FILE.test(entry.name)) continue;
    rmSync(join(root, entry.name), { force: true });
    removed.push(entry.name);
  }
  return removed;
}

/**
 * Completes the standalone bundle for a built project.
 *
 * @param {string} [projectDir=process.cwd()] Project root containing `.next`.
 * @returns {{ standaloneDir: string; copied: string[]; envFilesRemoved: string[]; excludedRemoved: string[]; nativeAddon: string }} Report.
 */
export function copyStandalone(projectDir = process.cwd()) {
  const root = resolve(projectDir);
  const buildDir = join(root, ".next");
  const standaloneDir = join(buildDir, "standalone");
  const serverFile = join(standaloneDir, "server.js");

  if (!existsSync(serverFile)) {
    throw new Error(
      `Standalone server not found at ${serverFile}. Run \`next build\` with output: "standalone" first.`,
    );
  }

  const copied = [];

  const staticSource = join(buildDir, "static");
  if (!existsSync(staticSource)) {
    throw new Error(`Missing build assets at ${staticSource}. Build may have failed.`);
  }
  copyTree(staticSource, join(standaloneDir, ".next", "static"));
  copied.push(".next/static");

  const publicSource = join(root, "public");
  if (existsSync(publicSource)) {
    copyTree(publicSource, join(standaloneDir, "public"));
    copied.push("public");
  }

  const drizzleSource = join(root, "drizzle");
  if (!existsSync(join(drizzleSource, "meta", "_journal.json"))) {
    throw new Error(
      `Migration journal missing at ${join(drizzleSource, "meta", "_journal.json")}. Runtime migrations need it.`,
    );
  }
  copyTree(drizzleSource, join(standaloneDir, "drizzle"));
  copied.push("drizzle");

  // better-sqlite3 is a native addon: Next traces the JS but the .node binary
  // can be missed. Copy it from the project install if the traced tree lacks it.
  const tracedAddons = findNativeAddons(join(standaloneDir, "node_modules", NATIVE_PACKAGE));
  let nativeAddon = tracedAddons[0] ?? "";
  if (tracedAddons.length === 0) {
    const projectAddons = findNativeAddons(join(root, "node_modules", NATIVE_PACKAGE));
    if (projectAddons.length === 0) {
      throw new Error(
        `Native addon ${NATIVE_ADDON} not found in standalone or project node_modules. Run \`npm ci\` before building.`,
      );
    }
    nativeAddon = projectAddons[0];
    const relative = nativeAddon.slice(join(root, "node_modules").length);
    const destination = join(standaloneDir, "node_modules", relative);
    copyTree(dirname(nativeAddon), dirname(destination));
    copied.push(`node_modules${relative.replaceAll("\\", "/")}`);
  }

  const envFilesRemoved = stripEnvFiles(standaloneDir);

  // The tracer can follow `process.cwd()` and Next's optional deps; none of
  // these trees is executed by the packaged app.
  const excludedRemoved = pruneExcludedArtifacts(standaloneDir);

  return { standaloneDir, copied, envFilesRemoved, excludedRemoved, nativeAddon };
}

/** CLI entry: `node scripts/copy-static.mjs [projectDir]`. */
function main() {
  const projectDir = process.argv[2] ?? process.cwd();
  const report = copyStandalone(projectDir);
  const relative = (value) => value.replace(`${resolve(projectDir)}${process.platform === "win32" ? "\\" : "/"}`, "");
  console.log(`[copy-static] standalone: ${relative(report.standaloneDir)}`);
  console.log(`[copy-static] copied: ${report.copied.join(", ")}`);
  console.log(
    `[copy-static] env files removed: ${report.envFilesRemoved.length > 0 ? report.envFilesRemoved.join(", ") : "none"}`,
  );
  console.log(
    `[copy-static] unreachable trees removed: ${
      report.excludedRemoved.length > 0 ? report.excludedRemoved.join(", ") : "none"
    }`,
  );
  console.log(`[copy-static] native addon: ${relative(report.nativeAddon)}`);
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(`[copy-static] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}