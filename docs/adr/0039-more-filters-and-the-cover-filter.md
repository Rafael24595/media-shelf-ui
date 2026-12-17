# ADR-0039: More filters in a panel, and a filter by cover

- **Status:** Accepted
- **Date:** 2026-12-17
- **Amends:** ADR-0005 (the list's state in the URL), ADR-0017 (cover icon and preview)

## Context

The toolbar of a collection holds every filter side by side: the search and where it looks,
Watched, Reviewed, a multi-select per list column (format or platform, genre, tag, missing,
country), Incomplete and In the queue. It fills a whole line already, and the owner wants more
filters: one for items without a cover, and one for covers of low resolution, which he will
replace one day with scans of his own copies, worst first.

The server knows which items have a cover only through their thumbnails (`/api/thumbs`), and
WebP covers have none (ADR-0017), so they show no cover icon either. Nothing reads the size of
a cover.

## Decision

### 1. The common filters stay in the toolbar; the rest go to a panel

- The toolbar keeps the search, where it looks, Watched (or Read…), Reviewed and the format
  or platform: what is used day to day (Reviewed to go through the rows still to check).
- **More filters** opens a panel under its button, not a modal dialog: the table stays visible
  and changes as filters are set. It holds the genre, tag, missing and country filters,
  Incomplete, In the queue and Cover, as label and control rows. The button shows how many of
  its filters are in use; clicking outside the panel or Escape closes it.
- The chips under the toolbar keep naming every filter in use, wherever it is set, so a filter
  hidden in the panel is never forgotten.
- Filters added later go to the panel unless they are used to find things day to day.

### 2. A filter by cover

- **Cover:** any (no filter), **missing** (no cover), **low resolution**, or **good**. In the
  URL: `cover=missing|low|good`.
- **Low resolution** is a cover whose longer side is under `low_cover_pixels` (configuration,
  optional; 1000 by default): a scan of a DVD cover at 300 dpi is over 2000 px, the covers found
  in Wikipedia are 200–300 px wide.
- The cover's size (width × height) is in the tooltip of the cover icon and under the picture
  of the cover preview. The table gets no column for it: the owner judged it not worth its
  room, which favourites will need too. Neither is the list sorted by it.
- Known limit: pixels are what is measured. A small picture enlarged is as poor as before and
  passes; telling that apart is not worth its complexity.

### 3. Every cover is listed, with its size

`GET /api/covers` answers the threshold and every cover by id: its file name, width and
height. The size is read from the file's header, not by decoding the image: the standard
library for JPEG, PNG and GIF, and a reader of the RIFF header for WebP (VP8, VP8L and VP8X),
which the standard library does not decode; no dependency is added. Sizes are kept in memory by
file, size and modification time, so a cover changed by hand is read again.

The cover icon of the table follows this list instead of the thumbnails', so WebP covers show
it too; the preview still needs a thumbnail.

## Consequences

- The toolbar fits in one line again, and new filters do not lengthen it.
- A filter set in the panel is visible only as its chip until the panel is opened.
- Finding the covers to replace is one filter away; which of them is worst is read in the
  tooltip or the preview, not by sorting.
- One more request on opening a collection (the covers' list, a few tens of kilobytes),
  loaded once and again when a cover changes, as the thumbnails' list is.
