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
- **The grid** has as many 150 px columns as fit, each a 2:3 box with the cover (its thumbnail,
  loaded as it comes into view, filling the box), the title on one line and the year. Covers
  of other shapes (a DS case is nearly square) are cut to the box for now: showing them whole
  left the grid uneven; to be taken up again. Without a cover the box shows what the item is:
  the outlines the phone's lists already used move to `media-outline.css`, shared by both.
- **Marks in the corners of the cover:** top right, the star of a favourite (see below); bottom left,
  "Low res" for a cover under the low-resolution size (the same rule as the Cover filter, for
  reviewing them); bottom right, a warning mark for an item missing something, what is missing
  as its tooltip, as the table's "incomplete" chip says.
- **The same list:** filters, search, order and pages apply as to the table. A click on a cover
  opens its drawer, as a click on a row does (with Ctrl or the middle button, a new tab); the
  open item's cover is marked.
- **The star marks a favourite there and then,** as the table's does: ★ on a favourite, ☆ on
  the others while hovering over the card. It is a button beside the card's link, not in it.
- **The form shows the images in the same box:** its images and the covers found are 2:3 and
  cropped as in the grid, so a cover looks there as it will in the grid.
- **Not in the grid, for now:** selecting items for the bulk actions; it stays in the table.

## Consequences

- No server change: the grid uses the thumbnails and the covers' list the table already loads.
- A page of the grid loads up to a page's worth of thumbnails (100 by default), as they come
  into view.
