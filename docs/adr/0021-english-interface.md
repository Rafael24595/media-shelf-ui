# ADR-0021: The interface in English

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The interface was written in Spanish, the owner's language (a rule of `CLAUDE.md`, never an
ADR), while everything around it is English: the code, its comments and documentation, the
validator's messages (shown as they are in the Validation screen and next to the fields), and
most of the data itself (genres, tags, synopses and notes are English by rule of the schema).
The screens mixed both: «Género» next to `sci-fi`, a Spanish form under an English error.

Making the interface translatable (catalogues of messages, a language switch) was considered
and deferred: it touches every template and view, and nobody needs a second language today.

## Decision

1. **The interface is English**, like the rest of the project: every template, label, message,
   confirmation and tooltip. The rule in `CLAUDE.md` changes accordingly. The owner's replies
   and conversations are not affected: this is about the program.
2. **The texts stay where they were**: labels in `core/labels.ts`, fixed text in the
   templates, sentences built from data in the `core/` module of their screen. There is no
   message catalogue (see Context).
3. **Counts read naturally** with a small `plural(n, one, many)` in `core/labels.ts`
   («1 photo», «3 photos») instead of the old «foto(s)».
4. **Dates and times** are formatted with one locale, `en-GB` (`LOCALE` in `core/proposals.ts`):
   English words, day before month and a 24-hour clock, as the owner reads them.
5. **Countries** (ADR-0020) are shown by their English names. Typing a country still accepts
   the code or a name in English or in Spanish («Spain», «UK», «España»), and the search box
   finds a country by either.
6. **The data does not change**: edition titles stay Spanish (they are the owner's copies),
   and the schema's rules about languages are untouched.

## Consequences

- One language on screen, matching the data, the validator and the documentation.
- A future translation would start from scattered English texts rather than a catalogue; the
  extraction considered in Context remains the way to do it, with English as the source.
- The tests that check texts check the English ones.
