# ADR-0032: The item form goes in sections

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The item form listed every column of the schema in one block, in the order of the CSV, below
a framed box with the images. With fourteen or more fields it was hard to find one, and
fields about different things sat side by side: the title next to the synopsis, the
condition of the copy among the rating and the tags. The condition and the missing items
will also grow (one per copy of an edition), and need room of their own at the end.

## Decision

1. **The form is split in sections, each with a heading across the whole width**:
   - **Images**: the cover and the other images, with the upload button in the heading.
     It is no longer a framed box.
   - **Edition**: the id, the titles, the formats, the platform, the ISBN and the publisher:
     the edition in hand.
   - **Content**: what the work is (synopsis, genres, creator, release date, countries,
     actors…). It takes **every column not named in another section**, so a new column of
     the schema shows up in the form without a change here.
   - **Personal**: consumed, rating, tags, notes and reviewed.
   - **Copy**: the condition and the missing items, last.
2. Inside a section the columns keep the schema's order. A section without columns for the
   media type is not shown.
3. The sections live in `core/item.ts` (`formSections`), apart from the drawing, and are
   tested there.

## Consequences

- The form reads in groups, and the state of the copy has its own place at the end.
- The order of the fields in the form no longer follows the CSV exactly.
- The list of columns per section is code: a new column meant for Edition, Personal or Copy
  has to be added to it, or it lands in Content.
