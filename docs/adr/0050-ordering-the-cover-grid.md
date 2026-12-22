# ADR-0050: Ordering the grid of covers

- **Status:** Accepted
- **Date:** 2026-12-22
- **Follows:** ADR-0005 (list URLs), ADR-0048 (cover grid)

## Context

The table is ordered by clicking its column heads; the grid of covers has none, so changing
its order, or its direction (the last added first, say), meant going to the table and back.

## Decision

- **In the grid only**, beside the List / Covers icons, a small list of the fields to order by
  and an arrow button for the direction (↓ descending, ↑ ascending, named by its tooltip).
  The table keeps its heads and shows neither: they would repeat them.
- **The fields are the table's columns**, by their full names where a head is cut short
  ("Rev." is Reviewed). "Last added first" is Id, descending.
- **It is the same order as the table's,** in the address (`sort=`, `order=`): ordered in the
  grid, the table shows it on its heads, and the other way round.

## Consequences

- One control more in the toolbar, and only in the grid, where nothing else orders it.
