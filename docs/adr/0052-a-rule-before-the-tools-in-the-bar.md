# ADR-0052: A rule before the tools in the top bar

- **Status:** Accepted
- **Date:** 2026-12-23
- **Follows:** ADR-0025 (the bar's More menu)

## Context

The top bar lists, alike, what the owner has or wants (the summary, the collections, the
wishlist) and the tools that feed it (the review queue, the photos, the proposals). Seen as one
row, nothing told them apart.

## Decision

- **A thin vertical rule** between the wishlist and the review queue, in the colour of the
  page's lines. It sits in the margin before the review queue, so it is not part of that
  link's hover or highlight, and the themes need nothing of their own.
- **In the More menu,** the same parting is a line above the review queue, unless it is the
  menu's first link.
- **The summary stays first,** with the collections: it sums them up.
- **Fitting the bar** counts that margin as part of the review queue's width (ADR-0025).

## Consequences

- The bar is 13 pixels wider, which may send one more link to the More menu at some widths.
