# 06: Default to English and load dictionaries lazily

**What to build:** An **Owner** with no saved language choice gets English by default, while an explicitly saved `ru` or `en` choice is preserved. Only the selected dictionary loads on the client; choosing the other language fetches it with a short loading state.

**Blocked by:** None (can start immediately)

**Status:** open

- [ ] A fresh profile uses English with `<html lang>` falling back to `en`; a stored explicit `ru` or `en` choice is respected and never overwritten.
- [ ] The unselected dictionary is absent from the initial client payload; switching to Russian loads it lazily and may briefly show a loading state.
- [ ] Both languages still translate all existing UI, and stored-language pre-paint behavior remains correct.
- [ ] Server-only report rendering continues to work.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
