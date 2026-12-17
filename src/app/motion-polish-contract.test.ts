import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Motion-polish contracts for the liquid-glass cleanup ticket.
 *
 * The project runs Vitest in a node environment, so these guard the structural
 * seams instead of pixels: the throwaway prototype is gone, every spring lives
 * in one module, and each animated surface keeps a reduced-motion branch.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const animatedSurfaces = [
  "src/components/dashboard-client.tsx",
  "src/components/splash-screen.tsx",
  "src/components/ui/dialog.tsx",
  "src/components/ui/select.tsx",
  "src/components/habit-checkin-control.tsx",
  "src/components/ui/checkbox.tsx",
  "src/components/completion-glow.tsx",
] as const;

function productionSourceFiles(directory: string): string[] {
  const absolute = path.join(root, directory);
  return readdirSync(absolute, { recursive: true })
    .map((entry) => String(entry).replace(/\\/g, "/"))
    .filter((entry) => /\.(ts|tsx|css)$/.test(entry) && !entry.endsWith(".test.ts"))
    .map((entry) => `${directory}/${entry}`);
}

describe("liquid-glass motion polish contracts", () => {
  it("removes the throwaway prototype and every reference to it", () => {
    expect(existsSync(path.join(root, "src/components/prototype"))).toBe(false);

    for (const file of productionSourceFiles("src")) {
      const source = read(file);

      expect(source, `${file} imports the prototype`).not.toMatch(/components\/prototype/);
      expect(source, `${file} still mentions the throwaway prototype`).not.toMatch(
        /prototype/i
      );
      expect(source, `${file} still mentions the prototype variants`).not.toMatch(
        /GlassVariants|PrototypeSwitcher/
      );
    }
  });

  it("keeps every spring preset in the shared motion module", () => {
    const motion = read("src/lib/motion.ts");

    for (const preset of [
      "CARD_SPRING",
      "DIALOG_SPRING",
      "PAGE_TRANSITION",
      "RING_SPRING",
      "POP_SPRING",
      "SPLASH_RISE_SPRING",
      "SPLASH_LETTER_SPRING",
      "SPLASH_REVEAL_TRANSITION",
      "GLOW_TRANSITION",
    ]) {
      expect(motion, `src/lib/motion.ts must export ${preset}`).toMatch(
        new RegExp(`export const ${preset}\\b`)
      );
    }

    for (const file of animatedSurfaces) {
      const source = read(file);

      expect(source, `${file} hardcodes a spring stiffness`).not.toMatch(/\bstiffness\s*:/);
      expect(source, `${file} hardcodes spring damping`).not.toMatch(/\bdamping\s*:/);
      expect(source, `${file} builds an inline spring`).not.toMatch(
        /type:\s*["']spring["']/
      );
    }
  });

  it("promotes the prototype entrance into one glass-motion hook", () => {
    const hook = read("src/lib/glass-motion.ts");
    const dashboard = read("src/components/dashboard-client.tsx");

    expect(hook).toMatch(/export function useGlassMotion/);
    expect(hook).toContain("useHydrationSafeReducedMotion");
    expect(dashboard).toContain("useGlassMotion");
  });

  it("drives the dashboard, splash, dialogs and select from shared presets", () => {
    const dashboard = read("src/components/dashboard-client.tsx");
    const splash = read("src/components/splash-screen.tsx");
    const dialog = read("src/components/ui/dialog.tsx");
    const select = read("src/components/ui/select.tsx");
    const glow = read("src/components/completion-glow.tsx");

    expect(dashboard).toContain("RING_SPRING");
    expect(splash).toContain("SPLASH_RISE_SPRING");
    expect(splash).toContain("SPLASH_LETTER_SPRING");
    expect(splash).toContain("SPLASH_REVEAL_TRANSITION");
    expect(dialog).toContain("DIALOG_SPRING");
    expect(select).toContain("DIALOG_SPRING");
    expect(glow).toContain("GLOW_TRANSITION");
  });

  it("degrades every animated surface under reduced motion", () => {
    for (const file of animatedSurfaces) {
      expect(read(file), `${file} ignores reduced motion`).toMatch(
        /useReducedMotion|useHydrationSafeReducedMotion|reducedMotion|prefers-reduced-motion/
      );
    }

    const css = read("src/app/glass.css");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\[data-slot="select-content"\][\s\S]*(animation:\s*none|backdrop-filter:\s*none)/
    );
  });
});