# ADR-0068: The summary over time

- **Status:** Accepted
- **Date:** 2026-12-30
- **Follows:** ADR-0063 (when items were added and consumed)

## Context

Items carry when they were added (`created`) and consumed (`consumed_on`, a year, a month or
a day) since ADR-0063; the summary showed none of it. But most of the dates there are now are
not the moment they tell: the migration dated what was already consumed by the year it ran in
(media-shelf ADR-0032), and `created` is when an item entered the catalog, most of them on the
day it was first loaded.

## Decision

1. **An *Over time* card** in *Across the collection*, a row of its own, with:
   - what was consumed this year and the last, per media type, each opening its collection's
     consumed, the latest first; and what was added each year;
   - what was consumed in each of the last twelve months, in one series of bars;
   - the latest consumed, and what waits longest (not consumed, added longest ago), each
     opening its page.
2. **A date by year counts in its year, not in a month**; how many are left out of the months
   is said below them. The latest list leaves them out too: they have no order in their year.
3. **A year where most dates are by year only is *by year only***: its figure is shown, said
   to be no count of that year. 2026, the catalog's first, is one.
4. **Nothing is hidden when there is little to show**: the card fills as dates come in.
5. **The time from added to consumed is left out** until both dates are real and by day for
   enough items; today almost none are.

## Consequences

- From 2027, the year's figures are counts of that year; 2026 stays by year only.
- The figures are worked out from the loaded data (core/timeline.ts), as the rest of the
  summary; nothing is asked of the server.
