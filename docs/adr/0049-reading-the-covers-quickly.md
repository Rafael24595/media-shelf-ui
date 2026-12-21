# ADR-0049: Reading the covers quickly, and saying so while they come

- **Status:** Accepted
- **Date:** 2026-12-21
- **Follows:** ADR-0017 (cover thumbnails), ADR-0039 (cover sizes), ADR-0048 (cover grid)

## Context

After the app starts, a collection's covers took a long while to show: the cover icons, the
grid's pictures and the Cover filter all wait for the list of covers (`/api/thumbs`, and
`/api/covers` for their sizes). Meanwhile the grid showed every item as having no cover, and a
cover filter seemed not to apply, with nothing saying that something was still loading.

Listing the covers opened every candidate file to check its content (up to five names per
item), and both lists did it: some two thousand file opens for a thousand items, slow on
Windows, where each opening may be scanned.

## Decision

- **The covers are listed by name:** one read of each item's folder, `cover.<ext>` as a file,
  `.jpg` first as before; no file is opened. The gallery stores only files whose content it
  checked to be an image (`imagefile.Write`); a file named so by hand that is not one shows as a
  cover whose thumbnail and size cannot be read, as a damaged image would.
- **The sizes** are still read from each cover's header the first time after a start (they are
  then kept while the file does not change): the Cover filter and the low-resolution mark need
  them.
- **Feedback while they come:** beside a collection's count, "Loading the covers…" with a
  spinner, until the thumbnails' list is in and, when a cover filter or the grid needs them,
  the sizes too. In the grid, a box whose cover is not known yet shows what the item is (the
  outline it shows without a cover) and breathes until the covers arrive; with a cover filter
  the table says "Loading the covers…".

## Consequences

- The thumbnails' list costs one folder read per item; the sizes, one header read per cover
  once per start.
- If the sizes still prove slow to read after a start, they can be kept on disk between starts.
