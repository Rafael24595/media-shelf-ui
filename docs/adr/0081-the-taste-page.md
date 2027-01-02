# ADR-0081: The Taste page

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The taste profile (ADR-0078) is served by `GET /api/profile`: a long list of figures (742
features of films). To check it against what the owner knows of their own taste, and before
anything is recommended from it, it needs to be seen.

## Decision

1. **A Taste page (`/taste`)**, in the navigation bar after Summary: both are views of the
   whole collection, the first part of the bar (ADR-0067). The Summary is left as it is. One
   media type at a time (those with enough data) and a choice of column (all, genres, creators…).
   Media types without enough data are named, with what they lack.
2. **Three charts, each answering one question:**
   - **Most and least favoured:** diverging bars of the ten most and ten least liked features,
     each from the middle line, with its lift and its share of favourites. A feature of a data
     column links to its rows.
   - **Affinity map:** every feature as a dot, across by its rows on a log scale, up by its
     affinity. A dashed line at 10 rows marks where a feature is well backed, so that five
     films of one actor are seen as such beside a genre of fifty. The four strongest well-backed
     features each side are named; names are moved apart so that none covers another.
   - **By decade:** each decade's rows as a bar, the favourites in colour, with a mark where the
     owner's average share would reach. Not a second axis: one bar, two parts.
3. **Colours:** liked and less liked take the terracotta and slate media-type colours, so each
   theme has its own; themes without those colours (ADR-0070) fall back to their accent and
   their grey. The side of the middle line and the signed figures say it too, never the colour
   alone.
4. **No radar chart**: its area depends on the order of the axes, and it cannot show support.

## Consequences

- The page works the profile out when opened (milliseconds); the last one is drawn at once on
  coming back (as Storage, ADR-0065).
- The map has no table view: the diverging bars, with the same figures, are its text form.
