# ADR-0061: The phone's list sorted, starred and as covers

- **Status:** Accepted
- **Date:** 2026-12-28
- **Follows:** ADR-0033 (phone access), ADR-0040 (favourites), ADR-0048 (the grid of covers),
  ADR-0059 (small cover thumbnails)

## Context

The phone's Look up had fallen behind the computer's list: five fixed orders (id, last
added, title, newest year, creator), no sign of the favourites, and a list only, while the
computer sorts by any of its columns either way, stars its favourites and shows its rows as
a grid of covers too.

## Decision

1. **It sorts as the computer's list**: by any of its columns (Id, Title, the creator, Year,
   Formats or Platform, the progress, Reviewed; the wishlist by id, title, creator and year),
   with a button for the direction, the same keys in the address (`?sort=…&order=desc`), and
   the same comparison (`sortItems`). By id, ascending, is still the default.
2. **Favourites are starred**, in the computer's colour: a ★ before the title in the list, on
   the cover's corner in the grid. Only shown: the phone still changes nothing but photos
   (ADR-0033).
3. **A button turns the list into a grid of covers** and back: three across, the cover's small
   thumbnail (ADR-0059), so it works away from home too, the outline of its kind without
   one, the title under it. The layout is in the address (`?view=covers`) and the one chosen
   last is remembered on the phone (local storage) for the next time.

## Consequences

- The old orders' addresses (`?order=newest`, `title`, `year`, `creator`) read as by id; the
  last added first is now Id with the direction turned.
- The grid's covers are the list's small thumbnails, a little soft at that size on the
  densest screens.
