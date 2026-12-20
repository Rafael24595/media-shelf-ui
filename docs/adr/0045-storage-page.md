# ADR-0045: Storage page

- **Status:** Accepted
- **Date:** 2026-12-19
- **Follows:** ADR-0012 (templates), ADR-0015 (item images), ADR-0037 (photo trash), ADR-0039 (cover sizes), ADR-0041 (image trash), ADR-0044 (No condition filter)

## Context

Nothing showed what the collection takes on disk (the data files, the item images, the
photos, the thumbnail caches, the trash).

## Decision

- **A page of its own, `/storage`, reached from the settings menu** (beside the theme and the
  phone's access), not a section of Summary nor a tab of the bar: Summary is already full,
  and these figures are mostly for whoever looks after the installation, not for everyday
  use of the collection. Its cards:
  - **Data files:** every file of the data folder, with its size and, for CSV files, its rows.
  - **Item images:** what they take of their own, with their thumbnails, as the total; each
    media type's line is its own space and the items that have images, and the lines add up
    to the total. An image that is the same file as a photo (a hard link, `images.Gallery.Link`)
    takes no space of its own: it is left out of its type's line (whose tooltip tells how many
    and how much) and of the total, and shown on a line of its own, "Shared with photos, not
    counted", as it is counted under Photos.
  - **Largest images:** the five largest, each a link to its item.
  - **Photos:** each folder with files, hidden ones left out, and their thumbnails.
  - **Can be freed:** the photo trash and the image trash, emptied on Photos.
- **Thumbnails are shown, not offered to free nor to clear:** they are made again by
  themselves (at start-up, after an upload, whenever a list shows images without one), so
  clearing them would give the space back only until the next list, after minutes of work
  remaking them; those of images gone or changed are already removed as the caches are
  refreshed. A damaged cache can still be cleared by deleting its `.thumbs` folder by hand.
- **The rows that still lack something are not counted here, nor on Summary:** the filters
  already find them (No condition, ADR-0044; Cover, ADR-0039), and Summary's cards are kept
  simple, easy to read at a glance.
- **Measured when asked, never stored:** `GET /api/stats` walks the folders every time the
  page is opened, so the figures are never stale; never in the first load. The page says
  "Measuring the folders…" meanwhile, then when and how quickly they were worked out.
- **Read only:** the cards link to where something can be done (Photos for the trash, the
  lists); they do not delete anything themselves.

## Consequences

- Opening Storage walks the images and photo folders once. On a large collection on a slow
  disk that may take seconds; the page says how long. If it proves slow, a cache can come
  later.
- A hard link is told by comparing each image with the photos of the same name
  (`os.SameFile`); an image linked and then renamed counts as its own space.
