import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Dashboard presentation contracts that are verifiable without a DOM (the
 * project runs Vitest in a node environment). The glass look itself is
 * Owner-verified in the browser; these guard the structural seams: variant A
 * layout, shared glass primitives, the existing check-in path, reduced motion
 * and i18n.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const dashboard = read("src/components/dashboard-client.tsx");
const loading = read("src/app/loading.tsx");
const en = JSON.parse(read("src/locales/en.json")) as Record<string, string>;
const ru = JSON.parse(read("src/locales/ru.json")) as Record<string, string>;

describe("Bento Glass dashboard contracts", () => {
  it("builds on the shared glass primitives instead of solid shadcn cards", () => {
    expect(dashboard).not.toContain('@/components/ui/card"');
    expect(dashboard).toContain("glass-panel");
    expect(dashboard).toContain("glass-chip");
  });

  it("renders the variant A layout: progress ring, two stat circles, 2-column capsules", () => {
    expect(dashboard).toMatch(/strokeDasharray/);
    expect(dashboard.match(/size-16/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(dashboard).toContain("Snowflake");
    expect(dashboard).toContain("Trophy");
    expect(dashboard).toMatch(/sm:grid-cols-2/);
    expect(dashboard).toMatch(/rounded-full/);
    expect(dashboard).toContain("summarizeDashboard");
  });

  it("keeps check-ins on the existing Server Action control with the optimistic mirror", () => {
    expect(dashboard).toContain("HabitCheckinControl");
    expect(dashboard).toContain("applyResult");
    expect(dashboard).toContain("isHabitDayComplete");
    expect(dashboard).toContain("onChanged");
  });

  it("collapses motion for reduced-motion users", () => {
    expect(dashboard).toMatch(/useGlassMotion|useHydrationSafeReducedMotion/);
    expect(dashboard).toMatch(/duration:\s*0/);
  });

  it("labels the stat circles through the bilingual dictionaries", () => {
    for (const key of [
      "dashboard.bestStreak",
      "dashboard.streak",
      "dashboard.freezes",
      "dashboard.progress",
    ]) {
      expect(en[key], `English dictionary missing ${key}`).toBeTruthy();
      expect(ru[key], `Russian dictionary missing ${key}`).toBeTruthy();
    }
    expect(dashboard).toContain('t("dashboard.bestStreak")');
  });

  it("restyles the loading state as the same glass bento", () => {
    expect(loading).toContain("glass-panel");
    expect(loading).toMatch(/sm:grid-cols-2/);
    expect(loading).toMatch(/rounded-full/);
  });
});
