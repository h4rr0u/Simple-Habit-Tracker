import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const productionFiles = [
  "src/app/glass.css",
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "src/components/app-sidebar.tsx",
  "src/components/splash-screen.tsx",
] as const;

describe("production glass layer contracts that are verifiable without a DOM", () => {
  it("defines the glass primitives and the shadcn data-slot skin", () => {
    const css = read("src/app/glass.css");

    for (const selector of [
      ".glass-panel",
      ".glass-panel-strong",
      ".glass-panel-done",
      ".glass-chip",
      '[data-slot="card"]',
      '[data-slot="button"]',
      '[data-slot="dialog-content"]',
      '[data-slot="dialog-overlay"]',
      '[data-slot="select-content"]',
      '[data-slot="select-trigger"]',
    ]) {
      expect(css, `glass.css must style ${selector}`).toContain(selector);
    }
  });

  it("drops the prototype pg- naming and keeps the reduced-motion blur fallback", () => {
    for (const file of productionFiles) {
      expect(read(file), `${file} still references prototype pg- classes`).not.toMatch(/\bpg-/);
    }

    const css = read("src/app/glass.css");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*backdrop-filter:\s*none/);
  });

  it("loads the layer globally, after globals.css", () => {
    const layout = read("src/app/layout.tsx");
    const glassImport = layout.indexOf('import "./glass.css"');
    const globalsImport = layout.indexOf('import "./globals.css"');

    expect(glassImport, "layout must import the glass layer").toBeGreaterThan(-1);
    expect(globalsImport, "layout must import globals.css").toBeGreaterThan(-1);
    expect(glassImport, "glass layer must load after globals.css").toBeGreaterThan(globalsImport);
  });

  it("removes the prototype variant dispatch from the dashboard route", () => {
    const page = read("src/app/page.tsx");

    expect(page).not.toMatch(/PrototypeSwitcher|GlassVariantsHost|GlassVariants|variant/);
    expect(page, "dashboard must still render the real client").toContain("DashboardClient");
  });
});