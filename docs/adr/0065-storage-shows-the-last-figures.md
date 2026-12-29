# ADR-0065: Storage shows the last figures while it measures again

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** ADR-0045 (Storage)

## Context

Storage measures the folders every time it is opened (ADR-0045): on a large collection that
takes seconds, and coming back to it, from an item's page say (ADR-0054), showed an empty page
and a spinner each time, though the figures had just been seen.

## Decision

1. **The last figures are kept while the app is open** (in memory, not stored): coming back,
   they are drawn at once, dimmed, and the note says when they were worked out and that the
   folders are being measured again (*Worked out at 20:26 in 16 ms · measuring again…*).
2. **The new figures replace them when they come**, and the note says when they were worked out.
3. **A measuring already running is joined**, not started again: leaving and coming back
   before it ends does not measure twice.
4. **If measuring again fails, the last figures stay**, the note saying so; with none, the error
   is said as before.

## Consequences

- Coming back to Storage shows its cards at once; the figures may be minutes old until the
  new ones come, and say so.
- A reload of the page, or a new start of the app, measures from nothing, as before.
