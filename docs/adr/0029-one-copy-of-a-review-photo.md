# ADR-0029: One copy of a review photo, and letting a photo go

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

A photo uploaded to a review entry is saved with the entry id before its name
(`REV-0047_PXL_….jpg`): it is that entry's by its name, listed in its `photo` column or not
(media-shelf ADR-0010). Two things went wrong once photos could be shared (ADR-0027):

- Uploading a picture that was already in `review/` to another entry made a second copy,
  named after that entry.
- A photo named after an entry could not leave it: removing it in the entry form only took it
  out of the column, and the name kept it there.

## Decision

1. **One copy.** An upload whose bytes are those of a photo already directly in the same folder
   is not stored: the photo there is returned instead and named in the answer's `reused`. An
   upload to an entry then adds that photo to the entry's column, shared as ADR-0027 allows.
2. **Letting a photo go.** Saving an entry whose photo list drops a photo named after it sends
   that name in `unbind`. The server renames the photo without the entry id
   (`REV-0047_box.jpg` becomes `box.jpg`, or `box-2.jpg` when the name is taken) and writes
   the new name in every entry that lists it. If no entry lists it, it goes back to the photos
   not assigned; nothing is deleted. A photo the column still lists is not renamed.
3. The interface says what happened: that an uploaded picture was already there, and where a
   photo that was let go is now.

## Consequences

- The same picture is stored once, whatever entry it was uploaded from.
- Removing a photo in the entry form always takes it away from the entry.
- Renaming touches the review queue's file: the entries listing the photo change in the same
  request; if one cannot be written, the server logs it and that entry lists a missing photo
  until it is fixed by hand.
- Review requests already sent keep the old name in their record.
