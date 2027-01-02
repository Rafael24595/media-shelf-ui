# ADR-0084: The taste profile offline

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Away from home the phone's copy answers the data the page reads at start (ADR-0058): schema,
manifest, collections, queue, wishlist, photos, thumbnails and requests. The taste profile
(`GET /api/profile`, ADR-0082) was not among them, so Taste said it needed the computer.

## Decision

1. **The copy keeps the profile** as it keeps the rest of the data: answered by the server when
   it answers in time, from the copy otherwise, with the time it was read.
2. **The page takes the profile at start**, without waiting for it, so that the copy holds it
   before Taste is first opened; Taste draws the one taken.

## Consequences

- Taste works away from home with the profile of the last time at home, as the rest of the page;
  the offline note says as of when.
- One more request at start: a profile is worked out in milliseconds.
