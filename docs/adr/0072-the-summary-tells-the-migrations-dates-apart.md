# ADR-0072: The summary tells the migration's dates apart

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** ADR-0068 (the summary over time)

## Context

The ADR-0032 migration gave every row already consumed the year it ran in, year only. The
Over time card took them as consumed that year (811 films watched in 2026), and guessed that a
year was not a count of itself when most of its dates had the year only ("by year only"). The
data's manifest now says what the migration made up (media-shelf ADR-0034).

## Decision

1. **The app reads the manifest** (`GET /api/manifest`, open to the phone and kept in its
   offline copy): its schema version and `migrated`, when well formed; the validator warns of
   a malformed one.
2. **A `consumed_on` equal to `migrated.consumed_on.value` is undated**: consumed before that
   day, when unknown. It counts in no year and no month, and is not among the latest.
3. **Each media type with anything consumed has its figure**, undated alone included, and says
   below it how many are undated (`played · 2025: — · 170 undated`); the row says once what
   undated means. A type with nothing in the two years no longer drops out of the row.
4. **Nothing is guessed any more**: the "by year only" note goes. A real date by year only
   counts in its year, as any other; without a manifest's word, every date is a date.

## Consequences

- The card says what is known: what was consumed this year, what the year before, and what
  at some time before the migration.
- A data folder migrated without `migrated` (the template, which had no rows) has no undated.
