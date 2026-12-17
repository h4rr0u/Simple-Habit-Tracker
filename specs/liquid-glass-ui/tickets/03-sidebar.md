# 03: Glass sidebar

**What to build:** the sidebar rail becomes glass: the brand tile is a strong
glass panel with the app mark, and navigation buttons are full-width 3rem
squares (0.875rem radius, 1.25rem icons) that lift slightly on hover and
settle into a glass-pill active state with a top highlight. Active route
highlighting keeps working exactly as today (`data-active`).

**Blocked by:** 01.

**Status:** open

- [ ] Sidebar uses the glass primitives; big square buttons per the numbers
      above; hover lift + glass-pill active state in both themes.
- [ ] Active-state routing unchanged (existing `data-[active=true]` seam).
- [ ] Collapsed sidebar mode still usable (no clipped icons/labels).
- [ ] Owner-verified manual pass in light + dark.
- [ ] All four checks pass.

## Result

