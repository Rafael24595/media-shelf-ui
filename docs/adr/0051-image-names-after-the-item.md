# ADR-0051: Images named after their item

- **Status:** Accepted
- **Date:** 2026-12-23
- **Follows:** ADR-0015 (item images), ADR-0041 (removed images), ADR-0047 (version seen)

## Context

An image uploaded to an item, or downloaded as its cover, kept the name it came with
(`MV5BNWFjNjRj…_V1_FMjpg_UX100.jpg`, `07df88cb4a5dd7b98f4c6ea4.jpg`), or a name telling where
it came from (`wikipedia.jpg`); a replaced cover became `former-cover.<ext>`, then
`former-cover-2.<ext>`. Seen in the folders, the names mixed every style, and told nothing of
the item once an image was taken out of its folder.

## Decision

- **An image the application stores is named `<id>-<n>.<ext>`:** an upload or a download,
  `MOV-0117-001.jpg`, whatever it was called. The id is written as the item's (and its
  folder's), so a search for `MOV-0117` finds its images too.
- **`n` is one past the highest the item has,** in its folder or in its trash, with three
  digits at least so the names sort as they were added. A number still in the trash is not
  given again: the image there can be restored under its own name. Numbers removed for good,
  or held by an image that became the cover, can be given again; an action on a name that now
  holds another image is refused by its version (ADR-0047).
- **A replaced cover takes the next number,** not `former-cover.<ext>`: whether it once was the
  cover is not kept, and nothing used it.
- **Unchanged:** the cover is `cover.<ext>` (the covers are found by that name, ADR-0049); a
  photo linked from the photo folder keeps its name, which tells which photo it is; a removed
  image keeps its name in the trash.
- **The images already there:** `scripts/migrations/adr_0051_image_names` renames, once, the
  images of each item that are neither its cover, nor named so, nor a linked photo (a hard
  link) other than a former cover, in the order they were modified. A linked photo that was a
  cover replaced is renamed too: `former-cover` no longer told which photo it is, and renaming
  a link changes only its name in that item, not the photo. It leaves the trash alone: it is emptied in time.
  `-n` lists the renames without making them.

## Consequences

- The name no longer says where an image came from (a web source, the file it was uploaded
  as). The image itself, and its size, are what tell its quality.
- Review requests already sent that name a renamed image keep the old name in their record,
  as after ADR-0029.
- The thumbnails are keyed by name: those of renamed images are made again, and the old ones
  removed, at the next start.
