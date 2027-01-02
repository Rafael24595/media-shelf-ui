# ADR-0085: The cast by billing

- **Status:** Accepted
- **Date:** 2027-01-02
- **Changes:** ADR-0078 (how the actors count, algorithm version 3)

## Context

`actors` lists a work's main cast in billing order (media-shelf csv-schema), six or seven names
a film. Counted whole, the cast were more than half the values the profile reads (5,227 of
10,084 in films), and every favourite film lifted all of it: the supporting cast of a saga
(Talia Shire, second in Rocky; Carl Weathers, fourth) came out as tastes, beside a lead the
owner collects (Stallone, 22 films) at the average. The data cannot tell a lead from a
supporting part, only who is billed first.

Counting only the lead loses the co-leads (De Niro after Pacino). Counting the first two lets
the second of every saga back in.

## Decision

1. **A value of the cast counts by its place in the credits**: the first 1, the second 1/2,
   the third 1/3, and so on. A film's lead counts whole; those who go with the films they are
   in count little, however many of them there are.
2. **Every figure of an actor is worked out of the weighted rows and favourites** (`wn`, `wf`):
   the rate, the affinity, the lift and the favourites above the average. `n` and `f` stay the
   real count of films, which the page shows.
3. **An actor is listed with a weight of 3 or more**, as any feature is with 3 rows: a
   secondary of a few films is not listed.
4. **Video games read no actors**: a game's cast are its voices, which no one chooses a game by.
5. **Algorithm version 3.**

## Consequences

- With the owner's films: Robin Williams, Downey Jr., Eddie Murphy, Christian Clavier,
  Sigourney Weaver and Al Pacino among the most liked actors; the supporting casts of Rocky
  and Spider-Man gone; Stallone at the average, which only the favourites marked can change.
- The weights are a choice, 1/place, not a measure: a halving (1, 1/2, 1/4…) gave nearly the
  same. Changing them is a new version.
- What the page shows (5 of 7 films) and what it ranks by (the weighted figure) are not the
  same number for an actor; its help says so.
