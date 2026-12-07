# ADR-0022: Wishlist

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

media-shelf ADR-0019 adds `wishlist.csv`: the titles the owner wants, with optional edition
preferences, a priority, links to shops, and a status (`wanted`, `acquired`, `discarded`).
Closed wishes are kept; an acquired one points to the item bought (`acquired_id`).

The interface has to show and edit that file, and make the purchase a single step. It
already has the pieces: a list with filters in the URL (ADR-0005), a form in a drawer, and a
file of the same shape, the review queue, handled by the store, the validator and the API.

Asking the configured reviewer to fill in a wish (from a few words or a picture) is a later
phase, after the request contract allows it; it is not part of this ADR.

## Decision

1. **A «Wishlist» tab**, after the media types and before the review queue, with the count of
   `wanted` wishes. Addresses: `/wishlist`, `/wishlist/WSH-0001`, `/wishlist/new`.
2. **The list** shows by default the `wanted` wishes, by priority and then by date noted.
   Filters, kept in the URL like the others: status (`wanted` by default, `acquired`,
   `discarded`, all), media type, priority, and a search box over title, creator, edition and
   notes. Each row shows the title, creator and year, the media type, the wanted formats or
   platforms and edition, the priority, and its links by domain («amazon.es», «fnac.es»; the
   full URL in the tooltip), opened in a new tab without referrer (`rel="noopener
   noreferrer"`). An acquired wish links to its item.
3. **Adding and editing** use the drawer of the items, with the wishlist's fields: the media
   type first, because it decides which formats and platforms are offered (platforms only for
   video games); `priority` preselected as `normal`; `created` filled with today's date and
   not editable. Changing the media type of a wish with formats or platforms clears the ones
   the new type does not have, and says so.
4. **«I bought it»**, on a `wanted` wish, opens the form of a new item of its media type,
   filled in from the wish: title, creator, year; formats and platform when the wish has
   exactly one; `edition` as the suggested `edition_title`. The owner completes it from the
   copy. Saving sends the item and the wish's id in one request; the server, holding the
   store's lock, validates both, creates the item and closes the wish (`acquired`, today,
   the new id), so a failed validation leaves both unchanged. **«Discard»** closes a wish as
   `discarded`. Neither is undone from the interface; the file can be edited by hand.
5. **Duplicates**: a `wanted` wish that matches an item already owned (the validator's
   warning of media-shelf ADR-0019) shows a badge «Already owned? MOV-0123» linking to it,
   with a button to close the wish as acquired with that id. The badge covers every way an
   item arrives: by hand, from a proposal, or written by an agent. Saving a new wish that
   matches an owned item or another wanted wish says so before saving.
6. **The summary** gains a «Wishlist» card in «Across the collection»: the wanted count, by
   priority, each figure linking to the filtered list.
7. **The store and the API treat the review queue and the wishlist alike.** Both are files
   with their own definition in the schema (columns, id prefix, statuses), so the store's
   queue functions become functions of such a file, used by both, instead of a second copy.
   The API adds `/api/wishlist` (list, create), `/api/wishlist/{id}` (update) and
   `/api/wishlist/{id}/acquire` (step 4), with the same version rules as the items
   (`If-Match`, `409` on a conflict).

## Consequences

- Buying something wished is one form and one save; the wish and the item cannot end up half
  done by the interface.
- The validator knows a third kind of file; the store's queue code is generalised rather
  than duplicated, which touches the review queue's code paths (covered by their tests).
- The duplicate check is by media type and title only; it misses a wish written under another
  title. The reviewer of the next phase can do better.
- Data at ADR-0018 is refused for writing as any other mismatch (ADR-0004): the data and this
  version of the interface are updated together.
- No prices and no purchase data, as media-shelf ADR-0019 decides.
