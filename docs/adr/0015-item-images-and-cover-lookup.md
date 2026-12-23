# ADR-0015: Item images and cover lookup

- **Status:** Accepted; decision 5 amended by ADR-0016 (configurable, opt-in sources); decision 3 by ADR-0051
  (a replaced cover takes the item's next image name)
- **Date:** 2026-11-16

## Context

The owner wants each item to have a cover and related images (such as the photo that
identified it), uploaded over time, and help finding covers until the owned copies are
scanned. Photos (ADR-0006) are a workflow folder: they are not linked to items once
processed. The images are kept on the owner's computer for now; where they will be stored
later (git, a cloud service) is undecided, so nothing may depend on that. No image may ever
show as broken.

## Decision

1. **One folder per item id** under an optional `images_dir` (configuration): `<id>/`, with
   the cover named `cover.<ext>` and the related images under any other name. No column in
   the data refers to them, so the schema does not change and renaming a file breaks
   nothing. Without `images_dir`, the interface shows no images at all. The folder is
   created on start when its parent exists (a missing parent is taken as a typo).
   Suggested place: `media-shelf-data/.images/`, ignored by git.
2. **Nothing broken:** the server lists and serves only files whose *content* is a supported
   image (`internal/imagefile`, shared with the photo folder), and only for rows that exist.
   The page draws only what the server lists, removes an image that still fails to load,
   and draws no empty placeholder when there are none.
3. **Changes never delete:** choosing another cover renames the old one to
   `former-cover.<ext>`; removing an image moves it to `images_dir/.deleted/<id>/`.
4. **The identifying photo:** `add_row` and `update_row` operations of a proposal may list
   `photos` (media-shelf `docs/review-requests.md`). Once applied, those photos are added to
   the row's images as a **hard link** (no extra space; the photo can still move to
   `processed/`), or a copy when the folders are on different disks. A shelf photo listed by
   twenty rows takes no more space.
5. **Cover lookup without keys** (`internal/covers`), only when the owner asks:
   - books: Open Library search (by ISBN when there is one, otherwise title and author),
     covers by cover id (the ISBN cover endpoint is rate-limited);
   - movies, series and video games: the lead image of the English Wikipedia's matching
     articles (`pilicense=any`: posters are not free images; the Spanish Wikipedia does not
     host them), searched by original title, year and kind, then by edition title.

   The page shows the candidates through `/api/covers/preview`, so it only loads images
   from its own server; nothing is saved until the owner picks one, and then the server
   downloads only that one. Only `https` images of the sources' hosts are fetched, so the
   server cannot be used to reach anything else. Requests carry a `User-Agent`, as
   Wikimedia asks.

## Consequences

- Images are independent of the data and of the sync (ADR-0014 publishes only `data/`).
  Moving them to another store later changes `images_dir` or adds a sync of its own.
- The server reaches the internet for the first time, and only on the owner's click.
- Candidates are few: usually one per Wikipedia article, of the original release and not
  of the owned edition, at a modest resolution. A source with several candidates per title
  (TMDB) needs a key; it can be added as another source without changing the rest (done in
  ADR-0016).
- The sources' answers were written against their documented formats and tested with fake
  servers; the first real use is the check that they still answer that way.
- The proposal view does not show an operation's `photos` yet; they appear in the item once
  applied.
