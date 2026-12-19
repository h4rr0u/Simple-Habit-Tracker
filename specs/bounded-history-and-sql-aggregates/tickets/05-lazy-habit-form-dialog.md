# 05: Load the habit form dialog on demand

**What to build:** The **Owner** opens the same create/edit habit dialog from the habits page and habit detail actions, but the dialog and its Zod validation load only when first opened, so the initial `/habits` client bundle no longer carries the form.

**Blocked by:** None (can start immediately)

**Status:** open

- [ ] The first click on New habit, a template, or Edit opens the dialog and preserves create, template prefill, edit and validation behavior.
- [ ] The habit form and Zod validation are absent from the eager `/habits` chunks; the production build confirms the lazy chunk.
- [ ] The validation schema is not rewritten and user-facing copy is unchanged.
- [ ] The dialog still works from both the habits page and habit detail actions.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
