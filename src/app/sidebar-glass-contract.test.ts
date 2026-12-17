import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Glass sidebar contracts that are verifiable without a DOM (the project runs
 * Vitest in a node environment). The look itself is Owner-verified in the
 * browser; these guard the structural seams: a translucent rail instead of the
 * opaque shadcn fill, the 3rem glass nav squares, the collapsed icon rail, and
 * the unchanged active-route wiring.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

const css = read("src/app/glass.css");
const sidebar = read("src/components/app-sidebar.tsx");

describe("glass sidebar contracts", () => {
  it("shows the glass surface instead of the opaque shadcn sidebar fill", () => {
    expect(css).toMatch(
      /\.glass-sidebar \[data-sidebar="sidebar"\] \{[^}]*background:\s*transparent/,
    );
  });

  it("keeps the collapsed rail usable: centred icon, no 3rem min-height, labels hidden", () => {
    const collapsedButton = css.match(
      /\[data-collapsible="icon"\] \.glass-sidebar \[data-sidebar="menu-button"\] \{[^}]*\}/,
    )?.[0];

    expect(collapsedButton, "collapsed rail needs an icon-only menu-button rule").toBeTruthy();
    expect(collapsedButton).toMatch(/min-height:\s*2rem/);
    expect(collapsedButton).toMatch(/justify-content:\s*center/);

    // shadcn's collapsed button is a 2rem square with `p-2!`; its 1rem icon
    // (`[&_svg]:size-4`) fits the 1rem content box. Keep that size so the icon
    // is not clipped by the forced padding.
    const collapsedIcon = css.match(
      /\[data-collapsible="icon"\] \.glass-sidebar \[data-sidebar="menu-button"\] svg \{[^}]*\}/,
    )?.[0];
    expect(collapsedIcon, "collapsed rail must size its icon for the small square").toBeTruthy();
    expect(collapsedIcon).toMatch(/width:\s*1rem/);
    expect(collapsedIcon).toMatch(/height:\s*1rem/);

    expect(css).toMatch(
      /\[data-collapsible="icon"\] \.glass-sidebar \[data-sidebar="menu-button"\] > span \{[^}]*display:\s*none/,
    );
  });

  it("centres the brand tile and hides the wordmark when the rail is collapsed", () => {
    expect(sidebar).toMatch(/group-data-\[collapsible=icon\]:justify-center/);
    expect(sidebar).toMatch(/group-data-\[collapsible=icon\]:px-0/);
    expect(sidebar).toMatch(
      /text-sm font-semibold group-data-\[collapsible=icon\]:hidden|group-data-\[collapsible=icon\]:hidden[^"]*text-sm font-semibold/,
    );
  });

  it("drops the sidebar hover lift under reduced motion", () => {
    const reducedMotion = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));

    expect(reducedMotion).toMatch(
      /\[data-sidebar="menu-button"\][\s\S]*?(transition:\s*none|transform:\s*none)/,
    );
  });

  it("renders nav items as 3rem squares with a 0.875rem radius and 1.25rem icons", () => {
    const baseRule = css.match(
      /\n\.glass-sidebar \[data-sidebar="menu-button"\] \{[^}]*\}/,
    )?.[0];

    expect(baseRule, "missing the base menu-button rule").toBeTruthy();
    expect(baseRule).toMatch(/height:\s*3rem/);
    expect(baseRule).toMatch(/min-height:\s*3rem/);
    expect(baseRule).toMatch(/border-radius:\s*0\.875rem/);

    const iconRule = css.match(/\.glass-sidebar \[data-sidebar="menu-button"\] svg \{[^}]*\}/)?.[0];
    expect(iconRule).toMatch(/width:\s*1\.25rem/);
    expect(iconRule).toMatch(/height:\s*1\.25rem/);
  });

  it("lifts on hover and settles into a glass pill when active", () => {
    expect(css).toMatch(
      /\.glass-sidebar \[data-sidebar="menu-button"\]:hover \{[^}]*translateY\(-1px\)/,
    );
    expect(css).toMatch(
      /\.glass-sidebar \[data-sidebar="menu-button"\]\[data-active="true"\] \{[^}]*var\(--glass-surface-nav-active\)/,
    );
    expect(css).toContain("inset 0 1px 0 0 var(--glass-edge-nav-active)");
  });

  it("keeps active-route highlighting on the existing data-active seam", () => {
    expect(sidebar).toContain("isProfileNavActive");
    expect(sidebar).toMatch(/isActive=\{/);

    const primitive = read("src/components/ui/sidebar.tsx");
    expect(primitive).toContain("data-active={isActive}");
  });

  it("builds the brand tile from glass primitives and labels nav through dictionaries", () => {
    expect(sidebar).toContain("glass-panel-strong");
    expect(sidebar).toContain("t(item.titleKey)");
    expect(sidebar).toContain('t("app.name")');
  });
});