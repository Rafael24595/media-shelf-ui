# ADR-0080: Deleting one of two photos of a name

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Photos are named, not placed: the queue and the requests list names, and the server finds a
photo by its name (ADR-0006). Two photos may still share a name in two folders: ADR-0079 keeps
a review photo in review/ when review/processed/ has another of its name, and asks the owner
to delete the wrong one. Deleting it (ADR-0037) then went wrong:

- the server trashed the first photo of that name, the one in review/, whichever the owner
  had clicked;
- it took the name out of every entry listing it, though a photo of that name was still
  there, the one those entries may mean.

## Decision

1. **Deleting names the folder**: the Photos page sends the folder of the photo clicked
   (`?folder=`), and the server trashes that one. Without a folder, the first of that name, as
   before.
2. **When another photo keeps the name, the entries keep it too**: `uses` says `namesake`, and
   deleting takes the name out of no entry, asking no queue version.
3. **The one left is swept** (ADR-0079): with no clash any more, it moves to review/processed/
   when no open entry mentions it.
4. **The question says so**: it names the folder, says that the other photo and the entries
   stay, and that the photo can be restored once the other is gone (the trash gives a photo
   back only to a free name, ADR-0037).

## Consequences

- The badge of ADR-0079 can be acted on from either section.
- Restoring the deleted one while the other is there is refused, as for any taken name.
