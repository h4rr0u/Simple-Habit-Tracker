#!/usr/bin/env node
/**
 * Helpers for the published updater feed.
 *
 * Kept in plain ESM (no third-party dependencies) so `build-desktop.mjs` can
 * import them under Node 22 without a TypeScript loader. The feed shape itself
 * is mirrored by `src/lib/update-feed.ts`.
 */

/**
 * GitHub replaces invalid characters in release asset names with a period, so
 * a local `Habit Tracker_1.7.0_x64-setup.exe` is stored as
 * `Habit.Tracker_1.7.0_x64-setup.exe`.
 */
export function githubAssetName(fileName) {
  return fileName.replace(/[^A-Za-z0-9._-]/g, ".");
}

/**
 * Public download URL of a release asset.
 *
 * Releases in this repo are tagged with the bare version (`1.7.0`), not
 * `v1.7.0`, and the asset name must match GitHub's normalized form; either
 * mismatch makes the updater fetch a 404 after the feed advertises a version.
 */
export function releaseAssetUrl(releasesUrl, version, fileName) {
  return `${releasesUrl}/download/${version}/${encodeURIComponent(githubAssetName(fileName))}`;
}
