# ADR-0053: The trashes say they are loading

- **Status:** Accepted
- **Date:** 2026-12-24
- **Follows:** ADR-0037 (photo trash), ADR-0041 (image trash), ADR-0049 (covers loading)

## Context

The photo trash and the image trash are read again each time Photos is opened. Until then the
photo trash said "empty", and the image trash showed nothing at all, or what it held on the
last visit; once read, their thumbnails could still take a while, some being made on the spot,
and showed as empty boxes. Nothing told that something was on its way.

## Decision

- **Until a trash is read,** its title says "loading…" with a spinner, and its grid "Loading
  the trash…" instead of "Empty."; what it held on the last visit, if anything, stays shown.
  Its buttons wait until it is read. A trash that cannot be read shows what was known, no
  longer as loading.
- **The image trash** shows while being read only if it held images or Storage sent the owner
  to it (`#image-trash`); otherwise it appears once read and not empty, as before.
- **A thumbnail being loaded** pulses, as a cover being loaded does (ADR-0049), until its
  image comes or fails.

## Consequences

- Only the trashes: the other sections of Photos come from what is read at start-up.
