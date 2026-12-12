# ADR-0037: Deleting photos, to a trash

- **Status:** Accepted
- **Date:** 2026-12-12
- **Amends:** ADR-0007 (the interface never deleted photos)

## Context

Photos only pile up: a blurred shot, the same shelf twice, a photo sent to the wrong place stay
in `.source/` for good, since the interface never deletes them (ADR-0007) and the owner has to
go to the folder to do it. `.source/` is not in git, so a photo deleted there has no copy to
come back from. A photo can also be in use: an entry lists it in its `photo` column, and a
request lists it among its photos or in an operation of its proposal.

## Decision

1. **Photos deletes, on the computer only.** Every photo of Photos has a button to move it to
   the trash, on its thumbnail and in its full-screen view. The phone does not delete
   (ADR-0035): the routes are closed to it.
2. **To a trash, not off the disk.** A deleted photo moves to `.source/.trash/`, under the
   folder it was in (`.trash/review/processed/box.jpg`). The folder is hidden, so nothing else
   sees what it holds: listing, finding by name, the duplicate check of uploads (ADR-0029),
   the photos of an entry, the phone. A name already in the trash gets `~2`, `~3`… there, and
   keeps its own to go back with.
3. **What uses it, asked first** (`GET /api/photos/{name}/uses`):
   - the **entries** whose `photo` column lists it lose it when it is deleted, whatever their
     status. The owner is told which before agreeing, and the queue's version is checked, so
     the entries changed are the ones shown;
   - an **undecided request** (pending, in progress, or with a proposal to decide) still
     needs it: the photo cannot be deleted until the request is decided, rejected or deleted;
   - a **decided request** keeps its name, as its history.
   A photo named after an entry in `review/` (`REV-0003_back.jpg`) is that entry's by its name
   only: it leaves the entry with it.
4. **The trash is at the end of Photos**: each photo with the folder it came from, to
   **restore** (back to its folder, with its name; refused while another photo has that name)
   or **delete for good**, and **Empty the trash** for all of them, each after a confirmation.
   A photo restored is not put back in the entries it was taken out of: the owner adds it again
   where it still belongs. The trash's heading says how many photos it holds and how much they
   take; `/photos#trash` opens Photos with the trash open.
5. The trash's thumbnails are kept apart from the others (`trash/…`), and go with the photos.

## Consequences

- Photos taken by mistake can be cleaned up from the interface, with a way back until the
  trash is emptied.
- The trash takes disk space until it is emptied; nothing empties it on its own.
- Deleting changes the review queue: the change shows in the sync like any other edit.
- The photo layout of media-shelf (its ADR-0010) is not changed: hidden folders are not part
  of it, as `.thumbs/` is not.
