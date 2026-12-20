# ADR-0047: Image actions name the version the page saw

- **Status:** Accepted
- **Date:** 2026-12-20
- **Follows:** ADR-0015 (item images), ADR-0030 (uploads and the cover), ADR-0041 (removed images)

## Context

An item's images are named by the server, and the names change as the cover does: "Use as
cover" renames the cover in place to `former-cover.<ext>` and the chosen image to
`cover.<ext>`. The page acts on an image by its name.

The owner uploaded an image, made it the cover and removed the old one; then the cover shown
was the old one, and the new one was in the trash. The page had not listed the images again
yet (setting the cover waits for the thumbnails being made, which takes a moment on a large
photo), so the old cover still showed as `cover.jpg`. Removing it sent `DELETE cover.jpg`,
which by then was the new cover. A second tab left open does the same.

## Decision

- **Every action on an image names the version the page saw:** `?v=` with its modification
  time in milliseconds, as the images' addresses already carry. Setting a cover and removing
  an image check it, under the gallery's lock, before touching anything: when the image of
  that name is another, they are refused with **409** (`changed`) and nothing moves. Without
  `v` any image of that name is taken, as before.
- **The page runs one action at a time:** until an action ends and the images are listed again,
  the section is busy (its buttons dimmed) and ignores the others. On a 409 it says the images
  changed meanwhile and lists them again.

## Consequences

- An action on a list that has not caught up can no longer reach another image; at worst it is
  refused and the list is shown as it is.
- A rename keeps an image's modification time, so its version follows it under its new name;
  two different files with the same name and the same millisecond are not told apart, which a
  page acting on its own list does not meet.
