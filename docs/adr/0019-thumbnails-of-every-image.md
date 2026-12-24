# ADR-0019: Thumbnails of every photo and image, made ahead

- **Status:** Accepted
- **Date:** 2026-12-06

## Context

ADR-0017 gave each item's cover a thumbnail for the preview in the tables. Every other
picture was shown as it is: the photo grids (Fotos, Propuestas, the photo picker of the review
queue, the photos of an entry) and the images in an item's drawer loaded the original files.
These are phone photos of 3–5 MB and 12 megapixels each; the owner's photo folder alone was
about 100 MB. The browser downloaded and decoded each one to draw a cell of 96–150 pixels, so
the grids were slow, and became slower with every photo added.

Thumbnails were also made only when first asked for, one at a time behind a single lock, so
even the covers' first preview waited, and a page asking for many would have waited for all
of them in turn.

Photos and images arrive in three ways: uploaded through the interface, copied into their
folder by hand, or changed in place (a file replaced by another of the same name).

## Decision

1. **Every photo and every item image has a thumbnail**: a JPEG fitting in 540×540, quality
   80, never enlarged. For a 2:3 cover this is the 360×540 of ADR-0017; a 4:3 photo becomes
   540×405, which covers the largest grid cell twice over (high-density screens). About
   15–25 KB instead of 3–5 MB.
2. **One cache for both** (`internal/thumbs`), in a `.thumbs/` folder inside each root, named
   `<key>-<version>.jpg`. The key is the image's name relative to what owns it: the file name
   for a photo (names are unique under the photo folder, so a photo moved from `review/` to
   `review/processed/` keeps its thumbnail) and `<id>/<name>` for an item's image. The
   version comes from the file's size and modification time, as in ADR-0017, so a file
   changed by hand gets a new thumbnail. It is a derived folder: it can be deleted at any
   time, and both roots are already outside version control in the data repository.
3. **Made ahead, in the background.** At start-up every missing or stale thumbnail is queued
   (the photos and images copied by hand while the program was stopped); after an upload,
   a cover change or a removal, those of the item or of the photo folder are; and listing
   the photos or an item's images queues those that are missing, which is how a file copied
   by hand while the program runs is noticed. There is no watching of the folders: that
   needs a dependency (`fsnotify`) or polling, and the listing already covers it. Refreshing
   also removes the thumbnails of files that are gone or changed, and the old ADR-0017 ones.
4. **Made on request too**, when one is asked for before the background got to it. At most
   two are made at once, the background one included: each needs the whole image in memory
   (about 75 MB for a 12-megapixel photo). Two requests for the same thumbnail wait for one
   making. An image that cannot be reduced is remembered (by version), so it is not decoded
   again on every request.
5. **The EXIF orientation is applied** (`internal/thumbnail/orientation.go`, a reader of that
   one tag written for this). Cameras and phones may store a photo as the sensor read it and
   say how to turn it; browsers apply it to the original, Go's decoder does not, so without
   this a thumbnail could show turned compared with its photo. The image is reduced first
   and turned after, which is cheaper.
6. **API.** `GET /api/photos/{name}/thumb` and `GET /api/items/{media}/{id}/images/{name}/thumb`
   serve the thumbnail, or the original when it cannot be made (WebP, a damaged file), so the
   page needs no special case. The page asks with `?v=<modification time>` like for the
   originals, so a changed file gets a new address. `/api/thumbs` and `/api/thumbs/{id}`
   (the covers' preview, ADR-0017) stay as they were, on the same cache.
7. **The interface** shows thumbnails in every grid. The full-screen viewer shows the
   thumbnail at once and replaces it with the original once it has loaded and been decoded
   aside, saying meanwhile that it is loading; a zoom made meanwhile keeps its point; moving
   to another picture stops loading the previous one. A picture already shown in this visit
   (the last 300) shows at once, without its thumbnail first: the browser has kept its file,
   and the swap would only make it jump. The thumbnail is fitted to fill the screen and the
   original at its own size at most; the original is fitted so only once it is in place, or
   the thumbnail would shrink to its own small size for a moment in between.

## Consequences

- The photo grids load about 200 KB instead of tens of megabytes; the first view after
  start-up may still meet a thumbnail being made (about 0.3 s each) while the background
  catches up.
- Start-up after many photos were added by hand takes a few seconds of background work and
  logs how many thumbnails are being made; the program is usable meanwhile.
- The viewer still loads the original for the full-screen view and zoom: that is the point
  of opening it. A second, larger size for the viewer was considered and left out: it would
  be another cache to keep, and zoom needs the original anyway.
- Nothing waits for a restart: a file copied or changed by hand while the program runs gets
  its thumbnail when the page next lists its folder or item, which it must do to show the
  file at all, or on request if it is shown first (its version is checked every time). A
  file deleted by hand leaves an orphan thumbnail (about 20 KB, never shown) until that next
  listing. The page does not poll the photo list, so a file copied while it is open shows
  after reloading; polling would be a separate change.
- WebP images still have no thumbnail (they are served as they are): `golang.org/x/image`
  remains the way to change that, at the cost of a dependency.
- `.thumbs/` grows with the photos (about 20 KB each) and is pruned as they go.
