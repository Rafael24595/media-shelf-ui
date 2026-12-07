# ADR-0023: Asking the reviewer for wishes

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

media-shelf ADR-0020 lets a review request be about wishes: a new kind, `wish`, whose `note`
and optional pictures say what the owner wants, and two operations, `add_wish` and
`update_wish`, that any proposal may use (a catalog request closes the wish of an item it
catalogs). The pictures go in `.source/wishlist/` and move to `.source/wishlist/processed/`
once the request is applied or rejected.

The interface already asks a configured reviewer for catalogs and reviews (ADR-0008), shows
the proposals and applies the operations the owner selects; the wishlist (ADR-0022) is
edited only by hand.

## Decision

1. **«Ask <reviewer>» on the wishlist**, next to «+ New wish», when a notifier is configured
   (as on the Photos page). It opens the request form with a note ("the 4K steelbook of Dune
   Part Two", links included) and pictures: uploaded there, by button or drag and drop, into
   `.source/wishlist/` (photo uploads accept that folder, with the same checks as
   `pending/` and `review/`). A request needs a note or a picture. Without a configured
   notifier, or without `photos_dir` for the pictures, the wishlist is edited by hand as
   before.
2. **«Ask to complete»** on a wanted wish sends a `wish` request with that wish in `entries`
   and the note the owner writes ("find the year and the creator").
3. **The proposals screen shows and applies the two operations.** `add_wish` is shown like
   `add_entry` (the fields of the new wish) and `update_wish` like `update_entry` (each change
   from → to). Before applying, both are checked like the others: shape, `from` values that
   no longer match (a conflict), references to earlier operations, and the wish they would
   produce against the wishlist's rules, with `acquired_id` allowed to name a row the same
   proposal adds. They are applied through the store, as the wishlist screen does.
4. **The pictures of a `wish` request are settled** when the request is applied or rejected:
   each one directly in `wishlist/` moves to `wishlist/processed/`. A failed move is logged
   and does not undo anything, as for catalog photos.
5. **The Photos page lists `wishlist/`** with the other folders, so its pictures can be seen
   and deleted from the data repository by hand; it offers no cataloging for them.

## Consequences

- Noting a wish can be a sentence or a screenshot, and the reviewer's proposal is approved
  like any other.
- A catalog request whose proposal closes a wish leaves the wishlist up to date without the
  «I bought it» flow.
- The request form gains a third origin (wishlist) besides Photos and the review queue; the
  kinds it sends stay the contract's.
