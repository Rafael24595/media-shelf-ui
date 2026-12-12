# ADR-0007: Photo uploads, photo picker and photos view

- **Status:** Accepted; photos can be deleted, to a trash, since ADR-0037
- **Date:** 2026-11-10

## Context

After ADR-0006 photos could be seen but not added from the interface: choosing the photos
of an entry meant recognising camera file names (`PXL_20261110_123754895.jpg`), and new
photos had to be copied by hand into the right folder of `.source/` with the right name
(`REV-0003_…` to bind them to an entry).

## Decision

1. **Upload endpoint** `POST /api/photos?folder=pending|review[&entry=REV-NNNN]`, multipart
   field `files` (several per request):
   - only `pending/` and `review/` accept uploads; `entry` requires `review/` and an existing
     entry id, and prefixes the names with it, so the photos are bound to that entry
     (media-shelf ADR-0010);
   - the content is checked, not the extension (JPEG, PNG, WebP or GIF), and gets the
     extension of its real type; at most 25 MB per photo;
   - names are made safe (letters, digits, `.`, `_`, `-`; no folders) and never overwrite:
     a name already used anywhere under `photos_dir` gets `-2`, `-3`…, because photos are
     looked up by name;
   - files are written to a temporary file and renamed, so a failed upload leaves nothing;
   - each file is accepted or rejected on its own (`skipped` with the reason).
2. **Cross-site protection.** The request must carry `X-Media-Shelf: upload`. The other
   writes are already protected because they need `If-Match` and a JSON body, which a page
   from another site cannot send without a CORS preflight this server never grants; a plain
   multipart form could, so uploads require a custom header too.
3. **Photo picker** in the review-entry form, replacing the list of names: the chosen photos
   as thumbnails (click to view, × to remove), a grid per folder (*Revisión*, *Pendientes*,
   *Catalogadas*, *Revisión cerrada*) to tick more, each with a button to view it full screen,
   and *Subir fotos…* / drag and drop (uploaded to `review/`, bound to the entry being edited,
   and chosen at once).
4. **Upload from a queue card** (button or dropping files on the card): the photos go to
   `review/` bound to that entry and appear on it as new (ADR-0006).
5. **Photos view** at `/photos` (new path, see ADR-0005), also in the navigation bar with
   the number of photos waiting to be cataloged, and a card in the summary: photos in
   `pending/` with upload (button or drop), and the other folders read-only. The interface
   only stores these photos; cataloging them is Claude's work in media-shelf.
6. **Out of scope: uploading from the phone.** The server only listens on `127.0.0.1`.
   Opening it to the local network (to upload straight from the phone) means anyone on the
   network could read and change the data, so it needs authentication and its own ADR.

## Consequences

- Photos can be added and chosen without knowing folder or naming conventions.
- The interface now writes new files in `pending/` and `review/` (and still moves them per
  ADR-0006); it never overwrites or deletes photos.
- Photos stay outside git (`.source/` is ignored): uploading through the interface does not
  back them up.
