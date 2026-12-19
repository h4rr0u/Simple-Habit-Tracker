import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Lazy habit form contract.
 *
 * The form dialog carries react-hook-form and Zod, which must not sit in the
 * `/habits` initial bundle. Both entry points therefore render a wrapper that
 * imports the dialog through `next/dynamic`, and the dynamic module is only
 * mounted after the dialog has been opened once. The actual chunk split is
 * verified against the production build; this contract keeps the eager import
 * and the mount gate from creeping back in.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const consumers = [
  "src/components/habits-page-client.tsx",
  "src/components/habit-detail-actions.tsx",
];

describe("habit form lazy-loading contract", () => {
  it.each(consumers)("keeps the form dialog out of the eager graph in %s", (file) => {
    const source = read(file);

    expect(source).not.toMatch(
      /import\s*\{[^}]*HabitFormDialog[^}]*\}\s*from\s*["']@\/components\/habit-form-dialog["']/
    );
    expect(source).toContain("@/components/lazy-habit-form-dialog");
  });

  it("splits the dialog chunk through next/dynamic", () => {
    const wrapper = read("src/components/lazy-habit-form-dialog.tsx");

    expect(wrapper).toContain('from "next/dynamic"');
    expect(wrapper).toMatch(
      /dynamic\(\s*\(\)\s*=>\s*import\(\s*["']@\/components\/habit-form-dialog["']\s*\)/
    );
  });

  it("does not mount the dialog bundle before the dialog is opened", () => {
    const wrapper = read("src/components/lazy-habit-form-dialog.tsx");

    expect(wrapper).toMatch(/if\s*\(!hasOpened\)\s*return\s*null/);
    expect(wrapper).toMatch(/if\s*\(open\)\s*setHasOpened\(true\)/);
  });
});