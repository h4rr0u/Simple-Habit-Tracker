import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { isProfileNavActive } from "@/lib/profile-route";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");
const en = JSON.parse(read("src/locales/en.json")) as Record<string, string>;
const ru = JSON.parse(read("src/locales/ru.json")) as Record<string, string>;

const profileKeys = [
  "profile.title",
  "profile.level",
  "profile.xp",
  "profile.progress",
  "profile.completed",
  "profile.currentStreak",
  "profile.longestStreak",
  "profile.empty",
] as const;

describe("profile UI contracts that are verifiable without a DOM", () => {
  it("provides matching English and Russian navigation and profile labels", () => {
    for (const key of ["nav.profile", ...profileKeys]) {
      expect(en, `English dictionary missing ${key}`).toHaveProperty(key);
      expect(ru, `Russian dictionary missing ${key}`).toHaveProperty(key);
      expect(en[key], `English translation for ${key} must not be empty`).toBeTruthy();
      expect(ru[key], `Russian translation for ${key} must not be empty`).toBeTruthy();
    }
  });

  it("provides a profile route", () => {
    expect(() => read("src/app/profile/page.tsx")).not.toThrow();
  });

  it("registers the profile link in the sidebar with translated navigation key", () => {
    const sidebar = read("src/components/app-sidebar.tsx");
    expect(sidebar).toMatch(/titleKey:\s*["']nav\.profile["'][^\n]*href:\s*["']\/profile["']/);
  });

  it("marks the profile route and descendants active, without matching similarly prefixed routes", () => {
    expect(isProfileNavActive("/profile", "/profile")).toBe(true);
    expect(isProfileNavActive("/profile/child", "/profile")).toBe(true);
    expect(isProfileNavActive("/profileanything", "/profile")).toBe(false);
  });
});
