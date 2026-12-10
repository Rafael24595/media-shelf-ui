# ADR-0030: Covers are chosen, and WebP is shown as it is

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Two behaviours of the item images (ADR-0015, ADR-0017, ADR-0019) surprised the owner:

- Uploading images to an item without a cover made the first one its cover, unasked.
- An item whose cover was WebP had no cover icon or preview in the tables: a thumbnail is
  made by reducing the image, and the standard library cannot decode WebP, so the cover was
  left out of the list of previews. Nothing said so.

A WebP decoder would be a new dependency; the browser shows WebP anyway.

## Decision

1. **An upload never chooses the cover.** The cover changes only with "Use as cover" or by
   taking one from the cover lookup.
2. **A cover that cannot be reduced is its own preview**: WebP, or a file the decoder refuses,
   is served as it is where its thumbnail would be, so the icon and the preview are there.
3. **The system says so.** Images and photos carry `thumbnail`, whether a thumbnail can be
   made of them; uploading one that cannot tells the owner that it is kept and shown as it
   is, without a thumbnail, and may load more slowly.

## Consequences

- Every cover has its icon and preview, whatever its format.
- A large WebP cover is sent whole to the preview; covers are usually small.
- No new dependency. Adding a WebP decoder later would only change which images get a
  thumbnail.
