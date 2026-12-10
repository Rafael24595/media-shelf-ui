# ADR-0031: Platform, formats and missing items are typed, not ticked

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The item form showed every value of a list column with a vocabulary as a checkbox. For a
video game's platform that is over thirty boxes, most of them consoles the game never came
out on. Recording where each title was released was considered and left aside: it is
knowledge about the title to research and keep for every game, and ports and remasters blur
it. A date-based filter (consoles alive at the release date) fails for the same ports.

## Decision

1. **The platform, the formats and the missing items are edited as chips**, like the
   countries: typing offers the values of the vocabulary, and Enter, a comma or choosing a
   suggestion adds one. The formats and the missing items follow the platform for
   consistency, though they are few.
2. **Only values of the vocabulary are taken**, by their value or the way they are shown and
   whatever their case (`ps3` is `PS3`, `cover art` is `cover_art`); anything else stays in the
   box, marked, with the reason.
3. The column is written in the order of its vocabulary, as before, whatever the order of the
   chips.

## Consequences

- A game's platform is one or two keystrokes and a choice, among the consoles that exist.
- No data or schema change.
- A value no longer in the vocabulary is kept as a chip until removed, and the validator
  still reports it.
