# ADR-0082: Taste on the phone

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The Taste page (ADR-0081) is a branch of the computer's Summary. The phone has its own Summary
tab (ADR-0069), and reads the profile (`GET /api/profile` is open to it), but a phone is about
380 px wide and has no pointer to hover with.

## Decision

1. **A Taste page on the phone (`/summary/taste`)**, a branch of its Summary, as on the
   computer: a "Taste profile ›" button at the top of the Summary tab opens it, the bar's back
   arrow returns, and the Summary tab stays marked. No tab of its own.
2. **One column**: the media type and the column as chips (the columns scroll across), the
   most and least favoured features (eight each side) and the decades.
3. **Each feature on two lines**: its name and lift above, the bar from the middle line and its
   share below. On one line, at this width, the bar would be too short to read.
4. **No affinity map**: hundreds of dots on a phone's width, with no hover and too close to tap,
   say nothing. What it shows on the computer, how well a feature is backed, goes beside the
   bar instead: a feature with fewer than 10 rows says "few rows", and its bar is paler.
5. The profile needs the server: away from home the last one is drawn, or the page says it needs
   the computer.

## Consequences

- The phone shows less than the computer: the map stays there.
- The Summary tab's "In review" now opens Photos, where the photos it counts are, not the review
  queue (the same fix as on the computer).
