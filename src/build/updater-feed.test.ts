import { describe, expect, it } from "vitest";

// The updater feed is written by a plain Node script, so the URL contract lives
// in `scripts/updater-feed.mjs`; this test pins it without a desktop build.
import { githubAssetName, releaseAssetUrl } from "../../scripts/updater-feed.mjs";

const RELEASES_URL = "https://github.com/h4rr0u/Simple-Habit-Tracker/releases";

describe("githubAssetName", () => {
  it("replaces the spaces GitHub rejects in release asset names", () => {
    expect(githubAssetName("Habit Tracker_1.7.0_x64-setup.exe")).toBe(
      "Habit.Tracker_1.7.0_x64-setup.exe",
    );
  });

  it("leaves an already valid asset name untouched", () => {
    expect(githubAssetName("Habit.Tracker_1.7.0_x64-setup.exe")).toBe(
      "Habit.Tracker_1.7.0_x64-setup.exe",
    );
  });
});

describe("releaseAssetUrl", () => {
  it("uses the bare release tag and the GitHub-normalized asset name", () => {
    expect(releaseAssetUrl(RELEASES_URL, "1.7.0", "Habit Tracker_1.7.0_x64-setup.exe")).toBe(
      "https://github.com/h4rr0u/Simple-Habit-Tracker/releases/download/1.7.0/Habit.Tracker_1.7.0_x64-setup.exe",
    );
  });
});