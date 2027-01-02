# ADR-0088: The Summary's year in the address

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The Over time card of the Summary goes by calendar year, with a ‹ year › picker (ADR-0076), on
the computer and on the phone (ADR-0069). The year chosen lived only in the page: reloading
it, or going back to it from a title the card links to, showed the current year again.

## Decision

1. **The address says the year shown**: `/?year=2026` on the computer, `/summary?year=2026` on
   the phone. The current year is left out; a year the card may not show (before the
   migration's, after today's, or not a year) is ignored, and the card shows the current one.
2. **The picker changes the address in place**, as the lists' filters do (ADR-0005, ADR-0087):
   Back leaves the Summary.

## Consequences

- Going to a title from 2026 and back finds 2026 again.
- An address with a year the card may not show keeps it while the card shows the current year,
  as a list keeps a filter value no row has.
