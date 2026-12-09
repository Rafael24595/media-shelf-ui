# ADR-0028: The photo viewer's bar follows the theme

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

The full-screen photo viewer was dark in every theme, but its buttons had the same weight as
the themes' button rules, which come later: in Windows XP its buttons took the theme's light
face with the viewer's white text and could not be read. Making it fully independent of the
theme fixed that, but left the viewer out of character in a retro theme. ADR-0027 put tools
in its bar (where else a photo is, adding it to an entry), so the bar is now part of the
work, not only a frame.

## Decision

1. **The photo stays in a dark room in every theme**: the stage and its arrows do not change,
   so the photo keeps its colours (a green or amber page around it would change how a cover
   looks).
2. **The bar takes the theme's look**: its panel, text, lines and font, and the theme's
   buttons and links, from the theme's variables and rules, with no code per theme. Its
   lists (the entries to add the photo to, the other entries that have it) are part of it:
   the theme's panel, fields and selection; their rows are rows, not the theme's buttons.
3. The viewer's rules use its id, `#lightbox`, so they outrank the themes where the viewer
   is not theirs (the stage). A theme may refine the bar like any other part (MS-DOS selects
   in its lists black on cyan, like its table).
4. The viewer lies above everything, the scanlines of Terminal and Amber included; toasts
   lie above it, so what the bar does is confirmed while it is open. The page under it does
   not scroll while it is open.

## Consequences

- The viewer stays in character in every theme, and a new theme gets its bar for free.
- A theme with an unusual button style shows it in the bar too; checking a theme includes
  the viewer.
- The classic desktops' bar looks like a toolbar, not a window's title bar; giving them one
  would be a refinement per theme.
