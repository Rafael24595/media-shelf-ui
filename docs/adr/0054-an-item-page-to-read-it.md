# ADR-0054: An item's page, to read it

- **Status:** Accepted
- **Date:** 2026-12-24
- **Follows:** ADR-0032 (the form in sections), ADR-0033 (the phone's record), ADR-0048 (the
  cover grid), ADR-0049 (covers loading)

## Context

An item could only be opened in its form, in the drawer: right to correct it, poor to read
it. The synopsis was a text box among the others, the images were tiles to manage, and empty
fields took as much room as full ones. The phone already had a record to read.

## Decision

- **An item has a page of its own,** read only, at `/movies/MOV-0117/view`. `/movies/MOV-0117`
  stays its form over the list: the links of Storage, the trashes, the proposals and the
  queue are for work, and keep opening the form.
- **The page is a card titled with the kind and id** ("Video game · GAM-0059"), as the other
  views' cards: the themes draw a card as a window whose title bar is its heading, and give
  text straight on their desktop no contrast.
- **The page shows:**
  - its cover, large, in the grid's 2:3 box, and under it a **carousel** of its other images:
    one row that scrolls, three in view, whole (not cropped), with arrows while there is more
    that way and a count of those in view ("4–6 of 8"). A click on the cover or an image
    opens the viewer over them all, the cover first.
  - what names it: its id, its title as owned, its original one when different, the year and
    creators, the platforms or a movie's formats (a game's name its copies), the favourite's
    star, the missing pieces' mark (as in the grid) and the rating;
  - its synopsis, given room; without one, it says so;
  - its other fields in the form's sections, **only those with a value** (a section left
    with none is not shown), lists as chips; and its copies with their state.
  - the previous and next items of its list, as last filtered and ordered (also ← and →).
  The values read as on the phone's record (phone/show.ts), so both show the same.
- **Edit** opens the form in the drawer, over the page, which is drawn again when it closes.
  The form opened over a list has a **View** link to the page.
- **Two ways to open an item from a list,** by a switch at the right of its title: **edit**,
  its form beside the list, for going through rows; or **view**, its page. It applies to the
  table and the grid alike, is remembered for each collection in the browser, and is edit
  where nothing was remembered, as before.

## Consequences

- Actors, genres and the rest are not yet links to the list narrowed by them: that waits for
  knowing which filters there are for each.
- A field added to the schema shows on the page by itself, in the section the form gives it.
