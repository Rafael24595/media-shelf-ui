# ADR-0086: People as list filters

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The Taste page links a feature to its rows (ADR-0081) with a list filter of its column. A
collection's list filters only formats, platform, genre, tags, missing items and countries, so
a link for a creator, an actor or a publisher carried a filter the list ignored: it opened the
whole collection, with nothing saying so.

The search box can look in one column, but it finds text within text ("Ann" finds "Anna").

## Decision

1. **Creator, actors and publisher are list filters**, as genre and tags are: exact values,
   repeatable in the URL (`actors=Robin Williams`), shown as a chip that takes them away.
2. **In the More filters panel**, where genre and tags are, each with its search box: the owner
   can filter by a person by hand too.
3. Only for the media types that have the column, as every list filter.

## Consequences

- The Taste page's links work for every column but the decade, which is worked out, not a
  column.
- The Actor filter lists every name of every cast: a long list, found by typing.
