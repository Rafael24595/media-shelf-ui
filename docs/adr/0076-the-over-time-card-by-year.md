# ADR-0076: The Over time card by year

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** ADR-0068 (the summary over time), ADR-0069 (the summary on the phone)

## Context

The Over time card showed this year's figures against the last, but the bars of the last
twelve months: two periods in one card. And all of it went as time did: the migration's
month, and its Before column (ADR-0075), would have left the chart after a year.

## Decision

1. **The card shows one calendar year**: its figures against the year before, what was added
   in it, and its twelve months, January to December. Latest and Waiting longest stay of now.
2. **A year picker in its head** (‹ 2027 ›): from the migration's year (the manifest's,
   media-shelf ADR-0034; without one, the oldest date's) to this one, neither before nor
   after; the arrow at either end is off. It opens on this year. The same on the phone, its
   arrows larger for the finger.
3. **What the migration left undated is of its year**: its Before column, the undated counts
   below the figures and the row's note show there only; in another year it is in nothing,
   not even in the year before's figure.
4. The year's part of the card is drawn again as the year changes; the lists are drawn once.

## Consequences

- Early in a year the card is nearly empty until the picker goes back one.
- The year shown is not kept: the card opens on this year each time.
