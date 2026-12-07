# ADR-0020: Countries in the interface

- **Status:** Accepted; the names shown are English since ADR-0021 (Spanish ones are still accepted when typed)
- **Date:** 2026-12-06

## Context

media-shelf ADR-0017 adds a `countries` column to every media type: a list of ISO 3166-1
alpha-2 codes (`ES`, `MX`, `US`…) from a vocabulary of 249. Codes are right for the data
(short, stable, checkable) but not for the owner, who thinks of «España» or «Reino Unido»,
and who asked that searching and filtering accept either the code or the name.

The interface reads the schema, so the column appeared on its own, but as a free list typed
as codes, with its code-named label, no filter, and searched only by code.

## Decision

1. **Names come from the browser** (`Intl.DisplayNames`, Spanish, `core/countries.ts`): no
   table of 249 names to keep or translate, and Node has the same data for the tests. The
   long name is used, except where it carries a note in brackets («RAE de Hong Kong
   (China)»), where the short one says it better («Hong Kong»). A code the browser does not
   know is shown as it is.
2. **The data and the URL keep codes** (`?countries=ES`); names are only shown.
3. **Typing a country accepts the code in any case, the name (long or short, with or without
   accents or capitals) or an offered option** «España (ES)» (`parseCountry`), and stores
   the code. In the form the chips show the name (the code in their tooltip) and the box
   offers every country of the vocabulary as «Name (CODE)». What is not a country of the
   vocabulary is not added: it stays in the box, marked, with a message saying what to
   type. The chip editor gained options for this (how to show, read and reject a value),
   which the other free lists do not use.
4. **A «País» list filter**, like format or genre: several values, *any* or *all*, chips that
   say the names («País: México o España»). Its options read «México (MX)», so its search
   finds a country by name or by code.
5. **The search box looks in the countries by default**, by code and by name: «méxico» finds
   the Mexican films. Its placeholder says so.
6. **One place for how a list value is shown** (`valueLabel` in `core/labels.ts`): missing
   pieces and countries by their Spanish names, anything else as it is. It replaces the
   three places that translated missing pieces on their own.

## Consequences

- The owner never has to know a code, and can use one when it is quicker.
- Names depend on the browser's data; a browser without Spanish region names would show the
  codes, which are still valid.
- Searching «es» also finds the Spanish titles (their code); a substring search already
  matched «es» in most titles, so it changes little.
- A country typed but not recognised and left in the box is not saved: the box marks it, but
  saving does not stop for it.
- The summary page does not break the collection down by country; it can, if wanted.
