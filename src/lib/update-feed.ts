/**
 * Pure helpers for the Tauri updater feed.
 *
 * `buildLatestJson` produces the `latest.json` that the updater endpoint serves
 * (and that `scripts/build-desktop.mjs` writes next to the installer), and
 * `isNewerVersion` decides whether a feed version is worth offering. No imports:
 * the module has to stay trivially portable.
 */

/** Minimum shape of the per-platform entry in `latest.json`. */
export type LatestJsonPlatform = {
  signature: string;
  url: string;
};

/** Shape of the `latest.json` document understood by `tauri-plugin-updater`. */
export type LatestJson = {
  version: string;
  pub_date: string;
  platforms: Record<string, LatestJsonPlatform>;
};

/** `windows-x86_64` is the only target this project ships. */
export const WINDOWS_PLATFORM = "windows-x86_64";

/** Parses `1.2.3` / `v1.2.3`; returns `null` for anything else. */
export function parseVersion(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Semver-ish comparison on the numeric major.minor.patch triplet, so the feed
 * never offers a downgrade. Unparseable candidates are treated as "not newer".
 */
export function isNewerVersion(current: string, candidate: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(candidate);
  if (!a || !b) return false;
  for (let index = 0; index < 3; index += 1) {
    if (b[index] !== a[index]) return b[index] > a[index];
  }
  return false;
}

/** Builds the `latest.json` document as a pretty-printed JSON string. */
export function buildLatestJson(
  version: string,
  pubDate: string,
  signature: string,
  url: string,
): string {
  const feed: LatestJson = {
    version,
    pub_date: pubDate,
    platforms: { [WINDOWS_PLATFORM]: { signature, url } },
  };
  return `${JSON.stringify(feed, null, 2)}\n`;
}
