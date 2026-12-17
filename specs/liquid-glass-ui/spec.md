# Liquid Glass UI — Spec

Status: draft
Created: 2026-12-17

## Problem Statement

The app's visual language is a mix of solid shadcn surfaces (flat cards, square
buttons, plain dialogs) with no unifying identity. The user wants the whole
interface to look like Apple's "liquid glass": frosted translucent panels,
capsule controls, soft depth, and fluid motion — in a minimalist layout, in
both the dark and the light theme, on web and in the Windows desktop build.

## Solution

Adopt the validated prototype design ("Bento Glass", variant A) as the
production style: a global glass skin restyles every shadcn surface (cards,
buttons, dialogs, selects, sidebar) through one CSS layer, the dashboard
becomes a bento of glass tiles with a progress-ring hero, the sidebar gets big
glass nav buttons, and the app boots through an animated glass splash screen.
The light theme is rebalanced (toned canvas, smoked glass) so glass reads as
glass; the app and installer icon is redrawn in the same language.

## User Stories

1. As an Owner, I want every card, dialog, select and button to share one
   frosted-glass look, so the app feels like a single designed object.
2. As an Owner on the dashboard, I want a hero tile with my daily progress
   ring and two glass stat circles (freezes, best streak), so I grasp my day
   in one glance.
3. As an Owner, I want habit rows as glass capsules in a 2-column grid with a
   satisfying check-in motion, so marking a habit feels rewarding.
4. As an Owner, I want big square glass buttons filling the sidebar rail, so
   navigation is obvious and clickable without precision.
5. As an Owner, I want a short animated splash (glass tile rises, wobbles,
   check drops, wordmark fades in, pane un-blurs into the app), so the app
   feels premium at every launch.
6. As an Owner using the light theme, I want panels clearly separated from the
   background (toned cool-grey canvas ~oklch(0.895 0.012 255), glass lighter
   than the canvas, white edge highlight, cool ambient shadows), so nothing
   washes out.
7. As an Owner using the dark theme, I want the same glass language on the
   deep indigo canvas, so both themes feel like the same app.
8. As an Owner who prefers reduced motion, I want the splash to resolve
   quickly and without wobble/particles, and blur-heavy effects to degrade to
   opaque surfaces, so the app stays comfortable and fast.
9. As an Owner installing the desktop build, I want the app icon and the
   installer icon to be the new glass mark, so the product looks finished in
   Explorer and the Start menu.
10. As an Owner on a slow machine, I want the glass layer to not visibly slow
    scrolling or check-ins (backdrop-filter only where it earns its cost), so
    beauty does not cost responsiveness.

Concrete numbers settled by the prototype: splash phases — tile rise ~58vh
spring, wobble at ~0.7 s, check drop at ~1.0 s, wordmark from ~1.35 s
(stagger 0.05), reveal at ~2.35 s, gone at ~3.05 s; content exits (blur 10 px,
scale 0.94) at ~2.15 s. Variant A stat circles: size-16 (Snowflake + total
freezes, Trophy + best streak).

## Implementation Decisions

- One glass layer, not per-page styles: a single `glass.css` loaded globally
  defines the glass primitives (`pg-panel`, `pg-panel--strong`, `pg-panel--done`,
  `pg-chip`) and the global skin that restyles shadcn surfaces by data-slot
  (`card`, `button`, `dialog-content`, `dialog-overlay`, `select-content`,
  `select-trigger`). Pages inherit the look without page-level edits.
- The skin is prototype-validated CSS promoted to production: rename the
  `pg-` prototype layer into the project's styling conventions (tokens over
  hex, per `docs/theming.md`), drop everything only the prototype needed.
- Light/dark split lives inside the layer: dark theme = foreground-mixed
  shadows on deep canvas; light theme = `:root:not(.dark)` overrides — toned
  canvas on `body`, glass lighter than canvas, white edge highlights, cool
  blue-grey ambient shadows. Canvas values: light `oklch(0.895 0.012 255)`,
  glass tiles ~0.95 L.
- Variant A is the dashboard design: hero tile with progress ring, two size-16
  glass stat circles, capsule habit rows in a 2-column grid. Variants B and C
  are discarded.
- Sidebar: brand tile is a strong glass panel; nav buttons are full-width
  squares (3rem height, 0.875rem radius) with hover lift and a glass-pill
  active state.
- Splash screen: opaque themed pane hides the app (`visibility:hidden` on all
  body children except the splash root), phased animation as above, initial
  phase always `"intro"` on server and client (reduced-motion handled in
  effects only — never in initial state) to keep hydration stable.
- Reduced motion: skip wobble/particles, shorten the splash, disable
  backdrop-filter on heavy panels (existing `prefers-reduced-motion` block
  stays the seam).
- Icons: `src-tauri/icons/icon.svg` is the single source of truth; PNG set and
  multi-size `icon.ico` are generated from it (`scripts/build-ico.mjs`);
  favicon is the same ico; NSIS `installerIcon` points at `icons/icon.ico`
  (tauri.conf.json + build-desktop config generator).
- Mutations, i18n and routing are untouched: this is a presentation-layer
  spec. All user-facing text keeps living in `src/locales/{ru,en.json}`.
- The prototype switcher (`?variant=A|B|C`, keyboard arrows, floating pill)
  is dev-only scaffolding and is removed in production.

## Testing Decisions

- Behaviour over pixels: unit-test the pieces with logic — splash phase
  machine (intro → reveal → gone, reduced-motion short-circuit) and any
  extracted helpers, colocated `*.test.ts` like `src/components/splash-screen.test.tsx`'s
  logic seams.
- The glass look itself is verified by the user against a concrete manual
  scenario per theme (dashboard, habits, analytics, profile, settings,
  one dialog open, one select open, splash boot) — not by snapshot tests.
- Existing checks stay the gate: `npm run test`, `npx tsc --noEmit`,
  `npm run lint`, `npm run build` before finishing each ticket.
- Desktop icon verification is manual: build once (`npm run desktop:build:fast`)
  and confirm Explorer shows the new mark for exe and installer.

## Out of Scope

- Variants B ("Focus Stack") and C ("Glass Deck") — discarded by the design
  session.
- Any data-model, habit logic, reminder or bot changes.
- New themes beyond the existing dark/light + accent system.
- Backdrop-filter fallbacks for browsers without support beyond the existing
  `supports-` guard patterns (desktop webview supports it).
- The prototype switcher UI in production builds.

## Open Questions

- [x] Should the splash also gate first paint on web (cold load) or only the
      desktop shell, where it exists today? — Resolved in ticket 04: the web
      cold load and the desktop shell both boot through the splash. It is
      mounted in the root layout (as since v1.4.0), so there is one launch
      experience, no desktop-only gate.
- [x] Performance budget acceptance: the decision is to keep the
      `blur(24px)` glass panels and add no precomposed opaque hero fallbacks.
      Blur is limited to the glass primitives, sidebar, floating dialog/select
      surfaces and splash tile; `prefers-reduced-motion` already degrades every
      one of them to an opaque surface. The Owner confirms scroll/check-in
      smoothness on their machine in the ticket-06 manual pass.
