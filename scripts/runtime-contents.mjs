#!/usr/bin/env node
/**
 * Contents contract for the staged desktop runtime.
 *
 * `next build` traces a few trees the packaged app never executes. The trace
 * follows `process.cwd()` from the autostart route, so a local `installer/`
 * folder (the NSIS artifact, ~39 MB) can be copied in, and Next's server trace
 * pulls `sharp` + `@img` (libvips, ~19 MB) for `next/image` and TypeScript
 * (~9 MB) for `next.config.ts` even though the standalone server embeds its
 * config and never optimizes images.
 *
 * The helpers below keep the runtime honest: `copy-static.mjs` prunes the tree
 * and `build-desktop.mjs` refuses to package anything the scan still finds.
 *
 * No third-party dependencies: only node:* modules.
 */

import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, sep } from "node:path";

/** Packages that are build-time or image-optimizer only. */
const EXCLUDED_PACKAGE_TREES = /(^|\/)node_modules\/(sharp|@img|typescript)$/;
const INSTALLER_FOLDER = "installer";
const EXE_FILE = /\.exe$/i;

const toPosix = (value) => value.split(sep).join("/");

/** True when a directory holds an installer executable directly. */
function holdsInstallerExe(fullPath) {
  try {
    return readdirSync(fullPath, { withFileTypes: true }).some(
      (entry) => entry.isFile() && EXE_FILE.test(entry.name),
    );
  } catch (error) {
    // A vanished directory is clean; anything else (permissions, locks) must
    // fail the packaging gate instead of passing as "nothing to prune".
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

/** True when the directory at `relativePath` must not ship. */
function isExcludedDirectory(relativePath, fullPath) {
  if (EXCLUDED_PACKAGE_TREES.test(relativePath)) return true;
  return relativePath.split("/").pop() === INSTALLER_FOLDER && holdsInstallerExe(fullPath);
}

/** Visits excluded directories only; never descends into them. */
function walkExcluded(root, onExcluded) {
  if (!existsSync(root)) return;
  const visit = (dir, relativeDir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const relativePath = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
      const fullPath = join(dir, entry.name);
      if (isExcludedDirectory(relativePath, fullPath)) {
        onExcluded(relativePath, fullPath);
        continue;
      }
      visit(fullPath, relativePath);
    }
  };
  visit(root, "");
}

/**
 * Lists the excluded trees still present under `root`, relative and POSIX.
 *
 * @param {string} root Staged runtime directory.
 * @returns {string[]} Sorted relative paths.
 */
export function findExcludedArtifacts(root) {
  const found = [];
  walkExcluded(root, (relativePath) => found.push(relativePath));
  return found.sort();
}

/**
 * Removes every excluded tree under `root`.
 *
 * @param {string} root Staged runtime directory.
 * @returns {string[]} Sorted relative paths that were removed.
 */
export function pruneExcludedArtifacts(root) {
  const removed = [];
  walkExcluded(root, (relativePath, fullPath) => {
    rmSync(fullPath, { recursive: true, force: true });
    removed.push(relativePath);
  });
  return removed.sort();
}

/** Reads a runtime tree from argv and reports what it would prune. */
function main() {
  const root = process.argv[2];
  if (!root) {
    console.error("Usage: node scripts/runtime-contents.mjs <runtime-dir>");
    process.exit(1);
  }
  const found = findExcludedArtifacts(root);
  console.log(
    found.length > 0
      ? `[runtime-contents] excluded trees present:\n  ${found.join("\n  ")}`
      : "[runtime-contents] no excluded trees",
  );
}

const invokedDirectly =
  process.argv[1] !== undefined && toPosix(process.argv[1]).endsWith("/scripts/runtime-contents.mjs");

if (invokedDirectly) main();