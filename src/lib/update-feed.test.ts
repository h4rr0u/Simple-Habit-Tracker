import { describe, expect, it } from "vitest";

import { buildLatestJson, isNewerVersion, parseVersion, WINDOWS_PLATFORM } from "./update-feed";

/**
 * Updater feed contract: the published `latest.json` must carry one Windows
 * entry with the signature and asset URL, and a version must only be offered
 * when it is strictly higher than the running one.
 */

describe("parseVersion", () => {
  it("parses plain and v-prefixed triplets", () => {
    expect(parseVersion("1.4.0")).toEqual([1, 4, 0]);
    expect(parseVersion("v1.4.10")).toEqual([1, 4, 10]);
  });

  it("rejects everything else", () => {
    expect(parseVersion("1.4")).toBeNull();
    expect(parseVersion("1.4.0-beta.1")).toBeNull();
    expect(parseVersion("")).toBeNull();
  });
});

describe("isNewerVersion", () => {
  it("detects higher patch, minor and major", () => {
    expect(isNewerVersion("1.4.0", "1.4.1")).toBe(true);
    expect(isNewerVersion("1.4.0", "1.5.0")).toBe(true);
    expect(isNewerVersion("1.4.0", "2.0.0")).toBe(true);
  });

  it("does not offer the same or an older version", () => {
    expect(isNewerVersion("1.4.0", "1.4.0")).toBe(false);
    expect(isNewerVersion("1.4.0", "1.3.9")).toBe(false);
    expect(isNewerVersion("1.10.0", "1.9.9")).toBe(false);
  });

  it("compares numerically, not lexically", () => {
    expect(isNewerVersion("1.4.9", "1.4.10")).toBe(true);
  });

  it("treats unparseable versions as not newer", () => {
    expect(isNewerVersion("1.4.0", "nightly")).toBe(false);
    expect(isNewerVersion("nightly", "1.5.0")).toBe(false);
  });
});

describe("buildLatestJson", () => {
  const url = "https://example.test/Habit%20Tracker_1.4.0_x64-setup.nsis.zip";

  it("emits the updater document with one Windows platform entry", () => {
    const feed = JSON.parse(buildLatestJson("1.4.0", "2026-12-08T10:00:00.000Z", "sig==", url)) as {
      version: string;
      pub_date: string;
      platforms: Record<string, { signature: string; url: string }>;
    };

    expect(feed.version).toBe("1.4.0");
    expect(feed.pub_date).toBe("2026-12-08T10:00:00.000Z");
    expect(Object.keys(feed.platforms)).toEqual([WINDOWS_PLATFORM]);
    expect(feed.platforms[WINDOWS_PLATFORM]).toEqual({ signature: "sig==", url });
  });

  it("keeps the signature exactly as read from the .sig file", () => {
    const signature = "abc\n";
    const feed = JSON.parse(buildLatestJson("1.4.0", "2026-12-08T10:00:00.000Z", signature, url)) as {
      platforms: Record<string, { signature: string }>;
    };
    expect(feed.platforms[WINDOWS_PLATFORM].signature).toBe(signature);
  });

  it("ends with a newline so the file is diff-friendly", () => {
    expect(buildLatestJson("1.4.0", "2026-12-08T10:00:00.000Z", "sig==", url).endsWith("\n")).toBe(
      true,
    );
  });
});
