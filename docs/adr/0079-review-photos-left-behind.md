# ADR-0079: Review photos left behind

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

A review photo moves to review/processed/ once no open entry mentions it (ADR-0006,
ADR-0027). With every entry of the queue closed, five photos were still in review/, for three
reasons:

- **Named after an entry, not in its column.** A photo uploaded to an entry is named after it
  (REV-0121_….jpg) and counts as its own while the entry is open; but on closing, only the
  photos of the entry's column were moved.
- **A name already in review/processed/.** The move does not overwrite, so the photo stayed,
  with a line in the log nobody reads. One was a copy of the photo there, byte for byte; one
  was another photo with the same name.
- **Nothing to close any more.** A photo whose entries were closed before, by whatever path,
  is never looked at again.

## Decision

1. **Closing an entry sweeps review/**: every photo directly in it that no open entry lists, or
   is named after, moves to review/processed/. Not only the closed entry's photos: those named
   after it, and those left behind by entries closed before, go too.
2. **The same sweep at start-up**, so that photos left behind by an earlier version, or by hand,
   settle without a change in the queue.
3. **A name already in review/processed/:**
   - **the same bytes:** the photo in review/ is a copy, and goes to the trash (ADR-0037),
     where it can be restored;
   - **other bytes:** it stays in review/. The Photos page marks it "Name clash", with why, for
     the owner to keep the right one and move the other to the trash. Nothing is renamed: the
     closed entries name it, and either file may be the one they mean.

A photo in review/ that no entry mentions at all moves as well: review photos are uploaded to
an entry, and one without any is of no open work.

## Consequences

- Review shows only the photos of open entries, and the clashes.
- A sweep reads the photo folder and the queue: on closing an entry, not on every request.
- pending/ and wishlist/ keep their own rules (their requests settle them); the sweep is only
  for review/.
