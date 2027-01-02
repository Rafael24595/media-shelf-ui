# ADR-0083: Taste by favourites above the average

- **Status:** Accepted
- **Date:** 2027-01-02
- **Changes:** ADR-0078 (the order of the features, algorithm version 2)

## Context

ADR-0078 sorts a media type's features by affinity: how much more often than the average a
feature is a favourite, smoothed by a prior worth 5 rows. Read against the owner's own sense
of their taste, the result was wrong:

- small perfect groups led it: an actor of five films all favourites (four of them one saga),
  a studio of three remasters of one collection;
- what the owner most has and most likes did not show: sci-fi, 80 favourites of 149 films
  (+41%), the largest part of the favourites, came below them.

A rate says how much more a feature is liked, not how much of the owner's taste it is. The
prior shrinks a small group but cannot make five rows weigh less than a hundred and fifty.

## Decision

1. **Each feature gives its favourites above the average**: `excess = f − n·p`, the favourites
   it has beyond those the base rate gives its rows (80 − 149 × 0.38 = +23.6 for sci-fi, at
   most 5 − 5 × 0.38 = +3.1 for five films). It grows with how much of the feature there is
   and with how much more it is liked, and reads plainly: "23.6 favourites more than your
   average would give".
2. **Features are sorted by it**, the most first; ties by affinity, rows, column and value.
   Affinity, rate and lift are kept, and shown beside it.
3. **The Taste page** (ADR-0081, ADR-0082) ranks and draws its bars by it; the map still shows
   affinity against rows, which tells a strong few apart from a broad many.
4. **Algorithm version 2**: the order changes, so a profile says which rules it came from.

## Consequences

- Broad genres come before names: a genre liked a little more than the average, with many
  rows, outranks a director liked much more, with few. The lift beside each bar says which is
  which.
- A saga still counts once per film for its actors and creator: a column naming the saga
  (media-shelf schema) would let a saga count once; not decided here.
- Features catalogued two ways (open-world as a genre and as a tag) give two figures, which
  may disagree: a matter of the data, for the review queue.
