# ADR-0056: The printed title, and the form's Item section

- **Status:** Accepted
- **Date:** 2026-12-25
- **Follows:** media-shelf ADR-0031 (`edition_title` renamed `printed_title`), ADR-0055

## Context

media-shelf ADR-0031 renames the column `edition_title` to `printed_title`: since ADR-0030 it
holds the title printed on each copy, not an edition's. The form used "Edition" for three
things: its first section (the item's id, titles, formats or platforms, ISBN and publisher),
the kinds of edition of a copy (`edition_types`) and the edition title.

## Decision

- The interface reads and writes `printed_title` wherever it read `edition_title`, the
  validator and the cover lookups included.
- The form's first section is **Item**; a copy's kinds of edition are its **Edition type**;
  its title is its **Printed title**. "Edition" is left to the kinds of edition, and to the
  wishlist's edition wished for, free text.

## Consequences

- The interface needs data at schema `ADR-0031`: it moves with the schema and the data
  (media-shelf ADR-0031's migration).
- Accepted ADRs of this repository keep `edition_title`, the name of their time.
