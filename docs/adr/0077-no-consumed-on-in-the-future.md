# ADR-0077: No consumed_on in the future

- **Status:** Accepted
- **Date:** 2027-01-02
- **Amends:** ADR-0063 (the dates in the form)

## Context

The form's calendar offered any day for when an item was consumed, and a date typed went to
the server as it was; a day not yet come cannot be when it was consumed (media-shelf
ADR-0035).

## Decision

1. **The calendar stops at today**: its `max` is today's date as it opens (the page may have been
   open since yesterday), and it opens on today when the field holds none or a later one.
2. **A date typed after today is said at once** below the field ("Not a day yet…"), to its
   own precision (core/dates.ts: this year or month is not, the next is), and the field is
   marked invalid.
3. **The form does not save it**: nothing is sent, and the focus goes to the field, which says
   why. Here the form stops instead of warning, unlike an incomplete date (ADR-0063): a
   future date is never a date not yet known, always a mistake.
4. **The validator warns** of one already in the data (media-shelf ADR-0035), as of its other
   checks of `consumed_on`; today is the server's local date.

## Consequences

- A future date can only reach the data by hand, and is then warned of.
