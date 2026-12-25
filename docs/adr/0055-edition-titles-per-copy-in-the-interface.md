# ADR-0055: Edition titles per copy in the interface

- **Status:** Accepted
- **Date:** 2026-12-25
- **Follows:** media-shelf ADR-0030 (edition titles per copy), ADR-0054 (the item page)

## Context

media-shelf ADR-0030 lets `edition_title` hold each copy's printed title, prefixed with its
copy (`Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express`), when the copies carry different
titles, and says a row is then shown and sorted by its `original_title`. Everything in the
interface read `edition_title` as one plain title.

## Decision

- **Reading it:** a value of `edition_title` is prefixed only when the text before its first
  colon is a copy of the row, so a title's own colon (*Gladiator: El gladiador*) is a title
  (`core/copies.ts`, `validate/copies.go`).
- **The title a row goes by** (`core/titles.ts`): its `edition_title` when the copies share
  it, else its `original_title`. Every place that named a row by its `edition_title` names
  it so: the table and its sort, the cover grid, the item page, the phone, the form's
  heading, the queue, the wishlist, the trashes and the proposals. Under it, the original
  title when it differs, or the copies' titles when the row goes by its original.
- **Searching** a row by its edition title looks in each copy's title, without the prefixes.
- **The form:** the edition title is a field of each copy, the first of it, in the Copy
  section; the Edition section no longer has it, as the title is printed on a copy, not on
  the edition. With several copies whose titles differ, a note above them says the item goes
  by its original title; the titles are made the same again by editing them, copy by copy.
  A new, split or moved copy takes the title of the copy it comes from; joining copies of
  different titles keeps the first one's and says so first.
- **The item page and the phone's record** give each copy its title when they differ.
- **The validator** applies the rules of ADR-0030 as errors: all prefixed or none, one title
  per copy and every copy with one, never a single copy prefixed, never every copy the same,
  no `|` in a title.
- **Cover lookups** look for the original title, then for the first copy's title that
  differs from it.

## Consequences

- No data changes: every row's `edition_title` is unprefixed until the owner gives a copy a
  title of its own.
- A row whose copies carry different titles goes by its original title, which can be in
  another script, romanized.
