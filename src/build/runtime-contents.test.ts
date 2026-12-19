import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The desktop runtime is staged by plain Node scripts, so the contract lives in
// `scripts/runtime-contents.mjs`; this test pins it without a full build.
import { findExcludedArtifacts, pruneExcludedArtifacts } from "../../scripts/runtime-contents.mjs";

/** Builds a fake runtime tree and returns its root. */
function makeRuntime(files: string[]): string {
  const root = mkdtempSync(path.join(tmpdir(), "habit-runtime-"));
  for (const file of files) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, "x");
  }
  return root;
}

const INSTALLER_FILES = [
  "installer/Habit Tracker_1.6.0_x64-setup.exe",
  "installer/Habit Tracker_1.6.0_x64-setup.exe.sig",
  "installer/latest.json",
];

const EXCLUDED_TREES = [
  "node_modules/sharp/package.json",
  "node_modules/@img/sharp-win32-x64/lib/libvips-42.dll",
  "node_modules/@img/colour/color.cjs",
  "node_modules/typescript/lib/typescript.js",
];

const KEPT_FILES = [
  "server.js",
  "app/server.js",
  "app/node_modules/next/dist/lib/typescript/runTypeCheck.js",
  "app/node_modules/better-sqlite3/build/Release/better_sqlite3.node",
  "docs/installer/notes.txt",
];

const EXCLUDED_PATHS = [
  "installer",
  "node_modules/@img",
  "node_modules/sharp",
  "node_modules/typescript",
];

describe("desktop runtime contents", () => {
  it("reports installer artifacts, sharp/libvips and TypeScript only", () => {
    const root = makeRuntime([...INSTALLER_FILES, ...EXCLUDED_TREES, ...KEPT_FILES]);

    expect(findExcludedArtifacts(root)).toEqual(EXCLUDED_PATHS);
  });

  it("reports nothing for a clean runtime", () => {
    const root = makeRuntime(KEPT_FILES);

    expect(findExcludedArtifacts(root)).toEqual([]);
  });

  it("keeps an installer folder that holds no executable", () => {
    const root = makeRuntime(["docs/installer/notes.txt", "installer/README.md"]);

    expect(findExcludedArtifacts(root)).toEqual([]);
  });

  it("removes the excluded trees and leaves the rest intact", () => {
    const root = makeRuntime([...INSTALLER_FILES, ...EXCLUDED_TREES, ...KEPT_FILES]);

    expect(pruneExcludedArtifacts(root)).toEqual(EXCLUDED_PATHS);

    for (const removed of EXCLUDED_PATHS) {
      expect(existsSync(path.join(root, removed))).toBe(false);
    }
    for (const kept of KEPT_FILES) {
      expect(existsSync(path.join(root, kept))).toBe(true);
    }

    expect(findExcludedArtifacts(root)).toEqual([]);
    expect(pruneExcludedArtifacts(root)).toEqual([]);
  });
});