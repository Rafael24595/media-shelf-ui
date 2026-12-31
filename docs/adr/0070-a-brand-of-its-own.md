# ADR-0070: A brand of its own

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** ADR-0024 (themes), ADR-0026 (the mark), ADR-0060 (the installed app's icon)

## Context

The app's accent was a mid blue (`#3b5bdb` on the computer, two other blues on the phone), on
cool blue greys, and its icon a white mark on that blue: the colour and the shape of most icons
on a phone. Nothing in it said media-shelf; and the phone's palette had drifted from the
computer's.

## Decision

1. **Terracotta is the accent**, of all that is pressed or chosen (links, buttons, the tab and
   filter shown, the focus): `#b5502c` in the light theme, `#e8865f` lit in the dark one.
2. **Warm neutrals** under it, cream and stone in the light theme and a deep brown in the dark,
   in place of the blue greys.
3. **The phone has the computer's palette**, light and dark, the same values.
4. **The mark in three colours**, a spine each, as what the collection holds: the book in
   terracotta, the box in ochre, the disc case in petrol, on a dark shelf. The icon is that on
   cream (the tab's, the installed app's and its maskable one); the bar's logo too, on the
   computer and the phone, in the light and dark themes. The other themes keep the mark in one ink, their text colour: three
   colours of their own would break theirs.
5. **Each media type has a colour of its own**, the one the schema names (`color`, media-shelf
   ADR-0033): a palette of eight that starts with the mark's three (petrol, ochre,
   terracotta) and adds plum, slate, olive, rose and sand, each with a tone for the light
   theme and one for the dark (`--kind-petrol`…). One place assigns them (core/kinds.ts, a
   rule per type for whatever carries its `data-media`), and only for marks: the parts of the
   summary's month bars and their key, a collection's dot, the outline of a missing cover.
   Not on cards, chips nor text: colour everywhere tires, and would compete with the accent
   for "this is pressed". A type without a colour the UI draws, and the themes of their own,
   which set none, draw those as they did; the validator warns of a type without a colour,
   with one outside the vocabulary or with another's.
6. **Warnings in amber** (`#9a6a00`, `#d9a93c` dark), apart from the terracotta: in orange a
   warning read as a link. Their soft backgrounds and their shape (a note, a chip) keep them
   apart from the favourites' gold star. The phone's notes and chips take the same variables.
7. **What the colours mean stays**: green for done, red for an error, gold for favourites.

## Consequences

- An installed app keeps its old icon until it is installed again.
- A new media type needs a colour in the schema, and a name of the vocabulary the themes draw.
- The sixteen themes of their own are unchanged.
