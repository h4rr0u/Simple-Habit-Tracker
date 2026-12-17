# 01: Production glass layer (tokens + global skin)

**What to build:** the Owner opens any page in either theme and every shadcn
surface — cards, buttons, dialogs, select triggers/menus, the sidebar —
renders in the liquid-glass style. The styling lives in one production CSS
layer (promoted from the prototype's `src/components/prototype/glass.css`,
renamed and retokenized per `docs/theming.md`): glass primitives
(panel/strong/done/chip) plus the `data-slot` skin. Light theme gets the
toned canvas (`body` background `oklch(0.895 0.012 255)`) and lighter-than-
canvas smoked glass with white edge highlights; dark theme keeps its
foreground-mixed shadows. No page-specific glass code.

**Blocked by:** None (can start immediately).

**Status:** done

- [x] `glass.css` prototype file replaced by a production layer (no `pg-`
      prototype naming for the global skin; primitives keep clear names), 
      imported globally from `src/app/layout.tsx`.
- [x] Light + dark: dashboard, habits, analytics, profile, settings all show
      glass cards/buttons; a dialog and a select opened from settings render
      frosted (manual check, both themes).
- [x] Light theme: tiles visibly separate from the canvas (Owner-verified).
- [x] `prefers-reduced-motion` degrades blur-heavy panels (existing block
      preserved through the rename).
- [x] Prototype switcher and `?variant=` dispatch removed from `src/app/page.tsx`;
      default dashboard render unchanged data-wise.
- [x] All four checks pass: `npm run test`, `npx tsc --noEmit`,
      `npm run lint`, `npm run build`.

## Result

Production glass layer promoted to `src/app/glass.css`, loaded from
`src/app/layout.tsx` after `globals.css` (tokens first, then the layer).
Prototype `src/components/prototype/glass.css` deleted; `pg-` names renamed in
`app-sidebar.tsx` (`glass-sidebar`, `glass-nav-active`) and `splash-screen.tsx`
(`glass-splash-*`). `page.tsx` no longer reads `searchParams` or renders the
prototype switcher/variants; it imports `DashboardClient` directly.

Two browser-only bugs in the prototype CSS were found while verifying and
fixed:

- `-webkit-backdrop-filter` after the standard property made Lightning
  CSS/Turbopack emit only the prefixed one; Chromium reports that prefix as
  unsupported, so every blur computed to `none`. The layer now declares the
  standard `backdrop-filter` only and lets the build add prefixes.
- The light-theme `color-mix(... 65%, white 35%, transparent)` values are
  invalid in Chromium (a colour gets 0% weight), so surfaces computed
  transparent and fell back to opaque `bg-card`. Light tokens now use
  two-colour mixes with explicit alpha (e.g.
  `color-mix(in oklch, oklch(0.95 0.012 255 / 55%) 65%, oklch(1 0 0 / 55%) 35%)`),
  giving genuinely translucent, lighter-than-canvas glass.

Files touched:

- `src/app/glass.css` (new production layer: tokens, panel/strong/done/chip,
  sidebar, splash, `data-slot` skin for card/button/dialog/select, reduced
  motion)
- `src/app/glass-ui-contract.test.ts` (new)
- `src/app/layout.tsx`, `src/app/page.tsx`
- `src/components/app-sidebar.tsx`, `src/components/splash-screen.tsx`
- `src/components/prototype/glass.css` (deleted)
- `eslint.config.mjs` (`dist/**` ignored; desktop build output otherwise failed
  lint with 262 errors from generated files)
- ticket/spec markdown

Checks:

- `npx vitest run src/app/glass-ui-contract.test.ts` — 4/4 passed
- `npm run test` — 36 files, 407 tests passed
- `npx tsc --noEmit` — exit 0
- `npm run lint` — 0 errors, 19 pre-existing warnings (prototype leftovers,
  `CONTENT_EXIT_AT`, demo data)
- `npm run build` — succeeded

Review follow-up: the active nav item is styled only by
`.glass-sidebar [data-sidebar="menu-button"][data-active="true"]`; the no-op
`data-[active=true]:glass-nav-active` utility (Tailwind cannot apply a variant
to a plain class) and its dead selector were removed.

Manual browser checks (dev server, both themes): dashboard, habits, analytics,
profile and settings render glass cards with capsule buttons; the language
select renders frosted in both themes; the "Новая привычка" dialog renders
frosted over a blurred overlay in both themes. Computed styles confirmed
translucency and `blur(24–28px) saturate(1.4)` in both themes.

Not verified directly: the desktop sidebar could not be rendered (browser tab
is 566 px wide, so the mobile sheet branch is used); its styling is the same
`data-slot`/`glass-sidebar` skin and will be rebuilt visually in ticket 03.
Reduced motion was confirmed by the emitted `@media (prefers-reduced-motion:
reduce)` rule (`backdrop-filter: none`, opaque `var(--card)` backgrounds) but
not by emulating the media feature. Owner may want a final eyeball on the
light-theme tiles.

