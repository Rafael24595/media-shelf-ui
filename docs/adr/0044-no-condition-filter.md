# ADR-0044: No condition filter

- **Status:** Accepted
- **Date:** 2026-12-19
- **Follows:** ADR-0039 (More filters panel), media-shelf ADR-0022 (copies), media-shelf ADR-0029 (digital copies)

## Context

`condition` is optional and is often left empty when a row is added from photos, to be filled
in later from the copy in hand. Nothing showed which rows still lacked it, while the panel
already had **Incomplete** for rows with missing pieces.

## Decision

- **More filters › Only › No condition** (`?nocondition=1`) shows the rows with a copy that
  should have a condition and has none.
- **Every copy counts, not only the row:** with copies (`DVD:3|Blu-ray` held as DVD and
  Blu-ray), the Blu-ray without its condition is enough. A condition for the whole edition
  (no prefixes) covers every copy.
- **A copy held only digitally is not asked for one:** it has no condition by schema
  (media-shelf ADR-0029), so it never matches. The same rule as the copies editor
  (`heldOnlyDigitally`) decides it.
- **A row held in nothing yet matches:** nothing says it is digital.
- It shows as a chip, counts in the panel's button and goes with Clear filters, as the other
  filters of the panel.

## Consequences

- The filter is worked out in the page (`lacksCondition` in `core/copies.ts`); the server and
  the data do not change.
