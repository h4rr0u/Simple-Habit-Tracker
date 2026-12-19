# 05: Load the habit form dialog on demand

**What to build:** The **Owner** opens the same create/edit habit dialog from the habits page and habit detail actions, but the dialog and its Zod validation load only when first opened, so the initial `/habits` client bundle no longer carries the form.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] The first click on New habit, a template, or Edit opens the dialog and preserves create, template prefill, edit and validation behavior.
- [x] The habit form and Zod validation are absent from the eager `/habits` chunks; the production build confirms the lazy chunk.
- [x] The validation schema is not rewritten and user-facing copy is unchanged.
- [x] The dialog still works from both the habits page and habit detail actions.

## Result

The habit form dialog now loads on demand instead of sitting in the `/habits`
initial bundle.

- Added `src/components/lazy-habit-form-dialog.tsx`: wraps
  `HabitFormDialog` in `next/dynamic` and renders nothing until `open` has been
  true once, so the chunk is not fetched on mount. The dialog stays mounted
  after closing so its exit animation still plays.
- `src/components/habit-form-dialog.tsx`: exported `HabitFormDialogProps`; the
  Zod schema, validation rules and copy are untouched.
- `src/components/habits-page-client.tsx` and
  `src/components/habit-detail-actions.tsx`: use the lazy wrapper instead of the
  eager import.
- Added `src/components/habit-form-lazy-contract.test.ts`: pins the lazy mount
  gate and keeps eager imports from returning (4 tests).

Build verification: the form and Zod are bundled in
`.next/static/chunks/a92c6745657013d8.js` (unique `habit-category-options` and
`ZodError` markers). That chunk is absent from the initial chunk list of both
`/habits` (15 chunks) and `/habits/[id]` (13 chunks); the eager wrapper chunk
references it through a dynamic load. `/habits` builds at 39 kB / 315 kB first
load.

Manual browser check on the dev server (Russian UI): on a fresh tab whose first
action was opening the template gallery, picking “Утренняя пробежка” prefilled
name, target `5`, unit `km` and category “Здоровье”, so the first-open mount
gate does not drop the template. New habit opened the full form on first click;
submitting empty showed “Укажите название”; Edit on the habit detail page opened
the form prefilled with the habit name. The dialog logged no errors; the page
still shows the pre-existing dnd-kit hydration warning on a cold load, unrelated
to this change.

Checks run:
- `npx vitest run src/components/habit-form-lazy-contract.test.ts` — 4 passed
- `npx tsc --noEmit` — clean
- `npm run test` — 46 files / 472 tests passed
- `npm run lint` — 0 errors (16 pre-existing warnings)
- `npm run build` — succeeded
