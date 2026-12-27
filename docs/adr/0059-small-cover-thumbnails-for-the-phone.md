# ADR-0059: Small cover thumbnails for the phone

- **Status:** Accepted
- **Date:** 2026-12-27
- **Amends:** ADR-0058 (the phone's page offline: decision 1, what is kept)
- **Follows:** ADR-0017 (cover previews), ADR-0019 (thumbnails)

## Context

Away from home the phone's list shows the outline of each item's kind instead of its cover
(ADR-0058): the covers' thumbnails are not kept. A cover is faster to recognise than a
title, at a shop above all, and its absence was missed.

The thumbnails are made to fit in 540×540 (ADR-0019): a 2:3 cover becomes 360×540, about
36 KB. The phone's list shows them in a 46×66 box, some 140×200 pixels on a dense screen.
Keeping them for the 930 covers of the collection would take about 33 MB, most of it never
seen. Measured with the collection's own covers, a 240 square (160×240) takes about
11.5 KB, about 10 MB for them all; a 180 square, about 6.6 MB, a little soft on the
densest screens.

Keeping only the covers seen would leave the list offline with some covers and not
others, depending on what was scrolled through.

## Decision

1. **Each cover also gets a small thumbnail**, fitting in 240×240, kept in
   `<images>/.thumbs-list/` (`thumbs.ListFolder`, `thumbs.ListSize`): its own folder, so
   each cache prunes only its own files. It is made in the background with the others
   (at start-up, after a change) and when asked for, and removed with its cover. Its
   version is the cover's, as `/api/thumbs` gives it.
2. **It is served at `/api/thumbs/<id>/small?v=<version>`**, open to the phone, cached as
   the other cover thumbnail is (`immutable` when asked with its version).
3. **The phone's list uses it**, online too: 11 KB a cover instead of 36. The computer's
   pages keep the big one.
4. **The copy keeps every one of them**: once loaded, the page hands the service worker the
   address of each, with its version; the worker fetches those it does not have, four at a
   time, and forgets those it has that are not in the list (a cover changed or removed), so
   none pile up. What fails is fetched on the next visit.
5. **The note's time is the data's**: a cover kept long ago, still current, does not make
   the copy look older.

## Consequences

- Away from home the list shows the covers as at home, as of the last visit.
- About 10 MB more on the phone and in `.thumbs-list` on the computer; the first visit
  after this change fetches them all, over the home network.
- The first start after this change makes the 930 small thumbnails in the background, two
  at a time, as the big ones are; a phone asking for one meanwhile gets it made on the spot.
- `.thumbs-list` can be deleted at any time, as `.thumbs` can: it is made again.
