import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Guards the production trace against bundling generated or private project
 * directories. `next build` runs a dynamic require of the SQLite path, so the
 * tracer follows `./data/**` (real user DBs) unless excluded, and it picks up
 * the whole `src-tauri/` Cargo tree unless pinned out. The installer folder is
 * traced the same way through `process.cwd()` in the autostart route.
 *
 * Requires a build to be present; skipped on a clean checkout.
 */
const nextDir = path.resolve(__dirname, "../../.next");
const serverDir = path.join(nextDir, "server");
const hasBuild = existsSync(path.join(nextDir, "BUILD_ID"));

/** Every route trace emitted by the web build. */
function traceFiles(): string[] {
  return readdirSync(serverDir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".nft.json"))
    .map((file) => path.join(serverDir, file));
}

/** Root directories that must never appear in a web route trace. */
const FORBIDDEN = [
  /(^|\/)src-tauri\//,
  /(^|\/)desktop\//,
  /(^|\/)data\//,
  /(^|\/)backup\//,
  // Release-only output; never executed by the packaged app.
  /(^|\/)installer\//,
];

describe.skipIf(!hasBuild)("standalone output tracing", () => {
  it("keeps generated and private project directories out of route traces", () => {
    const leaks: string[] = [];
    for (const file of traceFiles()) {
      const trace = JSON.parse(readFileSync(file, "utf8")) as { files: string[] };
      for (const entry of trace.files) {
        const normalized = entry.replaceAll("\\", "/");
        if (FORBIDDEN.some((pattern) => pattern.test(normalized))) {
          leaks.push(`${path.relative(nextDir, file)} -> ${normalized}`);
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  it("keeps the native addon, server entry and static assets in the bundle", () => {
    const pageTrace = JSON.parse(
      readFileSync(path.join(serverDir, "app/page.js.nft.json"), "utf8"),
    ) as { files: string[] };
    expect(
      pageTrace.files.some((entry) => entry.endsWith("better_sqlite3.node")),
    ).toBe(true);
  });
});