# ADR-0075: The migration on the bars

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** ADR-0072 (the migration's dates apart), ADR-0074 (the bars' key)

## Context

What the ADR-0032 migration left undated is counted apart (ADR-0072), but the month bars did
not show it, nor where real dates start: an empty year before a full month read as nothing
consumed, not as nothing dated.

## Decision

1. **A Before column ahead of the months holds what it left undated**: apart from them (a
   dashed rule), grey and hatched, not in the kinds' colours, as it is no month; its bar is
   the chart's full height and cut near the top (a break), as it is far higher than any
   month, with its count below it. Pointed at as a month is, the key reads it by media type
   ("Before 29 Dec, undated: Movies 805 · 81%…"). A bar to scale would have flattened every
   month; a capped one says it is higher without measuring how much, which its count does.
2. **The migration's month says from which day it is dated**: its key reads "December 2026,
   from 29 Dec", as that month's bar holds its last days only. No line is drawn on it: the
   column already tells where the undated end.
3. **In the migration's year only** (ADR-0076), and with something undated; in data without a
   migration's word (the template) there is no column.
4. Nothing of the date is fixed in the code: it is the manifest's (media-shelf ADR-0034).

## Consequences

- The chart tells what came before real dates, and from when they are.
- The Before column never changes: what it holds will have no date.
