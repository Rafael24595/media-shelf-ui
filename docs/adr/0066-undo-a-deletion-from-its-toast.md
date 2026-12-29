# ADR-0066: Undo a deletion from its toast

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** ADR-0037 (deleting photos), ADR-0041 (the image trash)

## Context

Removing an item's image in its form (ADR-0041), or deleting a photo (ADR-0037), moves it to a
trash, never deletes it; but getting it back meant going to the end of Photos, finding it in the
trash and restoring it. A removal by mistake, the button next to *Use as cover*, is fixed most
often right away, while the form is still open.

## Decision

1. **The toast of a deletion has an *Undo* button**, and stays 8 s instead of 3.5 s. Undo runs
   once and the toast goes; after the toast, the trash is the way back, as before.
2. **The server says where it left it**: removing an image answers the image list with
   `deleted`, its path in the image trash; deleting a photo already answered its `Trashed`.
3. **An image comes back under the name it had** (`as` in `/api/deleted-images/restore`): the
   trash gives it another when one of its name is already there (`-2`), the item never.
4. **What cannot come back is said, and stays in the trash**: the item has another cover, or an
   image of that name, by then (409); the toast tells why and where it still is.
5. **A photo comes back to its folder, not to the entries it was taken out of**, as deleting it
   already warned; the toast names them, to add it again by hand.
6. **Nothing is deferred**: the deletion happens at once, and Undo is a restore. Waiting for the
   toast to end before deleting would lose the deletion if the page is closed meanwhile, and
   tell the other pages a state that is not the server's.

7. **While a form is open, the toasts do not cover its buttons**: they are centred in the space
   left of it or, on a narrow window where it takes nearly all the width, shown above its footer.

## Consequences

- A removal by mistake is fixed with one click, without leaving the form.
- A cover removed and replaced within those 8 s cannot be undone as the cover: it stays in the
  image trash.
- Undo after leaving the form still restores the image; the tables' covers are told.
