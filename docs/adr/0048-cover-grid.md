# ADR-0048: A grid of covers as another way to show a collection

- **Status:** Accepted
- **Date:** 2026-12-20
- **Follows:** ADR-0005 (list URLs), ADR-0017 (cover thumbnails), ADR-0039 (cover sizes), ADR-0040 (favourites)

## Context

A collection is a table of rows. To look over the covers (to review them, or just to browse)
each one had to be opened. The thumbnails of every cover already exist (ADR-0017).

## Decision

- **List / Covers**, a two-button control in a collection's toolbar (an icon each, named by
  its tooltip and for screen readers), draws the same list as a
  table or as a grid of covers. It is part of the list's state: `?view=covers` in the
  address (the table needs nothing), so it can be linked and Back follows it; Clear filters
  keeps it, as it keeps the order and the page size. Without `view=` in the address a
  collection is shown as it was last time, kept per collection in the browser.
- **The grid** has as many 150 px columns as fit, each a cover at 2:3 (its thumbnail, loaded
  as it comes into view), the title on one line and the year. A favourite has its star on the
  cover; a cover under the low-resolution size has a "Low res" mark, from the same rule as the
  Cover filter, for reviewing them. Without a cover the box shows what the item is: the
  outlines the phone's lists already used move to `media-outline.css`, shared by both.
- **The same list:** filters, search, order and pages apply as to the table. A click on a cover
  opens its drawer, as a click on a row does (with Ctrl or the middle button, a new tab); the
  open item's cover is marked.
- **Not in the grid, for now:** selecting items for the bulk actions, and toggling a favourite.
  They stay in the table.

## Consequences

- No server change: the grid uses the thumbnails and the covers' list the table already loads.
- A page of the grid loads up to a page's worth of thumbnails (100 by default), as they come
  into view.
