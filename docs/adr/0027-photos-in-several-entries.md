# ADR-0027: A photo in several review entries

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

A photo taken for the review queue often shows more than one doubtful item: a shelf, a
stack of boxes. The data already allows it: an entry's `photo` column lists names, several
entries can list the same one, and closing an entry archives a photo only when no open entry
mentions it (ADR-0006). The interface did not help: once a photo was assigned to an entry it
left the panel of unassigned photos, and giving it to another entry meant editing that entry
and finding the photo among every photo of `review/`. Nothing said that a photo was shared.

## Decision

1. **From the photo.** The full-screen view of a review photo, opened from an entry or from
   the unassigned panel, offers **Add to entry…**: a search over the open entries that do not
   have it (id, media type, description, question, location), keyboard included (type, ↓/↑,
   Enter, Esc). Choosing one saves the photo in that entry's column at once (with its fresh
   photos, as saving its form would) and says so; a conflict is handled as any other edit.
2. **Where else it is.** A thumbnail carries a mark when other open entries have the photo:
   `+REV-0047`, or `+2` for several; the full-screen view lists them, **Also in**, each a link
   to the entry.
3. **From the entry.** The photo picker of the entry form has a first tab, **In other
   entries**, with the photos of the other open entries and the ids of those entries.
4. **Archiving keeps shared photos.** Closing an entry moves a photo to `review/processed/`
   only when no open entry lists it **or is named after it** (`REV-0004_box.jpg`, uploaded to
   REV-0004 and not in its column until REV-0004 is saved); before this, a photo shared from
   its own entry could be archived while that entry was still open.
5. The tools in the full-screen view are given by the page (`LightboxTools`): the viewer
   stays generic, and other pages show photos without them.

## Consequences

- One photo can answer several entries without uploading or copying it again.
- The data format does not change: still names in the `photo` column.
- A region of the photo per entry (which spine is which) is not recorded; the description
  says it, and a reviewer request can look at the whole photo.
