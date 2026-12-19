# Architecture

A map of the code for whoever has to change it. Decisions and their reasons are in
[`adr/`](adr/); this page says **where things are and how they fit**.

```text
browser ──HTTP──► internal/api ──► internal/store ──► internal/csvio ──► data/*.csv
 (web/static)          │                 └──► internal/validate ◄── internal/schema ◄── schema.json
                       ├──► internal/photos    ──► photos_dir (.source/), photos_dir/.thumbs/
                       ├──► internal/requests  ──► photos_dir/requests/*.json
                       ├──► internal/notify    ──► configured command / URL
                       ├──► internal/remote    ──► configured sync commands (in the data repository)
                       ├──► internal/images    ──► images_dir/<id>/, images_dir/.thumbs/
                       └──► internal/covers    ──► Wikipedia, Open Library, TMDB (only when asked)
cmd/media-shelf-ui: reads internal/config, builds the pieces above, serves or validates
```

## Go (backend)

| Package | Responsibility | Depends on |
|---|---|---|
| `cmd/media-shelf-ui` | Subcommands: `main.go` (dispatch, shared helpers), `serve.go`, `validate.go`, `config.go` (`init`, `config`) | everything below, `web` |
| `internal/config` | Configuration file, flags and their precedence; notifiers (ADR-0002, ADR-0008) | — |
| `internal/logging` | Sets up go-log: console, plus one file per run in `log_dir` (ADR-0010) | go-log |
| `internal/schema` | Loads `schema.json`: media types, columns, vocabularies | — |
| `internal/csvio` | CSV parsing and writing (minimal quoting, LF), atomic replace | — |
| `internal/validate` | The reference validator: rows, queue entries, wishes and their duplicates (`wishlist.go`), manifest | `schema` |
| `internal/store` | The only way data files change: file versions (optimistic concurrency), ids, validation before writing; the review queue and the wishlist are read and written alike (`sidefile.go`), and buying a wish writes its item and closes it together (`wishlist.go`, ADR-0022) | `schema`, `csvio`, `validate` |
| `internal/photos` | The photo folder: list, find by name, save uploads, move settled photos; their thumbnails (ADR-0019) | `imagefile`, `thumbs` |
| `internal/requests` | Review requests (`requests.go`: files, lifecycle) and proposals (`proposal.go`: check and apply operations through the store) | `store`, `validate` |
| `internal/notify` | Runs one configured notifier for a request | `config` |
| `internal/imagefile` | Recognises an image by its content; writes one safely (temporary file, rename, never overwrite); reads its size from the header (ADR-0039) | `thumbnail` |
| `internal/images` | The images of each item: one folder per id, cover, links to photos, removal to `.deleted` (ADR-0015), listed, restored or deleted for good from there (`deleted.go`, ADR-0041); the thumbnails of every image, the cover's also for the tables' preview (`thumbs.go`, ADR-0017, ADR-0019); every cover with its size (`sizes.go`, ADR-0039) | `imagefile`, `thumbs` |
| `internal/stats` | What the data takes on disk: the data files with their rows, the item images by id prefix (those hard-linked to a photo apart) and the largest, folders, caches and trash, measured when asked (ADR-0045) | — |
| `internal/thumbs` | The thumbnail cache of a folder: `.thumbs/<key>-<version>.jpg`, made ahead one at a time in the background and on request (at most two at once), pruned as files go or change (ADR-0019) | `thumbnail` |
| `internal/thumbnail` | Reduces an image to a small JPEG by area averaging and turns it upright as its EXIF orientation says, standard library only (ADR-0017, ADR-0019) | — |
| `internal/covers` | Cover candidates from the sources configured for each media type (Wikipedia, Open Library, TMDB), grouped by source; fetches only their images (ADR-0015, ADR-0016) | `config` |
| `internal/remote` | Runs the configured sync actions (ready, changes, incoming, publish, pull, recover), one at a time, and keeps the last status (ADR-0014) | `config` |
| `internal/api` | HTTP on a go-web router (ADR-0011): `api.go` (routes, middlewares, JSON and error helpers), `types.go` (request and response bodies), `docs.go` (OpenAPI documentation, ADR-0011), `shell.go` (static files and `index.html` for UI paths), `items.go`, `queue.go`, `wishlist.go`, `photos.go`, `requests.go`, `sync.go`, `images.go`, `thumbs.go` (handlers by area) | all of the above, go-web |
| `web` | Embeds `web/static` in the binary; its `js/` is compiled from `web/src` (ADR-0018) | — |

Rules that hold everywhere:

- **Only `store` writes data files**, always with the version the caller read (`If-Match`) and
  after validating; a stale version is `409`, invalid data `422`, an unmigrated data folder
  `412`. While the data is being published, `store.HoldWrites` refuses writes (`409
  syncing`); while it is downloaded, `store.Exclusive` makes reads and writes wait (ADR-0014).
- `api` handlers only decode the request, call one package and return a go-web `result`;
  logic lives in the packages. Errors go through `failure(err)`, which picks the status code.
- Dependencies: the standard library and the owner's libraries only (ADR-0010, ADR-0011). Log with
  go-log's package functions (`log.Errorf`, `log.Warningf`, ...), never with the standard
  `log` package; `serve` installs the logger and flushes it on exit.

### How a write travels

1. The page sends `PATCH /api/items/movie/MOV-0012` with the changed fields and
   `If-Match: <version>` (`web/src/views/item.ts` → `core/api.ts`).
2. `api/items.go` decodes it and calls `store.Update`.
3. `store` reloads the file, compares versions, applies the change, runs `validate` on the row
   and writes the file atomically through `csvio`; it returns the new version.
4. The page stores the new version and redraws; on `409` it reloads and tells the owner
   (`components/errors.ts`).

## Web interface (frontend)

HTML, CSS and TypeScript compiled to **native ES modules** by `tsc` alone, no bundler, no
framework (ADR-0018). The sources and the HTML templates are in `web/src/`; `npm run build`
writes them to `web/static/js/`, which is embedded and not committed. The browser loads
`index.html`, the stylesheets in `css/` and `js/main.ts`, which imports the rest. The tree
below is `src/`, all TypeScript; the server's shapes are in
`core/api-types.ts`.

```text
js/
  main.ts          start: load schema and data, global listeners, first render
  router.ts        which view to draw for the current URL
  views/           one screen per file (home, collection, item, queue, wishlist, photos,
                   proposals, validate) plus the navigation bar (nav, with its More menu,
                   ADR-0025); a view may keep its
                   markup in a sibling .html template, and parts drawn on their own have one
                   too (queue-entry, photo-tools, wishlist-entry, request-card, operation,
                   request-form)
  components/      pieces used by several views: drawer, form fields, photos (with their
                   templates: photo-strip, lightbox, photo-picker), status badge,
                   the sync bar (sync, sync-bar), item images (images, item-images),
                   the cover preview of the tables (cover-preview, ADR-0017),
                   write-error handling
  core/            no UI of its own: state, labels, DOM helpers, API
                   access and loaders, data-model questions, URLs, templates, and the
                   logic of each screen without the DOM (summary, listview, queue,
                   wishlist, proposals, photos, item, sync, images, navfit)
css/
  base.css         design tokens (the light theme), typography, buttons, chips, notices, toasts
  layout.css       top bar, navigation, cards and summary figures
  list.css         collection lists: toolbar, filters, table, pager
  drawer.css       side drawer and its forms
  queue.css        review-queue and wishlist cards
  photos.css       thumbnails, viewer, picker, uploads
  proposals.css    requests, operations and their diffs
  themes/          one file per theme besides light, which is the base (ADR-0024); the
                   server links them all and lists them on <html>
logo.svg           the mark (ADR-0026), drawn in the top bar with <use>
favicon.svg        the tab icon: the same mark on a blue square
```

**Dependencies go one way:** `core` ← `components` ← `views` ← `router` ← `main`.
`core` imports nothing outside `core`; `components` never import views; no view imports the
router. Views may import other views (e.g. the queue opens the item form).

The one place that needs the opposite direction — "draw the view again" from a component or
a view — goes through `route()` in `core/urls.ts`, which calls the renderer that `main.ts`
registered from `router.ts` (`setRenderer`).

### State and URL

- `core/state.ts` holds the only mutable state: data loaded from the API and a few UI facts
  (which item the drawer shows, whether the form has unsaved changes…).
- **What is shown comes from the URL** (ADR-0005). A view reads its filters, order and page
  from `location`, and writes them back with `setURL` (`core/urls.ts`). To show something
  else, change the URL with `navigate()`; do not draw a view directly.
- `route()` redraws the current view when its URL key changed or `state.stale` is set (after
  a write); opening or closing the drawer does not redraw the list.

### Conventions

- **Drawing a view again keeps the owner's work.** Data is reloaded when the tab becomes
  visible again (and by polling in Proposals while a request waits for its reviewer); the
  view is drawn again only if `dataSignature()` (`core/model.ts`) changed, keeping the
  scroll. Text being written and boxes being ticked survive it: register the control with
  `keep(control, "<id>/<what>")` (`core/drafts.ts`) and call `forget(id)` once that thing is
  done; choices that belong to no single control (photos left out of a catalog request)
  live in `core/state.ts`.
- **Text the owner sees is English** (ADR-0021): names of fields, statuses and media types in
  `core/labels.ts`, and how a list value is shown in `valueLabel` there (missing pieces,
  and countries by the browser's names, `core/countries.ts`, ADR-0020); fixed text in the templates; sentences built from data in the `core/`
  module of their screen (tested there) or in the view when used once. Code, comments and
  docs are English.
- **Fixed markup goes in the view's `.html` template** (ADR-0012): mark with `data-slot` the
  places the script fills, use `<template data-slot="…">` for repeated items, register the
  file in `loadTemplates` (`main.ts`, path under `js/` without `.html`), and fill it with
  `render('views/…')` from `core/template.ts` (`text`, `href`, `attr`, `prop`, `toggle`,
  `on`, `show`, `add`, `clear`, `append`, `replace`, `mount`). Values go in only as text,
  attributes or properties; never put data into `innerHTML`. Call `show(…, false)` last on
  a slot: it removes the element. In CSS, remember that `<template>`s are children of their
  list slot (`:last-child`, `:empty`).
- Markup that depends on the schema (fields, filters, columns) is built with
  `el(tag, attrs, ...children)` from `core/dom.ts`: `null`/`false`
  children are skipped, `on…` attributes become listeners. The browser's own `append`,
  `after` and `replaceChildren` do **not** skip `null` (it would show as the text "null"):
  filter first (`.filter(Boolean)`) when calling them.
- Everything about columns, vocabularies and media types comes from the schema
  (`state.schema`, `core/model.ts`); never hard-code them.
- Writes go through `api()`/`postJSON()` (`core/api.ts`) and their failures through
  `handleWriteError()` (`components/errors.ts`). Both call the `onWrite` listeners after a
  success (the sync bar counts the local changes again); `onReport` (`components/status.ts`)
  is called with each new validation report.
- Endpoints that write and are not protected by `If-Match` (uploads, requests) need the
  `X-Media-Shelf` header (ADR-0007).

## Recipes

**Add a list filter** (e.g. by publisher):
1. `core/listview.ts`: add the field to `LIST_FILTERS` if it is a list column (it gets a
   multi-select and a URL parameter for free), or add a key to `parseView`/`viewQuery`, a
   condition in `matches()` and its chip in `activeFilters()` for anything else (plus its
   control in `views/collection.html`/`.ts`), with tests in `web/test/listview.test.ts`.
2. Document the new parameter in ADR-0005's list and the README.

**Add a screen** (e.g. `/stats`):
1. `views/stats.html` with its markup and `views/stats.ts` exporting `renderStats()`;
   add `'views/stats'` to `loadTemplates` in `main.ts`; its logic in `core/stats.ts` with
   tests in `web/test/stats.test.ts`.
2. `core/urls.ts` → `parseRoute`: map the path to a `kind`.
3. `router.ts`: call `renderStats()` for that kind; `views/nav.ts`: add the link.
4. Styles in the `css/` file of its area (or a new one linked from `index.html`).

**Add an endpoint:**
1. The logic in its package (`store`, `photos`, `requests`…), with a test there.
2. A handler in the `internal/api` file of its area and the route in `api.go` (`New`), plus
   its line in the package comment and the README's API table.
3. A test in `internal/api`.

**Change the data model:** not here. Columns and rules change in `media-shelf` through an ADR
there; this code reads them from `schema.json` and only changes when a change needs new
behaviour (a new column type, a new cross-field rule).

## Checking a change

- `gofmt -l .` prints nothing; `go vet ./...` and `go test ./...` pass. Tests use
  `testdata/project/` (a small copy of a schema and a data folder) and go-assert
  (`assert.Equal(t, want, have)`, ...); a local `must(t, err)` stops a test whose set-up
  failed.
- Tests that need an external tool are tagged `integration` and left out of `go test ./...`:
  today, the sync against real git (`internal/remote/git_test.go`, `internal/api/sync_git_test.go`).
  Run them with `go test -tags integration ./...` after changing syncing. The other tests
  replace the commands with a scripted runner (`remote.NewWith`).
- In `web/`, `npm run check` (types) and `npm test` pass (ADR-0013, ADR-0018). These tests
  cover the logic in `core/` with Node's built-in runner; `fixture.ts` has a small schema,
  `resetState()`, to call before each test, and typed builders of test data (`items`,
  `request`, `photo`…).
- `npm run build` comes before compiling an executable to try: Go embeds `web/static/js/`
  (it compiles without it, but `serve` then refuses to start). Put the calculations of a view in a `core/` module and test
  them there; the view only fills its template.
- The drawing of the views has no automated tests. After a change, open the screens it
  touches, in light and dark mode, and try Back/Forward and a reload on them; watch the
  browser console for errors.
- Rebuild both binaries in `dist/` (commands in the README).
