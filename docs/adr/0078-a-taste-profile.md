# ADR-0078: A taste profile

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The collection describes what the owner has in detail: genre, creator, actors, countries,
tags, platform and release date are filled in nearly every row. What it says of taste is
little: `rating` is empty in every row, and `consumed` is `true` in nearly all (the ADR-0032
migration). The one mark of taste is `favorite`: 308 of 814 films, 77 of 206 games.

The aim is to recommend what the owner does not have yet (a later step, through the reviewer).
For that, a profile of taste that is worked out, not guessed: the same data gives the same
profile, every figure of it can be traced to the rows behind it, and it can be tested. The
recommendations built on it may be a model's; the profile must not be.

## Decision

### What it is

1. **One profile per media type**, of the rows of its collection (the wishlist is not owned).
   Genres of films and of games are different vocabularies, and tastes differ by medium.
2. **The mark of taste is `favorite`**: a row is liked (1) or not (0). `rating`, once used,
   will weigh in by an ADR of its own; `consumed` tells nothing (nearly all are).
3. **Its features are the values of these columns**, each value one feature:

   | Column | Media types | Weight |
   |---|---|---|
   | `genre` | all | 1.0 |
   | `creator` | all | 1.0 |
   | `tags` | all | 0.75 |
   | `actors` | movie, video_game, series | 0.5 |
   | decade of `release_date` (`1990s`) | all | 0.5 |
   | `platform` | video_game | 0.5 |
   | `publisher` | book, technical_book | 0.5 |
   | `countries` | all | 0.25 |

   Chosen by name: columns that say what a work is. Not those that say what a copy is
   (`formats`, `edition_types`, `condition`, `missing_items`), nor free text. A column a type
   has not is left out. The weights are not used for the profile itself, only to score a row
   (below); they are a first guess, changed by an ADR.
4. **Values are grouped by their trimmed, case-folded form** (`Sci-Fi` and `sci-fi` are one);
   the form shown is the one most rows have, ties by the first in order.

### How a feature's affinity is worked out

5. For a media type, `N` rows and `F` favourites: the base rate `p = F / N`.
6. For a feature, `n` rows with it and `f` of them favourites. Its rate is smoothed toward `p`,
   a Bayesian prior worth `α = 5` rows:

       rate = (f + α·p) / (n + α)

   so that a creator with one favourite film does not top the list: with `p = 0.38`, one film,
   favourite, gives `(1 + 1.9) / 6 = 0.48`; ten films, eight favourite, give `(8 + 1.9) / 15 =
   0.66`.
7. **Its affinity is the rate's log-odds above the base rate's**:

       affinity = ln(rate / (1 − rate)) − ln(p / (1 − p))

   0 is the owner's average; positive, liked more often than the average; negative, less. Also
   given as a lift, `rate / p − 1`, to read as a percentage ("+45%").
8. **A feature is listed with 3 rows or more** (`n ≥ 3`); below, it still counts in a row's
   score. A media type with fewer than 20 rows or 5 favourites, or with every row a favourite, has
   **not enough** to say: its
   profile says so, and lists nothing.

### A row's score (for ranking, the next step)

9. **A row's score is the weighted mean, over its columns, of the mean affinity of its
   values**: `score = Σ wᶜ · meanᶜ / Σ wᶜ`, over the columns where the row has values. A mean
   per column, so that a film with twenty actors does not outweigh its genre.

### What it gives, and how it stays the same

10. **`GET /api/profile`** (the computer and the phone) gives, per media type: `N`, `F`, `p`,
    whether there is enough, and its features: `column`, `value`, `n`, `f`, `rate`, `affinity`,
    `lift`, and up to five ids of evidence (favourites first, then by id).
11. **Deterministic to the byte**: the same data gives the same JSON. Features sorted by
    affinity, then `n`, then column, then value; figures rounded to 4 decimals; no time of
    "now" in it. It carries `version` (the algorithm's, `1`, raised by any change to this
    ADR's rules) and `data` (a SHA-256 of the rows it was worked from, in a fixed form), so a
    profile says which data and which rules it came from.
12. **Worked out when asked**, not kept: a thousand rows take milliseconds. Nothing derived is
    written to the data repository. A later request for recommendations keeps a copy of the
    profile it was made from.
13. **`internal/profile`, in Go, with the standard library only.** On the server, as both the
    interface and the requests to the reviewer need it, and one implementation cannot
    disagree with itself. Tested by unit tests of the formulas and a golden file: test data
    and the exact JSON it must give.

## Consequences

- The profile says what the owner favours among what the owner has; not how much, nor what
  the owner has never tried.
- Marking favourites, and later rating, makes it better; what is not marked is "not liked".
- Changing a weight, `α`, a threshold or the features is a new version of the algorithm.

## Alternatives considered

- **Embeddings or a learned model:** opaque, not deterministic, and a dependency.
- **Collaborative filtering:** needs many users; there is one.
- **Raw lift without smoothing:** one favourite among one row would be the strongest taste.
- **Similarity between rows (TF-IDF, cosine):** deterministic too, and kept for "like this
  one"; for a profile, an affinity per feature says more plainly what is liked.
