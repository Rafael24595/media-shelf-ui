# ADR-0064: The phone's copies, as rows of one card

- **Status:** Accepted
- **Date:** 2026-12-29
- **Follows:** ADR-0033 (phone access), media-shelf ADR-0022, ADR-0024, ADR-0030 (copies)

## Context

The phone's record showed each copy as a box of its own, its name, kinds of edition, what it
is held in, condition and missing items run together on one line (`PS3 · Collector's
Physical · 4 · Like new`): five copies were five boxes, and what each part was had to be read
out of the line.

## Decision

1. **The copies are rows of one card**, parted by a line, as the phone's lists are.
2. **A row's first line** is the copy (*PS3 #2*, *Blu-ray*) and its kinds of edition as small
   tags (*Collector's*, *Game of the Year*); **its second**, in grey: its own printed title
   when the copies' differ, in italics; what a game's copy is held in; its condition, with a
   dot of its colour from green (5) to red (1); what it misses, in the error's colour; or
   *No condition noted* where one is expected.
3. `copiesShown` gives each copy's parts rather than two joined lines; the computer's item
   page (ADR-0054) joins them as it did (`copyName`, `copyState`), and looks the same.
