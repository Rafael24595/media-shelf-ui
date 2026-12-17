# ADR-0040: Favourites in the tables

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** media-shelf ADR-0028 (the `favorite` column)

## Context

media-shelf ADR-0028 adds `favorite`: `true` for one of the owner's favourites, `false` or
empty (which counts as `false`) for any other row. The owner wants to mark them comfortably and find them again; the toolbar was just
made shorter (ADR-0039) and the table has little room left.

## Decision

1. **A star in a narrow column of its own**, after the checkboxes, with no visible title
   (beside the title it looked cramped and out of line with its heading): ★ on a favourite;
   ☆ on any other row, always there but faint (brighter on the dark themes) and full on
   hovering over the row or reaching the star by keyboard: the column reads as one to click,
   and the favourites still stand out. The column's heading is a faint ★ (named
   Favourite for screen readers), so the column says what it is; the stars use one font in
   every theme, as some themes' monospaced fonts draw them small.
2. **A click on the star marks or unmarks the item at once**, without opening it: a write of
   `favorite` alone (`true`, or empty to unmark), with the file's version, as the owner's own
   change, so the row stays reviewed (media-shelf ADR-0023). It counts as a local change to
   publish, like any write.
3. **The item's form** has a Favourite toggle among the personal fields, after the rating.
   An optional yes/no field writes `true` or nothing: unticked is empty, which counts as
   `false`, so marking and unmarking leaves the row as it was.
4. **A Favourites toggle in the toolbar**, not in the More filters panel: it is used to find
   things. `favorite=1` in the URL, with its chip.
5. Data at a schema without the column (before its migration) show no star and no toggle.

## Consequences

- One click marks a favourite; a click by mistake is undone with another.
- With the Favourites filter on, an item unmarked leaves the list at once.
- The validator refuses any value of `favorite` other than `true`, `false` or empty; the
  interface treats anything but `true` as not a favourite.
