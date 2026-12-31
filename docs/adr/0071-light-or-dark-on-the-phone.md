# ADR-0071: Light or dark on the phone

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** ADR-0033 (the phone's page)

## Context

The phone's page was light or dark as the phone said (`prefers-color-scheme`), with no way to
choose: a phone kept dark for the night showed media-shelf dark too, wanted or not. The
computer chooses among its themes in its settings (ADR-0024); the phone has none of those,
and no settings page.

## Decision

1. **Three choices**: automatic (as the phone says, as before), light, dark. A switch of two
   would leave no way back to following the phone.
2. **A button at the end of the header**, after Install when shown: a tap moves to the next
   choice (automatic, light, dark, and round again); its icon shows the one in use, and its
   label says it and what a tap does. One choice needs no settings page.
3. **Kept on the phone** (`localStorage`, `media-shelf.phone-scheme`), apart from the
   computer's theme; automatic is the absence of a choice. It works offline.
4. **Applied before the page is drawn**: a script in phone.html's head sets `data-scheme` (and
   the system bar's colour, `theme-color`) from the choice, as the computer's does for its
   theme, so the page never shows in the other scheme first; phone/scheme.ts keeps them up to
   date, and follows the phone while automatic. The dark palette is `:root[data-scheme="dark"]`
   instead of a media query.
5. **The computer's other themes stay on the computer.**

## Consequences

- Each phone keeps its own choice; clearing the browser's data returns it to automatic.
- The head script and phone/scheme.ts share a rule (resolve) that must stay the same.
