# media-shelf-ui

Local web interface (Go server + embedded plain HTML/CSS/JS) and reference validator for a
media-shelf inventory: the schema lives in the `media-shelf` repository and the data in
`media-shelf-data` (ADR-0008 there). Where they are is configuration (ADR-0002), never an
assumption.

Read `README.md` for usage, build and API, and `docs/adr/` for the architecture decisions.

## Rules

1. **English only for documentation and code.** README, ADRs, comments, commit messages and
   identifiers are in English. The interface text is Spanish (the owner's language).
2. **Dependencies: the owner's libraries only** (ADR-0010, ADR-0011). Go code may use the standard
   library and `github.com/Rafael24595/*` (go-assert, go-log, go-web) with what they require;
   any other module needs an ADR. No npm, no frameworks, no CDN, no Python; the frontend has
   no build step. Tests use go-assert (`assert` to report, `require` to stop); logging goes
   through go-log (`internal/logging`); HTTP goes through go-web (`internal/api`).
3. **The schema comes from media-shelf.** Never hard-code columns, vocabularies or
   synonyms: read them from `media-shelf/schema/schema.json`. Changing the data model is done
   in media-shelf through an ADR there; this project only adapts code when a change needs
   new behaviour (a new column type, a new cross-field rule…).
4. **Validator parity.** `internal/validate` is the reference validator of media-shelf.
   Any rule change must be mirrored in `media-shelf/docs/csv-schema.md` and covered by tests.
   Writes are refused while the data's manifest (`shelf.json`) declares another schema version
   (ADR-0004).
5. **Safe writes.** Writes go through `internal/store`: optimistic concurrency with file
   versions, validation before writing, atomic replace, ids assigned by the store, only the
   changed rows modified. Never write data files any other way.
6. **No hard-coded locations.** Paths come from the configuration (`internal/config`) or flags;
   file names inside the data folder come from `schema.json`. New locations (e.g. covers) are
   new optional configuration keys, decided in an ADR (e.g. `photos_dir`, ADR-0006).
7. **The URL is an interface** (ADR-0005). Every view's state is in the address (paths and
   query parameters documented in the ADR and README); renaming a parameter or a path breaks
   bookmarks and needs an ADR. New filters or views add parameters with defaults that are
   omitted from the URL.
8. **No reviewer in the code** (ADR-0008). Reviewers are reached only through the configured
   `notifiers` (command or URL); never name or launch a specific application or service in
   code, and never execute anything typed in the interface. Without notifiers, the interface
   offers no notification.
9. **Local only.** The server listens on 127.0.0.1 and rejects other Host headers.
10. **Code organization** (ADR-0009, `docs/architecture.md`). Frontend modules keep their
    layers (`core` ← `components` ← `views` ← `router.js` ← `main.js`); one concern per file,
    with a comment at the top saying what it holds; fixed view markup in the view's `.html`
    template filled through `data-slot` (ADR-0012), its logic in `core/` with tests
    (ADR-0013); Spanish UI labels in `core/labels.js`; Go
    handlers in the `internal/api` file of their area, logic in its package. Update
    `docs/architecture.md` when you add a package, module, screen or endpoint.
11. **Architecture decisions** go to `docs/adr/` (same format as media-shelf).
12. **Before delivering:** `gofmt -l .` prints nothing, `go vet ./...`, `go test ./...` and
   `node --test "web/test/*.test.js"` pass (and `go test -tags integration ./...` after a change
   to syncing, ADR-0014), the UI is smoke-tested in a browser, and both
   binaries in `dist/` are rebuilt.
