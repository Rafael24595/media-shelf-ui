# ADR-0009: Code organization for human maintenance

- **Status:** Accepted (view markup amended by ADR-0012)
- **Date:** 2026-11-10

## Context

The interface had grown into one 1,810-line `app.js` with about a hundred global functions
calling each other, one 400-line `styles.css`, and Go files of 650–700 lines mixing several
concerns (`internal/api/api.go`, `internal/requests/requests.go`) or all subcommands
(`cmd/media-shelf-ui/main.go`). The owner wants to be able to change the code by hand.

## Decision

1. **Frontend as native ES modules** under `web/static/js/`, loaded with
   `<script type="module">`: no build step and no dependencies (ADR-0001 still holds).
   Layers with one-way dependencies: `core` ← `components` ← `views` ← `router.js` ←
   `main.js`. Redrawing from below the views goes through `route()` in `core/urls.js`, to
   which `main.js` registers the router's renderer.
2. **CSS split by area** under `web/static/css/` (base, layout, list, drawer, queue, photos,
   proposals), linked in that order from `index.html`.
3. **Go split by responsibility inside the same packages**, without changing their API:
   `internal/api` in `api.go`, `shell.go`, `items.go`, `queue.go`, `photos.go`,
   `requests.go`; `internal/requests` in `requests.go` and `proposal.go`; the command in one
   file per subcommand.
4. **`docs/architecture.md`** is the map for people: packages and modules, how a write
   travels, the frontend rules and recipes for common changes.

The split was mechanical: behaviour is unchanged (same Go tests; the interface checked screen
by screen in a browser, and its look compared pixel by pixel before and after the CSS split).

## Alternatives considered

- *A bundler or framework*: would make modules and components easier, but adds third-party
  code and a build step, against ADR-0001.
- *Fewer, larger files* (e.g. one file per view only): simpler, but the shared pieces
  (drawer, fields, photos) would again end up duplicated or in a catch-all file.

## Consequences

- Each file has one concern and says at its top what it holds; imports show what it uses.
- Twenty-odd small files instead of one large one: finding a function means knowing its
  layer (see `docs/architecture.md`).
- Several requests on first load (modules and stylesheets); irrelevant for a local server.
