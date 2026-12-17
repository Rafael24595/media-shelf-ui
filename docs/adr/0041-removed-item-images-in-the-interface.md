# ADR-0041: Removed item images in the interface

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** ADR-0030 (an item's images), ADR-0037 (the photos' trash)

## Context

Removing an image from an item moves it to `images_dir/.deleted/<id>/`, never deleting it.
Nothing in the interface shows that folder: the images there take room until the owner goes
to the folder by hand. The photos deleted from the interface have their trash at the end of
Photos (ADR-0037), with restore and delete for good.

## Decision

- **Photos shows the removed item images** in a section of their own after the photos' trash,
  the **Image trash**, only while there are some: each with its thumbnail, its name and the
  item it was removed from (a link to it), to **restore** or **delete for good**, and **Empty
  the trash** for all of them. The photos' one is named **Photo trash**, so the two read as a
  pair. They stay apart from the photos' trash: they are another folder
  (`images_dir`, not the photos'), and give back to an item, not to a folder.
- **Restoring** puts the image back among its item's images with its name, as the cover if it
  was one. It is refused (409) when the item has an image of that name again, or a cover when
  it is one: an item has one cover, and the owner chooses which.
- The API: `GET /api/deleted-images`, `GET /api/deleted-images/image` and `…/thumb`
  (`?path=<id>/<name>`), `POST /api/deleted-images/restore`, `DELETE /api/deleted-images`
  (one with `?path=`, all without). The computer's only, as the photos' trash.
- An item's folder of removed images goes once it is empty.

## Consequences

- The room taken by removed images can be given back from the interface.
- A restored cover shows again in the lists at once (the covers' lists are read again).
- An image removed twice with the same name keeps the numbered name Remove gave it
  (`front-2.jpg`) when restored.
