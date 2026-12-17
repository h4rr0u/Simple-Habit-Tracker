import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Hydration contract for reduced motion.
 *
 * The server cannot know `prefers-reduced-motion`, so any `initial` motion
 * prop that branches on `useReducedMotion()` renders different inline styles
 * on the server and on the client. React refuses to patch those attributes and
 * logs a hydration error. Reduced motion may only shorten the transition
 * (`duration: 0`), never change the initial state.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const serverRenderedMotion = [
  "src/components/dashboard-client.tsx",
  "src/components/habit-checkin-control.tsx",
];

describe("reduced-motion hydration contract", () => {
  it.each(serverRenderedMotion)("keeps initial motion state SSR-stable in %s", (file) => {
    const source = read(file);

    // An `initial` prop (single or multi-line) that mentions reduced motion.
    expect(source).not.toMatch(/initial=\{(?:[^}]|\{[^}]*\})*[Rr]educe[Mm]otion/);
    // The same branch hidden in a local object used as `initial={...}`.
    expect(source).not.toMatch(/(?:const|let)\s+hidden\s*=\s*reduceMotion/);
  });

  it.each(serverRenderedMotion)("defers the preference until after hydration in %s", (file) => {
    const source = read(file);

    expect(source).toMatch(/useHydrationSafeReducedMotion|useGlassMotion/);
    expect(source).not.toContain("useReducedMotion(");
  });
});
