# ADR-0017: Cover thumbnails and the preview in the tables

- **Status:** Accepted; decisions 1–3 amended by ADR-0019 (every image has a thumbnail, made ahead)
- **Date:** 2026-11-16

## Context

The owner wants to see an item's cover from the collection tables without opening it: for
now on hovering over the title, and later, on a phone, as part of the list. Covers can be
large (a TMDB "original" poster is 1–3 MB), so showing them as they are would be slow. The
standard library decodes JPEG, PNG and GIF and encodes JPEG, but cannot resize; the owner
chose not to add a dependency (`golang.org/x/image`) for that.

## Decision

1. **A thumbnail per cover**, a JPEG fitting in 360×540 (twice the size shown, for
   high-density screens), quality 80, in `images_dir/.thumbs/<id>-<version>.jpg`. It is a
   derived file: the folder can be deleted at any time and is never versioned.
2. **Reduced by hand** (`internal/thumbnail`): the cover is drawn on white (transparency) and
   each pixel of the thumbnail is the mean of the source pixels that fall in it (area
   averaging). It never enlarges. Images over 60 megapixels are refused. WebP covers cannot be
   decoded with the standard library and get no thumbnail, so no preview.
3. **Always matching the cover.** The version in the name comes from the cover's size and
   modification time. The thumbnail is made when the cover changes through the application
   (upload, chosen candidate, another image made the cover) and, on request, whenever the
   current one does not match the cover, so a cover copied in by hand is noticed too (a copy
   keeps the modification time, but not the size). Making a new one removes the old ones;
   removing the cover removes its thumbnails.
4. **API.** `/api/thumbs` answers the version of every thumbnail by id (only covers that can
   have one); `/api/thumbs/{id}?v=<version>` serves it, cached for good, since a new cover has
   a new version.
5. **The table.** Rows whose item has a thumbnail show a small picture icon after the title.
   Hovering over the title (or reaching the row's link with the keyboard) shows the
   thumbnail beside it after 300 ms, so crossing the table does not flash previews; leaving,
   scrolling, clicking or Escape hides it. The box opens only once the image has loaded, so
   nothing broken or empty is ever shown. Changing a cover in an item's drawer updates the
   icons at once.

## Consequences

- A 2000×3000 JPEG of 4.8 MB becomes a thumbnail of about 30 KB in about 0.3 s, once per
  cover; the preview is then immediate.
- WebP covers have no preview (and no icon). If that matters, `golang.org/x/image` can be
  reconsidered: it decodes WebP and has better filters, at the cost of a dependency.
- A cover that looks like an image but cannot be decoded shows the icon but no preview.
- On touch screens there is no hover; showing the thumbnails in the list itself (the phone
  case) reuses the same thumbnails and endpoints.
