# ADR-0069: The summary on the phone

- **Status:** Accepted
- **Date:** 2026-12-30
- **Follows:** ADR-0035 (what the phone reads), ADR-0068 (the summary over time)

## Context

The figures of the summary were only on the computer. The phone already loads, and keeps in
its copy (ADR-0058), everything they are worked out from: the collections, the queue, the
wishlist, the photos and the requests; and the figures are worked out apart from how they are
drawn (core/summary.ts, core/timeline.ts).

## Decision

1. **A Summary tab** on the phone (`/summary`), after Look up: the computer's cards in one
   column and in its order (each collection, Over time, proposals, review queue, wishlist,
   missing pieces, genres, photos).
2. **The same figures**: the page calls what the computer's does; only its markup and styles
   are the phone's. The wording of Over time's figures, the bars' heights and the note of
   dates by year only are in core/timeline.ts, for both.
3. **A link where the phone can open it**: a collection's list; its consumed, as its list
   sorted by when consumed, newest first; a record; the queue by reason; the wishlist; the
   photos; the proposals. The phone's list does not filter by consumed, reviewed,
   incomplete, a format, a genre or a missing piece: those stay numbers. Filters on the
   phone's list, if wanted, are a step of their own.
4. **Offline too**: `/summary` is one of the page's addresses, which the copy answers, and its
   figures come from the data it keeps.

## Consequences

- The phone's tab bar has four tabs.
- A card added to the computer's summary is not on the phone until its markup is added there.
