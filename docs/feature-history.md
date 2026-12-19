# Feature history

> Moved from `AGENTS.md`. Original heading: `## Feature history`.
> Per-feature implementation notes and rationale, newest work at the bottom.

- **Report Export** — Added a CSV report route
  (`src/app/api/reports/csv/route.ts`) and a print-friendly report page
  (`src/app/analytics/print/page.tsx`). The CSV is generated in
  `src/lib/report.ts` with a UTF-8 BOM and RFC 4180 quoting; the Russian file
  uses `;` plus Excel's `sep=;` directive (RU Excel expects the semicolon list
  separator) while English stays plain comma-separated. PDF export uses the
  browser's native `window.print()` dialog instead of a server-side PDF
  renderer. Report data is loaded read-only from SQLite in
  `src/lib/report-data.ts` (streaks and completion rates come from the existing
  `src/lib/streaks.ts` / `src/lib/analytics.ts` engines), and the `/analytics`
  page exposes period selection plus CSV/PDF buttons through
  `src/components/analytics/export-report-card.tsx`. Print layout rules live in
  the `@media print` block of `src/app/globals.css`.

- **Correlation Analysis** — Added a 90-day habit-pair analysis to
  `/analytics`. The pure engine in `src/lib/correlations.ts` compares
  `P(B|A)` with `P(B|~A)` for every habit pair, reports associations whose
  delta exceeds 15%, and returns the top three positive and negative results.
  The analytics Server Component reuses the check-ins already loaded for the
  charts (no extra queries) and passes the result to
  `src/components/analytics/correlations-block.tsx`, which renders translated
  trend rows or an insufficient-data empty state. Binary habits count when a
  check-in exists, quantitative/timed habits need `value > 0`, and negative
  habits are inverted (a check-in is a slip). Unit tests live in
  `src/lib/correlations.test.ts`; all copy is in `ru.json` / `en.json` under
  `analytics.correlations.*`.

- **Time-of-day & weekday patterns** — Added a "time patterns" block to
  `/analytics` built on `src/lib/time-stats.ts`: `getDayOfWeekStats()` groups
  successful check-ins into seven ISO weekdays (1 = Mon … 7 = Sun) and
  `getTimeOfDayStats()` maps each check-in's `createdAt` local hour into
  morning (05:00–11:59), afternoon (12:00–16:59), evening (17:00–21:59) or
  night (22:00–04:59), both returning `{ count, percentage }` rows. Only
  successful check-ins count (`value` null or `> 0`), and negative habits are
  excluded because their rows record slips. Like correlations, the block uses a
  fixed 90-day window across all active habits and ignores the period/habit
  filters, so it stays stable while the user browses. The page computes the
  stats from the check-ins it already loaded and passes them to
  `src/components/analytics/time-patterns-block.tsx`, which renders a
  Recharts bar chart plus a donut (`time-pattern-charts.tsx`, loaded with
  `ssr: false` like the other charts) and an empty state below
  `MIN_CHECKINS_FOR_PATTERNS` (5). Copy lives under `analytics.timePatterns.*`;
  weekday labels reuse the shared `weekday.*` keys. Tests:
  `src/lib/time-stats.test.ts`.

- **Long-term trends** — Added a "long-term trends" block to `/analytics`
  covering 12, 36 or 60 months. `getLongTermStats()` in `src/db/queries.ts`
  performs a **single** SQL query: check-ins are grouped by habit and
  `strftime('%Y-%m', date)` inside SQLite, so only one row per habit-month is
  returned regardless of how many years of check-ins exist. The scheduled side
  is derived in `src/lib/long-term-stats.ts` from the (small) habit list with
  the shared `isHabitDueOn()` engine, so schedule rules are not duplicated in
  SQL; months before the first habit creation are dropped and the rate is
  clamped to 0..1. The selected window lives in the URL (`?trend=12|36|60`),
  so the client never filters years of points. The card is
  `src/components/analytics/long-term-trends-block.tsx`; Recharts renders in
  `long-term-trends-chart.tsx` with `dot={false}`, a 0–100% Y axis,
  `type="monotone"` and localized month labels via date-fns locales. The empty
  state appears below `MIN_MONTHS_FOR_LONG_TERM` (2 populated months). Copy is
  under `analytics.longTerm.*`; tests live in
  `src/lib/long-term-stats.test.ts`.

- **Categories & tags** — `habits.category` (`text`, nullable) and
  `habits.tags` (`text` JSON `string[]`, default `[]`) were added in migration
  `drizzle/0006_keen_praxagora.sql`. `createHabitAction` / `updateHabitAction`
  accept `category` (trimmed, max 50) and `tags` as either a comma-separated
  string or a `string[]`; a Zod transform splits, trims, de-duplicates and caps
  each tag at 20 characters before the query layer stores the array. An empty
  category string is persisted as `NULL`. `HabitFormDialog` renders a category
  `Input` backed by a `<datalist>` of existing categories plus a
  comma-separated tags `Input`; `HabitCard` and the dashboard today list show
  them as `Badge`s colored by `getLabelBadgeClass()` (`src/lib/habit-ui.ts`,
  stable hash → fixed tone palette). `HabitsPageClient` owns the filter: unique
  categories derived from the cards, a shadcn `Select` ("all categories"
  sentinel `__all__`), a reset button, and a dedicated empty state when a
  category has no habits. Copy lives under `habits.filters.*` and
  `habits.form.category*` / `habits.form.tags*`. Tests:
  `src/actions/habits.test.ts`.

- **Habit templates** — `src/lib/templates.ts` exposes the static
  `HABIT_TEMPLATES` catalogue (10 ready-made habits across Health,
  Mindfulness, Learning and Productivity) plus the `HabitTemplate` interface
  (`id`, `icon`, `category`, `type`, optional `targetValue` / `unit`, `color`,
  `schedule`, `nameKey`, `descKey`). Templates are pure data and are **not**
  stored in SQLite; nothing is persisted until the user submits the habit
  form. The `/habits` page adds a "Choose from templates" button that opens
  `src/components/habit-template-gallery.tsx` — a Dialog with category tabs
  and a responsive card grid (icon, translated name/description, category
  badge). Selecting a card closes the gallery and opens the regular
  `HabitFormDialog` with a `template` prop; the dialog translates `nameKey`
  and pre-fills name, type, target, unit, icon, color and category while
  leaving every field editable. Categories keep canonical English labels and
  are localized through `TEMPLATE_CATEGORY_KEYS`; category tabs reuse the same
  keys. Template copy lives under `template.<id>.name` /
  `template.<id>.description`, UI copy under `habits.templates.*` in
  `ru.json` / `en.json`. Tests: `src/lib/templates.test.ts` (unique ids, valid
  values/icons/schedules, translations present in both dictionaries).

- **Motion & micro-interactions** — framer-motion (already a dependency) now
  drives the app's feedback layer. `src/lib/motion.ts` holds the shared presets
  (`CARD_SPRING`, `PAGE_TRANSITION`). Habit cards (`src/components/habit-card.tsx`)
  are wrapped in `motion.div` with `whileHover={{ y: -4, scale: 1.01 }}` and
  `whileTap={{ scale: 0.98 }}`; `DraggableHabitCard` passes `isDragging` so the
  hover/tap states are disabled while dnd-kit owns the transform (the drag
  lift is applied on the inner `Card` instead). `CompletionGlow`
  (`src/components/completion-glow.tsx`) plays a one-shot emerald ring when a
  habit flips to done, on both the grid card and the dashboard today list. The
  dashboard progress ring uses `motion.circle` for `stroke-dashoffset` plus
  `useSpring`/`useMotionValueEvent` to count the percentage up. The shadcn
  checkbox animates its check with a spring. `src/components/ui/dialog.tsx`
  mirrors the Radix open state in a context and renders overlay/content with
  `forceMount` inside `AnimatePresence`, so dialogs fade and slide instead of
  snapping; the template gallery staggers its cards by 0.05 s per index.
  `src/app/template.tsx` gives every route a fade-in-up. Recharts animations
  are enabled (`animationDuration` 450–500 ms) only when `useReducedMotion()`
  is false.

- **Grid Canvas (free drag & drop)** — The `/habits` grid is a free-form
  canvas instead of a reordering list. `habits.positionX` (`integer`, 0-3) and
  `habits.positionY` (`integer`, 0+) replace `sortOrder`; migration
  `drizzle/0008_pretty_silhouette.sql` adds both columns and maps the old
  linear order row-major (`sort_order % 4`, `sort_order / 4`), and
  `drizzle/0009_thick_young_avengers.sql` drops `sort_order`. `listHabits()`
  orders by `positionY` then `positionX`; `createHabit()` claims the first
  free cell via `nextFreeCell()` inside an IMMEDIATE transaction. The UI uses
  `@dnd-kit/core` only (no `@dnd-kit/sortable`): every card is a CSS grid item
  pinned with `gridColumn: positionX + 1` / `gridRow: positionY + 1`, so
  empty cells and empty rows persist. `DraggableHabitCard` keeps the 250 ms /
  5 px long-press `PointerSensor` so a tap still toggles check-ins, and
  ignores pointer-downs on buttons/links/inputs. While a card is lifted it is
  rendered by a `DragOverlay` clone (`pointer-events-none`, no hover motion) and
  the source cell only dims to `opacity-40`, so framer-motion never competes
  with dnd-kit for `transform`; `touchAction: "none"` on the canvas keeps a
  long press from turning into a page scroll on phones. On drop,
  `cellFromPoint()` in `src/lib/habit-grid.ts` converts the card centre into a
  cell using the computed column widths/row heights (extrapolating rows below
  the last one, capped at `lastRow + MAX_EXTRAPOLATED_ROWS`), and
  `resolveHabitMove()` returns the minimal update set — one habit for an
  empty cell, two for a swap on an occupied cell, so cards never overlap. The
  client applies the move optimistically and calls `moveHabitsAction([{ id,
  positionX, positionY }])`, which validates unique ids and unique cells,
  updates everything in one transaction and revalidates `/habits`. Tests:
  `src/lib/habit-grid.test.ts`, `src/db/queries.test.ts`,
  `src/actions/habits.test.ts`.

- **Canvas hardening & a11y** — `HabitsPageClient` keeps a `isMovingRef` /
  `isMoving` pair: a drop that arrives while `moveHabitsAction` is still in
  flight is ignored (the ref is checked synchronously, the state drives
  `aria-busy` on the canvas), and the flag is cleared in a `finally` so two
  overlapping moves can never persist stale or swapped coordinates.
  `HabitCard` and `DraggableHabitCard` are `memo`-wrapped, and the dialog and
  form callbacks are `useCallback`-stable, so hovering or dragging one tile no
  longer re-renders the rest of the grid. Keyboard drags are detected from
  `DragStartEvent.activatorEvent instanceof KeyboardEvent`: the lifted tile
  (source + `DragOverlay` clone) gets `isKeyboardMoving` → `ring-2 ring-primary
  ring-offset-2`, and the landing cell is announced through the `role="status"
  aria-live="polite"` region using `habits.dnd.movedTo` (row/column are
  1-based). All dialog panel springs use `DIALOG_SPRING` from
  `src/lib/motion.ts` (`stiffness: 340, damping: 30, mass: 0.8`) — never
  hardcode it in `src/components/ui/dialog.tsx`.

- **Theming & accent palettes** — Light / dark / system themes are handled by
  `next-themes`: `ThemeProvider` in `src/components/providers.tsx` uses
  `attribute="class"`, `defaultTheme="dark"` and `enableSystem`, so dark stays
  the default while users can follow the OS. The `/settings` Appearance card
  (`src/components/settings/appearance-card.tsx`) renders theme tabs plus
  accent swatches for **blue**, **violet**, **emerald**, **orange** and
  **rose**. Accent choices are stored in localStorage
  (`habit-tracker:accent`) and applied by `src/lib/appearance.ts` as a
  `data-accent` attribute on `<html>`; the pre-paint script in
  `src/app/layout.tsx` applies it before first paint, and
  `src/components/accent-provider.tsx` exposes `useAccent()` to the client.
  `src/app/globals.css` maps each accent to `--primary`, `--ring`, `--accent`,
  `--sidebar-*` and `--chart-1..5` overrides with separate light and `.dark`
  blocks, so every palette keeps contrast in both themes. Primary surfaces
  (buttons, checkboxes, sidebar, dashboard progress ring, analytics charts)
  consume those variables, and the swatch dots use plain CSS classes
  (`accent-swatch-*`) — never inline color styles. Copy lives under
  `settings.appearance.*` in `ru.json` / `en.json`.

- **A11y: primary contrast** — All five accents × two themes were audited
  against WCAG 2.1 (OKLCH → sRGB → relative luminance; tables above). Two new
  tokens, `--primary-hover` and `--primary-text`, were added to `@theme inline`
  and to all ten accent blocks (blue lives in `:root` / `.dark`). Dark themes
  now set `--primary-foreground: oklch(0.18 0 0)` instead of inheriting white,
  because every dark `--primary` is a light pastel (2.36–3.63:1 before). Light
  emerald, rose and orange keep white text but their `--primary` was darkened
  to L 0.50 / 0.48 / 0.543 (orange originally cleared the bar at 4.98, but the
  margin was too thin next to browser differences in gamut mapping).
  `button.tsx` default hover is now `hover:bg-primary-hover` (was
  `bg-primary/80`, which lightened the button), `variant="link"` uses
  `text-primary-text`, and every `focus-visible:ring-ring/50` became
  `focus-visible:ring-ring` — button, checkbox, calendar day, input, select,
  switch, tabs, field, template gallery and the accent swatch buttons; the base
  `* { @apply outline-ring }` lost its `/50` too. Card-header accent icons
  (`appearance-card`, `settings-client` ×2, `system-card`, `data-card`,
  `language-card`, `export-report-card`, template gallery) moved from
  `text-primary` to `text-primary-text` so they meet 4.5:1 as well. No component
  API changed: `text-primary` is not a variant or prop, only a class string.

- **Print themes: tokens are reset in `@media print`** — The
  `/analytics/print` report renders inside the app shell, so
  `[data-slot="sidebar-inset"]` carries `bg-background`. In the default dark
  theme that is `oklch(0.145 0 0)` while `.report-page *` forces
  `color: #111 !important`, which made the saved PDF unreadable whenever
  "Background graphics" was enabled in the browser dialog (with it off Chrome
  skips the background and the bug stayed hidden). The `@media print` block in
  `src/app/globals.css` now redeclares the light tokens on
  `html, body, [data-slot="sidebar-inset"], .report-page` —
  `--background: #fff`, `--foreground: #111`, `--card`/`--card-foreground:
  #fff`/`#111`, `--popover`/`--popover-foreground: #fff`/`#111`,
  `--border: #d4d4d4`, `--muted: #f5f5f5`, `--muted-foreground: #555`,
  `--primary: #2563eb`, `--primary-foreground: #fff`, `--accent: #f1f5f9`,
  `--accent-foreground: #111`, `--chart-1/2/3: #2563eb/#3b82f6/#1d4ed8` — each
  marked `!important` because `.dark` and `.dark[data-accent="…"]` declare the
  same custom properties on `<html>` with higher specificity. A second rule
  forces `background: #fff` on `html, body, [data-slot="sidebar-inset"], main`,
  because a `bg-background` utility on the element itself wins over the
  inherited custom property. Text color is left to the existing
  `.report-page * { color: #111 !important }` rule. Borders keep
  `#d4d4d4` — the color `.report-table` cells already used — so section rules
  and table gridlines match in both themes. Print contrast (hex → relative
  luminance):

  | Pair | Ratio |
  | --- | --- |
  | `#111` on `#fff` | 18.88:1 |
  | `#111` on `#f5f5f5` | 17.32:1 |
  | `#555` on `#fff` | 7.46:1 |
  | `#555` on `#f5f5f5` | 6.84:1 |
  | `#fff` on `#2563eb` | 5.17:1 |
  | `#d4d4d4` grid line on `#fff` | 1.48:1 (decorative, unchanged) |

  Every text pair clears 4.5:1; the grid-line row is a document rule, not a UI
  control, and deliberately keeps the existing print color so light-theme
  output did not regress.

- **Chart-токены: series/heat, монотонность, accent-driven** — Recharts
  palettes are theme-driven instead of fixed hex. `src/app/globals.css` gained
  `--chart-series-1..7` (accent hue swept −30°…+30° with monotone lightness
  0.56 → 0.44 in light, 0.66 → 0.78 in dark) and `--chart-heat-1..4` (one-tone
  ramp 0.60 → 0.39 light, 0.62 → 0.86 dark) in all ten accent blocks, and
  `--chart-1/2/3` were re-stepped to 0.07 / 0.14 L darker in light and lighter
  in dark so the completion/average/dashboard gradients darken (light) or
  lighten (dark) monotonically. `chart-theme.ts` replaced `SERIES_COLORS` /
  `HEAT_COLORS` with `SERIES_VARS` / `HEAT_VARS` (pure `var(--…)` strings, no
  `any`), so `weekday-bar-chart.tsx` and `year-heatmap.tsx` recolor on accent
  switch with no re-render; `AXIS_TICK.fontSize` went from `11` (px) to
  `"0.6875rem"` so `data-density="compact"` scales axis labels. `TOOLTIP_STYLE`
  and `PERIOD_META` were deliberately left alone (Sessions 5 / 4). Minimum
  contrast on `--card`: series 4.47:1 (emerald light), heat 3.85:1 (emerald
  light), gradients 4.81:1 (rose dark) — all above 3:1.

- **Period-токены + запрет inline color в аналитике** — The time-of-day
  palette moved from hex constants to CSS tokens. `src/app/globals.css` declares
  `--period-morning/afternoon/evening/night` plus `-bg` (`oklch(… / 15%)`) in
  all ten accent blocks; the values are identical everywhere because the
  palette is semantic (parts of the day do not follow the accent) — they are
  still repeated per block so no block can inherit a mismatched colour.
  `PERIOD_META` in `src/components/analytics/time-pattern-charts.tsx` now stores
  `var(--period-*)` and feeds `Cell fill` directly, so the donut recolors on a
  theme switch with no re-render. The legend chip stopped using
  `style={{ backgroundColor: \`${row.color}26\`, color: row.color }}` (which
  AGENTS.md forbids) and became `.period-badge[data-period="…"]` in
  `globals.css` — `background-color: var(--period-*-bg)` plus
  `color: var(--period-*)`, with the lucide icon inheriting `currentColor`.
  The old `#facc15` morning icon measured 1.53:1 on the light card and was
  effectively invisible. Measured minimums (compiled CSS, sRGB): 4.78:1 for
  the colour on `--background` and 4.05:1 for the icon on its tinted chip.
  `grep 'style={{[^}]*color' src/components/analytics` is now empty;
  `year-heatmap.tsx` legend map was renamed to `heatVar` in passing.
  `SERIES`/`HEAT` and `TOOLTIP_STYLE` were left untouched (Sessions 3 / 5).
  Numbers and the full table live above in «Period-токены: времена суток».

- **Tooltip: itemStyle/labelStyle = popover-foreground** — The default Recharts
  tooltip of `completion-line-chart` and `weekday-bar-chart` painted every row
  with `entry.color` and fell back to `#000`
  (`recharts/lib/component/DefaultTooltipContent.js:112`). That colour is either
  a series colour — `var(--chart-series-*)` measures 4.47:1 at worst (emerald
  light, i.e. below the 4.5 text threshold) — or `url(#completionStroke)` for
  the gradient line, which is not a valid CSS colour, so the row silently
  rendered `#000`; on the dark popover (`#171717`) that is **1.17:1**. The
  custom tooltips in `time-pattern-charts` / `long-term-trends-chart` already
  used `text-popover-foreground` and are untouched.
  `chart-theme.ts` now exports `TOOLTIP_PROPS = { contentStyle, itemStyle,
  labelStyle }`; the two charts spread it onto `<Tooltip {...TOOLTIP_PROPS}>`.
  `TOOLTIP_STYLE` keeps exactly its old shape (content box only) because it is
  also used as a raw inline `style` object by both custom tooltips — adding
  `itemStyle`/`labelStyle` keys to it would leak non-CSS props into their DOM
  style attributes. Recharts merges `itemStyle` *after* `entry.color`
  (`{...defaults, color: entry.color || '#000', ...itemStyle}`), so an explicit
  `color` always wins, including for the gradient series — no custom
  `TooltipContent` wrapper is needed. Colours follow
  `--popover-foreground` on `--popover` (identical for all five accents, since
  accent blocks do not override `--popover*`):

  | Theme | `--popover` | `--popover-foreground` | Ratio |
  | --- | --- | --- | --- |
  | light | `#ffffff` | `#0a0a0a` | 19.79:1 |
  | dark | `#171717` | `#fafafa` | 17.16:1 |

  Before the fix the same rows measured 4.47:1 (series, emerald light), 1.17:1
  (`#000` fallback on the dark popover) and 5.22:1 (series, rose dark).

- **Accent: mounted-паттерн + валидация pre-paint** — The settings accent
  picker no longer flashes the default palette's checkmark after hydration.
  `src/lib/appearance.ts` now owns a single source of truth:
  `export const ACCENTS = ["blue","violet","emerald","orange","rose"] as const`,
  `AccentId = (typeof ACCENTS)[number]`, and
  `isAccent(value): value is AccentId`; `ACCENT_OPTIONS` is derived from
  `ACCENTS` (`accent-swatch-${id}`), so a new palette only needs one edit.
  `getStoredAccent()` uses `isAccent` and returns `DEFAULT_ACCENT` for anything
  unexpected. `AccentProvider` exposes `accent: AccentId | null` — `null` during
  SSR and the first client render — and resolves the stored value in a mount
  `useEffect`, so no consumer can render selection state from a guessed accent.
  `AppearanceCard` renders a neutral `bg-muted` label placeholder, omits the
  checkmark, the active ring and `aria-pressed` while `accent === null`, then
  renders the real choice in the same commit that resolves it. The pre-paint
  script in `src/app/layout.tsx` moved from `<body>` to `<head>` (before
  next-themes' body script) and validates the stored value against its own copy
  of the accent list (inline scripts cannot import modules — keep it in sync
  with `ACCENTS`): `accents.indexOf(accent) === -1` coerces junk to `"blue"`
  and the attribute is always written, so `data-accent` and React state agree
  for any stored value. Density and language reads are unchanged. Palettes,
  contrast tokens, print, charts and the success token are untouched (Session
  1 scope). Tests: `src/lib/appearance.test.ts` (palette order, swatch classes,
  type guard, stored value, garbage fallback, storage unavailable).

- **Success: семантический токен (не follow-accent)** — Completion/goal styling
  moved from hardcoded `emerald-500` / `rgb(52 211 153)` to `--success` /
  `--success-foreground` in `globals.css` (all ten accent blocks, light + dark)
  and `@theme inline` (`text-success`, `bg-success`, `border-success/*`).
  `CompletionGlow` now builds its ring/glow with
  `color-mix(in oklch, var(--success) …)`; habit cards, the dashboard today list
  and quantitative progress bars use `bg-success` / `text-success`; the timer
  target check and the positive-correlation block follow the same token; the
  category/tag tone palette uses `success` for its green tone. `--success` is a
  fixed green (light `#016630`, dark `#4fd57f`), deliberately off the emerald
  accent hue so "done" never merges with `--primary`. Contrast: 7.13 / 9.52 on
  card, 6.83 / 9.95 for foreground on success; table above.

- **Cleanup (draft numbering, shipped in v1.1.0)** — Dead sidebar tokens,
  the dark variant, browser-chrome metadata and two Russian strings were fixed. `--sidebar-primary` /
  `--sidebar-primary-foreground` were declared in all ten accent blocks (and
  exposed in `@theme inline` as `--color-sidebar-primary*`) but never consumed
  — the sidebar uses `--sidebar-accent` / `--sidebar-ring` — so all 20
  declarations plus the two theme mappings were removed;
  `grep -rn "sidebar-primary" src` is now empty. `@custom-variant dark` changed
  from `(&:is(.dark *))` to the shadcn v4 canon `(&:where(.dark, .dark *))`,
  which also matches an element that *is* `.dark`: previously a `dark:` utility
  on `<html>`/`<body>` (both carry the class) silently did nothing. The
  compiled CSS now emits `:where(.dark,.dark *)` (verified in
  `.next/static/chunks/*.css`) and the old `:is(.dark *)` selector is gone.
  `--destructive-foreground` was added to `@theme inline` and to `:root` /
  `.dark` (see the contrast table above). `app/layout.tsx` gained a `viewport`
  export with `colorScheme: "dark light"` and two `themeColor` entries
  (`#fafafa` light, `#0a0a0a` dark — the neutral `--background` values, not
  per-accent, because themeColor is static metadata while the accent is a
  localStorage attribute; both render as `<meta>` tags in the built HTML).
  `ru.json` now spells «Тёмная» and «Зелёный» with ё (the file already used ё
  elsewhere); no other keys changed. Optional item 6 was implemented:
  `applyAccentImmediately()` in `src/components/accent-provider.tsx` adds
  `.disable-transitions` to `<html>`, swaps `data-accent`, forces a reflow and
  drops the class after two animation frames, so an accent switch is instant
  instead of easing through a blend of two palettes (next-themes'
  `disableTransitionOnChange` only covers theme changes). The class is declared
  in `globals.css` as `transition: none !important` on the root and all
  descendants, pseudo-elements included. Palettes, contrast tokens, charts,
  success, period tokens and theme mechanics are otherwise untouched.

- **Cleanup 1.1.0: удалено 7 файлов, 5 мёртвых типов, 2 пакета** — Release hygiene pass, every deletion
  confirmed by grep before removal. Removed `src/components/ui/calendar.tsx`
  and `src/components/ui/popover.tsx` (no importer in `src/` or `scripts/`;
  nothing uses `data-slot="calendar"` / `data-slot="popover"` either), plus the
  `react-day-picker` dependency that only `calendar.tsx` imported. Removed the
  five leftover Next.js starter SVGs in `public/` (`file`, `globe`, `next`,
  `vercel`, `window` — no reference anywhere in the repo). Dropped dead exports
  with zero external callers: `getRemindersForHabit()`
  (`src/db/queries.ts`), `Setting` / `UserPreferences` / `ReminderLog` /
  `NewReminderLog` (`src/db/schema.ts`) and `HabitIconName`
  (`src/lib/habit-ui.ts`); the `HABIT_ICONS` array itself stays because the
  picker derives its values from it. `@dnd-kit/sortable` was installed as an
  extraneous package (never declared in `package.json`) and is gone from
  `node_modules` / `package-lock.json`; the grid uses `@dnd-kit/core` only, as
  documented above. `.gitignore` gained `.turbo/`, `.idea/`, `.vscode/`,
  `Thumbs.db`, `*.sqlite`, `*.sqlite3` and `*.db-journal`; `.env.example` is
  still force-included through `!.env.example`. Verified: `git ls-files`
  contains no `node_modules`, `.next`, `.turbo`, `.env`, `*.db` or `*.sqlite`;
  `grep -rn "sidebar-primary" src` is empty (already done in the earlier
  cleanup entry, so it was not repeated); the remaining `console.log` /
  `console.warn` calls are only the deliberate daemon status lines in
  `src/bot/index.ts` and `src/bot/reminders.ts`; no `debugger`, no
  `TODO` / `FIXME` / `XXX` / `HACK` in `src`; no commented-out code block over
  three lines (the long comments that exist all explain rationale). Drizzle
  migrations and `drizzle/meta/*` are untouched, as are `LICENSE`, the READMEs,
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` and `.env.example`.
  `tsc --noEmit`, `npm run lint`, `npm test` (18 files / 248 tests) and
  `npm run build` were green after the removals.

- **Liquid Glass UI** — The app adopted the validated "Bento Glass" variant A
  as its production skin. `src/app/glass.css` is the single global layer
  (loaded after `globals.css`): glass primitives (`glass-panel`,
  `glass-panel-strong`, `glass-panel-done`, `glass-chip`), a `data-slot` skin
  for shadcn cards/buttons/dialogs/selects, and light/dark tokens. The light
  theme uses a toned cool-grey canvas (`oklch(0.895 0.012 255)`), lighter
  translucent tiles, white edge highlights and ambient shadows; dark keeps
  foreground-mixed shadows. The dashboard is a bento of glass tiles: spring
  progress-ring hero, two `size-16` stat circles (freezes, best streak) and
  capsule habit rows in a responsive 2-column grid, with the existing
  `HabitCheckinControl` and optimistic mirror untouched. The sidebar rail is
  glass with 3rem square nav buttons, hover lift and a `data-active` pill
  (collapsed icon mode still usable). The splash screen is mounted in the root
  layout (web and desktop), hides the app with `glass-splash-veil` through the
  intro and hands over to the app with a blur/fade; its phase machine is
  `src/lib/splash-phase.ts` (`intro → content-exit → reveal → gone`,
  2.15/2.35/3.05 s, reduced motion short-circuits to `gone`). The app/installer
  icon is generated from `src-tauri/icons/icon.svg` by
  `scripts/build-ico.mjs` (PNG set, multi-size ICO, favicon parity); NSIS
  `installerIcon` points at it. Ticket 06 removed the throwaway
  `src/components/prototype/` exploration and moved every spring into
  `src/lib/motion.ts` (`CARD_SPRING`, `DIALOG_SPRING`, `PAGE_TRANSITION`,
  `RING_SPRING`, `POP_SPRING`, `SPLASH_RISE_SPRING`,
  `SPLASH_LETTER_SPRING`, `SPLASH_REVEAL_TRANSITION`,
  `SPLASH_CONTENT_EXIT_TRANSITION`, `DIALOG_OVERLAY_TRANSITION`,
  `GLOW_TRANSITION`). The prototype entrance became `useGlassMotion()` in
  `src/lib/glass-motion.ts`, built on the hydration-safe reduced-motion hook so
  server and first client render match. Select content now opens with
  `DIALOG_SPRING` through a motion wrapper, and the completion glow/dialog/
  checkbox/check-in icon consume the same presets. Reduced motion was checked
  with Chromium's forced preference: splash is absent on load, glass panels and
  select content compute `backdrop-filter: none` and opaque backgrounds, and
  select content renders at final opacity/transform immediately. Tests:
  `src/app/motion-polish-contract.test.ts` plus the existing glass, dashboard,
  sidebar, splash-phase and icon-pipeline contracts.

- **Bounded history, SQL aggregates and lean delivery** — Profile and analytics
  no longer transfer the whole check-in history. Lifetime metrics (XP,
  completed count, current streak, longest streak record) are aggregated in
  SQLite (`src/db/profile-aggregates.ts`, `src/db/analytics-aggregates.ts`) and
  the analytics page reads raw rows only back to its visible windows: the
  selected 7/30/90-day period, the fixed 90-day correlation/time-pattern blocks
  and the 365-day heatmap, aligned back to the Monday of its first ISO week when
  a weekly quota needs the whole week. The exact current-streak backward walk
  was extracted to `src/db/current-streak.ts` (it stops at the first uncovered
  gap) and now serves both the profile loader and `habits-data.ts`, which sends
  each card only the fields it renders or acts on (`HabitCardData` in
  `src/types/habits.ts`) plus today's row. `/profile` and `/analytics` stopped
  being forced-dynamic and read through `src/lib/page-cache.ts`: an in-process
  60-second read-through cache (memory-only, because the packaged desktop
  resources are read-only) that successful habit, check-in, freeze and import
  actions clear immediately, with a generation counter so an in-flight load
  cannot repopulate stale data; Telegram-bot writes surface within the window.
  The habit form loads through `next/dynamic` (`lazy-habit-form-dialog.tsx`)
  on first open, keeping react-hook-form and Zod out of the `/habits` bundle,
  while the wrapper stays mounted after closing for the exit animation. English
  became the default language (`DEFAULT_LANGUAGE` in `src/lib/ui-language.ts`)
  and the only dictionary in the client bundle: `getStoredLanguage()` never
  rewrites a stored choice, Russian is fetched on demand with the English copy
  shown meanwhile, and a failed fetch falls back to the dictionary in memory.
  Desktop packaging now drops what the runtime never executes —
  `scripts/runtime-contents.mjs` prunes the `installer/` artifact (traced
  through `process.cwd()` in the autostart route), `sharp`/`@img` and
  `typescript`, and `scripts/build-desktop.mjs` hard-fails if any survive.
  Tests: the profile/analytics/habits SQLite integration tests against the pure
  engines, `page-cache.test.ts`, `ui-language.test.ts`,
  `habit-form-lazy-contract.test.ts` and `runtime-contents.test.ts`. Decision
  recorded in `docs/adr/0002-bounded-reads-and-sql-aggregates.md`.

