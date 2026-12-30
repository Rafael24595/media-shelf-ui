# ADR-0067: A rule after the summary in the top bar

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** ADR-0052 (a rule before the tools)

## Context

ADR-0052 kept the summary with the collections, as it sums them up. But it sums up the tools
too (the review queue, the proposals): it is the page of the whole app, not one more
collection, and as the first of them it read as one.

## Decision

- **The same rule after the summary,** before the first collection, as before the review queue:
  in that link's margin, and a line above it in the More menu.
- The bar has three parts: the summary; what is owned or wanted (the collections and the
  wishlist); the tools that feed it.

## Consequences

- The bar is 13 more pixels wide, which may send one more link to the More menu at some widths.
