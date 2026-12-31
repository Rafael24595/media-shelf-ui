# ADR-0074: The bars' key reads them

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** ADR-0068 (the summary over time), ADR-0070 (a colour per media type)

## Context

The summary's month bars are split by media type (ADR-0070), but only the colours tell the
parts apart: how many of each, or what share of a month, could not be read.

Options considered:

- **The counts inside the parts**: seen at once, but there is no room in a short part (one game
  in a month of five), and the chart fills with small figures.
- **A tooltip on each part**: no mouse on the phone, and the figures stay hidden.
- **The key reads them** (chosen).

## Decision

1. **The key reads the twelve months**: each media type's count and its share, in whole %
   ("Movies 19 · 66%"), in the schema's order.
2. **Or the month pointed at**: a mouse over a bar, a tap on it (a second tap lets it go), or the
   keyboard's focus (Enter pins it, Escape lets it go). The key then reads that month ("April
   2027"); the month stands out and the others step back. The same on the computer and the
   phone (core/monthkey.ts), from the same calculation (legend, core/timeline.ts).
3. **The key shows in every theme**: its figures are of use without the colours; only their
   squares need them (`--type-show`).
4. The key is a live region: a screen reader says what it reads as a month is pointed at.

## Consequences

- The chart has no figures of its own beyond each month's total; the key has them.
- A share is rounded: a month's may add up to 99 or 101.
