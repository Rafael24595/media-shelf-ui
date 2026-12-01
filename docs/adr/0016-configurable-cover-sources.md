# ADR-0016: Configurable cover sources

- **Status:** Accepted
- **Date:** 2026-11-16
- **Amends:** ADR-0015, decision 5 (which sources are asked)

## Context

ADR-0015 hard-wired the cover lookup to one source per media type: Open Library for books
and the English Wikipedia for the rest. Wikipedia gives at most one image per article,
usually the poster of the original release, so there is nothing to choose from. The owner
wants to add other sources over time, starting with TMDB, which has many posters per film
or series, in several languages and with the audience's votes, and to combine sources
(TMDB first, Wikipedia after). TMDB needs a key; the owner prefers not to need one, so it
must stay optional.

Go cannot load code at run time in a portable way (the `plugin` package does not work on
Windows), and a source "described" only in configuration (URLs and JSON paths) would be a
fragile language of its own.

## Decision

1. **Sources are compiled in; the configuration chooses them.** `internal/covers` keeps a
   registry of sources by name (`wikipedia`, `openlibrary`, `tmdb`), each saying which media
   types it has covers for and which hosts its images come from. Adding a source is code
   plus a rebuild; using it is configuration.
2. **Configuration** (`covers` in `config.json`, optional):

   ```json
   "covers": {
     "order":   { "movie": ["tmdb", "wikipedia"], "series": ["tmdb", "wikipedia"],
                  "video_game": ["wikipedia"], "book": ["openlibrary"] },
     "sources": { "tmdb": { "api_key_env": "TMDB_API_KEY", "language": "es" } }
   }
   ```

   **Opt-in:** only the media types listed in `order` with at least one source have a cover
   lookup; without the `covers` section there is none at all. Settings are read strictly: an
   unknown source, media type or setting, a repeated source or a source without covers for
   that media type stops the server on start, with the reason (also shown by
   `media-shelf-ui config`).
3. **Keys never go in the file.** A source that needs one names the environment variable
   that holds it (`api_key_env`). When the variable is not set the source is left out with a
   warning and the server starts without it. Errors leave request addresses out, since an
   address may carry the key.
4. **Answers are grouped by source.** All the sources of the media type are asked at once;
   the answer is one group per source, in the configured order, each with its candidates,
   the attribution the source asks for, and its error when it failed. Only when every source
   fails is the lookup an error. The page shows each group under the source's name.
5. **Images are allowed per source.** The server fetches only `https` images of the hosts of
   the sources in use: an unused source adds no host.
6. **TMDB** (`tmdb`, movies and series): the best match of the original title and year (then
   the edition title), and its posters, the configured `language` first (ISO 639-1), then
   those without text, then the rest, the most voted first within each, up to twelve. The
   key may be the API key (sent in the query) or the API read access token (a JWT, sent as a
. **The page offers only what is configured.** The list of an item's images says whether
   its media type has a lookup (`cover_lookup`); when it has none, the "Buscar portada"
   button is not drawn.

## Consequences

- Unlike ADR-0015, where the keyless lookup was always on, nothing is looked up unless it is
  configured: without `covers` the server never reaches the internet for covers. The
  sources of ADR-0015 are one configuration away (README).
- The API answer of `/api/items/{media}/{id}/covers` changes from `candidates` to `groups`;
  the page is its only client.
- TMDB covers movies and series only. Video games stay on Wikipedia: the good game
  databases (IGDB, MobyGames) need keys too, and can be added as sources the same way.
- A TMDB key in an environment variable must be set where the server starts (for example
  with `setx TMDB_API_KEY …` on Windows, then a new console).
- As in ADR-0015, the sources' answers are tested with fake servers; the first real use is
  the check that they still answer as documented.
