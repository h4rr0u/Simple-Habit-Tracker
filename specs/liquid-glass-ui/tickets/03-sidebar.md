# 03: Glass sidebar

**What to build:** the sidebar rail becomes glass: the brand tile is a strong
glass panel with the app mark, and navigation buttons are full-width 3rem
squares (0.875rem radius, 1.25rem icons) that lift slightly on hover and
settle into a glass-pill active state with a top highlight. Active route
highlighting keeps working exactly as today (`data-active`).

**Blocked by:** 01.

**Status:** done

- [x] Sidebar uses the glass primitives; big square buttons per the numbers
      above; hover lift + glass-pill active state in both themes.
- [x] Active-state routing unchanged (existing `data-[active=true]` seam).
- [x] Collapsed sidebar mode still usable (no clipped icons/labels).
- [ ] Owner-verified manual pass in light + dark.
- [x] All four checks pass.

## Result

The desktop rail is now the glass sidebar the ticket describes. Ticket 01 had
already written the button geometry; this ticket made the rail actually glass
and fixed the states the prototype CSS did not cover:

- The shadcn inner `[data-sidebar="sidebar"]` paints `bg-sidebar` over the
  container, which hid the frosted rail. It is now `transparent` so the
  `.glass-sidebar` surface + `blur(24px) saturate(1.4)` shows through. Nav menu
  items get a 4 px gap.
- Collapsed icon rail fixed against shadcn's `group-data-[collapsible=icon]:p-2!`
  and `size-8!`: the button keeps its 2rem square, drops the 3rem min-height,
  centres the icon, hides the label (tooltip still names it) and keeps the 1rem
  collapsed icon size so the forced 8 px padding does not clip it. The brand
  header centres its tile and hides the wordmark in that mode.
- Reduced motion drops the hover lift and its transition.
- The active pill keeps the existing `data-active` seam: `--glass-surface-nav-active`
  + inset top highlight + nav shadow, unchanged routing (`isProfileNavActive`
  and the `pathname` checks are untouched).

Files touched:

- `src/app/glass.css` (rail transparency, menu gap, collapsed rail, brand
  state, reduced-motion lift)
- `src/components/app-sidebar.tsx` (brand header collapsed classes, wordmark
  truncation)
- `src/app/sidebar-glass-contract.test.ts` (new, 8 contracts)
- ticket markdown

Checks:

- `npx vitest run src/app/sidebar-glass-contract.test.ts` — 8/8 passed, built
  red-first in four slices (rail transparency, collapsed geometry, brand
  header, reduced-motion lift)
- `npm run test` — 40 files, 430 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 18 pre-existing warnings (including the untracked
  ticket-05 prototype trio)
- `npm run build` — succeeded

Manual scenario checked (Edge headless via CDP at 1280×800 against the dev
server, demo data; the in-app browser tab is 566 px so it only renders the
mobile `md:block`-hidden branch):

1. Dark, expanded: rail 256 px, computed `background oklch(0.205 … / 0.45)`,
   inner transparent, `backdrop-filter blur(24px) saturate(1.4)`; five 239×48
   buttons, 14 px radius, 20 px icons, 12 px padding, 4 px gap; active
   "Главная" = `oklch(… / 0.75)` + inset top highlight + nav shadow; brand tile
   is a strong glass panel.
2. Hover "Привычки": real pointer → `transform: translateY(-1px)`, chip
   background `oklch(… / 0.07)`.
3. Click it: route `/habits`, active pill moves to "Привычки".
4. Light, expanded: rail `lab(92.96 … / 0.6)` with white border/edge, active
   pill `lab(100 / 0.75)`; same geometry.
5. Collapse (header trigger) in both themes: rail 48 px; buttons 32×32 with
   8 px padding, 16 px icons centred, labels `display: none`, wordmark hidden,
   brand tile still visible; active pill intact.
6. Expand again: labels and 20 px icons return; console had no errors.

Screenshots (temp, not committed):
`%TEMP%\glass-sidebar\01-dark-expanded.png`, `02-dark-hover.png`,
`03-dark-active.png`, `04-light-expanded.png`, `05-light-collapsed.png`,
`06-dark-collapsed.png`.

Not verified: the Owner's eyeball on both themes (criterion left open), OS
reduced-motion emulation (the CSS rule is contract-tested, not emulated), and
the mobile sheet branch — at <768 px the sidebar is a shadcn Sheet with an
opaque `bg-sidebar` background and glass buttons; that surface is untouched
here and belongs to ticket 06's full-app pass.

Review follow-up: restored the final newline my edit had stripped from
`glass.css`. The other review findings target pre-existing uncommitted work
from ticket 05 (`scripts/build-ico.mjs`, `check-installer-icon.mjs`, icon
binaries, `tauri.conf.json`, `favicon.ico`) and the ticket-06 prototype trio;
none of those files are part of this ticket and they should be committed and
fixed under their own tickets.

