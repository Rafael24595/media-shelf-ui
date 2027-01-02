# ADR-0087: The Taste page's address

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The Taste page (ADR-0081, ADR-0082) shows one media type and one column at a time, chosen by
its buttons. The choice lived only in the page: reloading it, or coming back to it by a link,
showed the default again.

## Decision

1. **The address says what is shown**: `/taste?media=video_game&column=platform` on the
   computer, `/summary/taste?…` on the phone. What is left out takes the default (the first
   media type with enough data; all the columns); a value the page has not is ignored.
2. **A choice changes the address in place**, as the lists' filters do (ADR-0005): Back leaves
   the page, instead of stepping back through every button pressed.
3. **Choosing a media type without the column shown** (actors, for games) goes back to all the
   columns, in the address too.

## Consequences

- Reloading keeps what was shown, and an address opens the page on it.
- Without an address, the page shows the last choice while the app is open, as before.
