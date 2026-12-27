# <img src="web/static/favicon.svg" width="32" height="32" alt=""> media-shelf-ui

Local web interface and validator for a **media-shelf** inventory
(movies, video games, books, technical books and series kept as CSV files).

- **One executable.** Go, with only the owner's own libraries (go-assert, go-log, go-web) and
  what they require (ADR-0010); the UI is plain HTML, CSS and JavaScript embedded in the
  binary. No npm, no Python.
- **Works on the real files.** It reads and writes the CSV files of a `media-shelf-data`
  folder directly and takes the data model from `media-shelf`'s `schema.json`, so schema changes
  (ADRs in media-shelf) are picked up without changing this code, as long as they only touch
  vocabularies or columns.
- **Nothing hard-coded about locations.** Where the data and the schema live is configuration
  (ADR-0002).
- **Safe writes.** Every change is validated before it is written, files are replaced
  atomically, and a write is refused if the file changed on disk since it was loaded
  (e.g. Claude added rows meanwhile) or if the data folder's manifest (`shelf.json`) declares a
  schema version other than the schema's (ADR-0004).

## Use

1. Configure once where the data and the schema are (writes `config.json` next to the
   executable):

   ```text
   media-shelf-ui init -data E:\path\to\media-shelf-data\data -schema E:\path\to\media-shelf\schema\schema.json -photos E:\path\to\media-shelf-data\.source
   ```

2. Double-click `media-shelf-ui.exe`. It starts a local server on `http://127.0.0.1:8737/` and
   opens the browser. Close the console window (or press Ctrl+C) to stop it.

```text
media-shelf-ui [serve]  [-config FILE] [-data DIR] [-schema FILE] [-addr HOST:PORT] [-no-browser]
media-shelf-ui validate [-config FILE] [-data DIR] [-schema FILE] [-json]
media-shelf-ui init     -data DIR -schema FILE [-addr HOST:PORT] [-o FILE] [-force]
media-shelf-ui config   [-config FILE]
media-shelf-ui version
```

### Configuration (ADR-0002)

```json
{
  "data_dir": "E:\\path\\to\\media-shelf-data\\data",
  "schema_file": "E:\\path\\to\\media-shelf\\schema\\schema.json",
  "photos_dir": "E:\\path\\to\\media-shelf-data\\.source",
  "addr": "127.0.0.1:8737",
  "open_browser": true,
  "log_dir": "E:\\path\\to\\media-shelf-ui\\logs",
  "theme": "system"
}
```

`theme` is the interface's look when the browser has not chosen one (ADR-0024): `system`
(light or dark as the operating system says, the default), `light`, `dark`, `win95`, `xp`,
`win7`, `aero`, `system6`, `platinum`, `ubuntu`, `dos`, `terminal`, `amber`, `gameboy`,
`solarized-light`, `solarized-dark`, `sepia` or `contrast`. The selector in the top bar
changes it at once and the browser remembers its choice; the configured theme is marked ★
there, and choosing it goes back to following this setting.

`low_cover_pixels` (optional, 1000 by default) is the length of a cover's longer side under
which the Cover filter counts its resolution as low (ADR-0039).

`covers.search` (optional) adds, in an item's images, a link that searches the web for its
cover in a new tab, to save and upload by hand (ADR-0046); without it there is no link. Its
address holds `{query}` where the search goes:

```json
"covers": {
  "search": { "name": "Google Images", "url": "https://www.google.com/search?tbm=isch&tbs=isz:l&q={query}" }
}
```

It opens in a new tab; with `"open": "window"` it opens instead in a window of its own,
`"width"` × `"height"`, at the left of the screen (the drawer is on the right), the same
window for every search. Each is
pixels (`800`) or a share of the screen (`"40%"`); `"40%"` × `"100%"` by default.

`phone_access` opens a second, limited and encrypted listener for a phone on the home
network (ADR-0033): it can read the collection, the queue, the wishlist, the photos and the
review requests with their proposals (ADR-0035), and send photos to `pending/` or for a
review-queue entry; nothing else. Proposals are applied or rejected on the computer. Off unless set:

```json
"phone_access": { "addr": "0.0.0.0:8738" }
```

Its code, a local certificate authority limited to the home network (ADR-0057) and the
certificate it signs are kept in the folder `phone-access` next to the configuration file,
made when missing; the certificate is made again when it is about to expire or does not name
one of the computer's private addresses. Install the authority once on the phone, from
`/ca.crt` on the phone's address, as a CA certificate: the page then opens with no warning
and, away from home, shows the lists as last seen at home, with their covers (ADR-0058,
ADR-0059). Chrome can then install it as an app, from its menu (ADR-0060). **Phone access**, in the
settings menu (⚙, on the computer only), shows the QR code to scan, the address and the code
to type instead, the authority's and the certificate's fingerprints and a button for a new
code. Each phone that
gives the code gets a key of its own (ADR-0034), kept hashed in `phone-access/devices.json`:
the panel lists the phones signed in, to rename or sign out, and pauses the whole access
until resumed (`phone-access/paused`). A new code lets no new phone in with the old one; the
phones signed in stay in. Windows asks once to let the program
through its firewall: allow it on private networks only.

Optionally, `notifiers` lists the reviewers that can be asked for a catalog or a review
(ADR-0008). Each one is a command (run without a shell; `{request}` becomes the request
file's path and the request JSON arrives on standard input) or a URL the request JSON is
POSTed to. Nothing else is ever run, and without notifiers the interface offers no
notification at all:

```json
"notifiers": [
  { "name": "My reviewer", "command": ["C:\\tools\\review.cmd", "{request}"], "timeout_seconds": 900 },
  { "name": "Review service", "url": "http://127.0.0.1:9000/review" }
]
```

A command notifier inherits the interface's environment. When it runs Claude Code, it
signs in one of two ways:

- **The interactive login** (`claude auth login`). When it expires, the request fails with
  "Failed to authenticate"; sign in again in a terminal and press Retry on the request.
- **A long-lived token** for unattended jobs: create it with `claude setup-token` and set
  it in `CLAUDE_CODE_OAUTH_TOKEN`, as a user environment variable, never in
  `config.json`. Restart the interface so the notifier sees it; remove the variable and
  restart to go back to the login.

Optionally, `sync` publishes the data to its remote copy and shows the remote changes not
downloaded yet (ADR-0014). Each action is a list of commands run in `dir` without a shell;
the counts are the non-empty lines `changes` and `incoming` print. Without it, or while
`ready` fails (for git: not a repository, or no upstream branch), the interface offers no
syncing at all. The recommended configuration for git is in ADR-0014; in short:

```json
"sync": {
  "dir": "E:\\path\\to\\media-shelf-data",
  "ready": [["git", "rev-parse", "--abbrev-ref", "@{u}"]],
  "changes": [["git", "status", "--porcelain", "--untracked-files=all", "--", "data"], ["git", "log", "--oneline", "@{u}..HEAD"]],
  "incoming": [["git", "fetch", "--quiet"], ["git", "log", "--oneline", "HEAD..@{u}"]],
  "publish": [["git", "add", "--", "data"], { "run": ["git", "commit", "--quiet", "-m", "{message}"], "may_fail": true },
              ["git", "pull", "--rebase", "--autostash", "--quiet"], ["git", "push", "--quiet"]],
  "pull": [["git", "pull", "--ff-only", "--autostash", "--quiet"]],
  "recover": [{ "run": ["git", "rebase", "--abort"], "may_fail": true }]
}
```

Optionally, `images_dir` keeps the images of each item, one folder per id with the cover
named `cover.<ext>` (ADR-0015); for example `media-shelf-data\.images`, ignored by git. It
is created on start if the folder that should contain it exists. Without it, the interface
shows no images. With it, each item's drawer shows its images, lets you upload more, choose
the cover and, when `covers` is configured, look up a cover; nothing is downloaded until you
pick one; an upload never chooses the cover by itself (ADR-0030). The tables mark the items
that have a cover with a small icon after the title; hovering over the title shows it
(ADR-0017). WebP images get no thumbnail (the system cannot reduce them): they are shown as
they are, and uploading one says so (ADR-0030).

Every photo and item image has a small copy for the grids, kept in `.thumbs/` inside
`photos_dir` and `images_dir` and made in the background: at start-up, after an upload and
whenever a list shows a file copied or changed by hand (ADR-0019). The full-screen viewer
shows it at once and the original as soon as it has loaded. Each cover also has a smaller
one for the phone's list, in `.thumbs-list/` inside `images_dir` (ADR-0059). Both folders can
be deleted at any time.

Optionally, `covers` chooses where covers are looked up for each media type, in the order
they are shown (ADR-0016). Only the media types listed with at least one source offer the
lookup; without `covers` there is none. Sources: `wikipedia` (movies, series, video games;
no key), `openlibrary` (books and technical books; no key) and `tmdb` (movies and series).
TMDB needs a key, read from the environment variable named in `api_key_env`, never written in
the file; without it, TMDB is left out with a warning. `language` puts the posters in that
language first:

```json
"covers": {
  "order":   { "movie": ["tmdb", "wikipedia"], "series": ["tmdb", "wikipedia"],
               "video_game": ["wikipedia"], "book": ["openlibrary"],
               "technical_book": ["openlibrary"] },
  "sources": { "tmdb": { "api_key_env": "TMDB_API_KEY", "language": "es" } }
}
```

On Windows, `setx TMDB_API_KEY <key>` stores the variable for new consoles. `media-shelf-ui
config` shows the sources in use for each type.

Only `data_dir` and `schema_file` are required. `photos_dir` (the data repository's
`.source/` folder, ADR-0006) is optional: with it the review queue shows the photos and moves
review photos to `review/processed/` when their entries are closed. `log_dir` is optional
(ADR-0010): the server always logs to the console and, with it, also writes one file per run
there (`log-media-shelf-ui-<timestamp>.log`; old files are not removed). Relative paths are resolved against the
configuration file's folder. The file is looked for in this order (first match wins):

1. `-config FILE`
2. the file named by the `MEDIA_SHELF_UI_CONFIG` environment variable
3. `config.json` next to the executable
4. `<user config dir>/media-shelf-ui/config.json` (`%AppData%\media-shelf-ui\config.json` on Windows)

`-data`, `-schema`, `-photos` and `-addr` override the file, so scripts can run without one.
`media-shelf-ui config` shows the settings in use and where they come from; the UI shows them
in the Validation screen. `config.json` holds personal paths and is not committed; see
`config.example.json`.

### Validation

`validate` is the reference validator of media-shelf (ADR-0006 there). It also checks that the
data folder's manifest (`shelf.json`) declares the schema's version (ADR-0004). It exits with
code 1 when there are errors; `-json` prints a machine-readable report.

### What the interface does

| Screen | Purpose |
|---|---|
| Summary | Totals per media type, consumed and reviewed percentages, formats/platforms, missing pieces, open review-queue entries by reason, wanted wishes by priority, top genres. Every figure opens its list with only that filter applied. |
| Movies / Video games / Books / Technical books / Series | Searchable, sortable table; “Search in” chooses the columns the search looks in (by default id, titles, creator, actors, countries, tags, genres and notes; a country is found by its code or its name, in English or Spanish). Filters combine: format, platform, genre, tag, missing pieces and country accept several values each (matching *any* or *all* of them), and different filters are combined with AND; active filters are listed as removable chips. The column headers and the pager (result count, first/last, direct page number, page size) stay visible while scrolling. Click a row to open its form (countries are typed by name or code and shown by name, ADR-0020); select rows to mark them as reviewed in bulk. "+ Add" creates a row with the next id. |
| Item form | Every column of the schema with the right control (chips, checkboxes, the condition scale…), in sections: Images, Edition, Content, Personal and Copy. With several formats (in video games, several platforms), Copy can be split into copies (a format or platform alone, or several in one box), each with its condition, missing pieces and edition, and in video games what it is held in: Physical, Code in box, Digital (media-shelf ADR-0022, ADR-0024). A copy can be owned twice: *Another PS3 copy* adds a numbered one, PS3 #2, with its own condition and edition (media-shelf ADR-0025). The phone's record lists the copies the same way. Shows the open review-queue entries that mention the item. Validation errors appear next to the field. |
| Review queue | Open/closed entries filtered by status, reason and media type, with links to the related rows and thumbnails of their photos (full screen with zoom). Edit open entries (photos chosen from a thumbnail grid or uploaded); upload photos to an entry from its card (button or drag and drop); add rows from an entry (several in a row for box sets), linked to it automatically; mark the related rows of a `needs_check` entry as reviewed and resolve it in one step; resolve or discard with a resolution text; reopen closed ones; add new entries. Photos in `review/` named after an entry (`REV-0003_back.jpg`) appear on it; the others are listed as unassigned, to assign them to an entry (ADR-0006). A photo can be in several entries: «Add to entry…» in its full-screen view adds it to another open entry, a mark on the thumbnail and «Also in» in the view name the others, and the entry form offers the photos of other entries first; it is archived once no open entry has it (ADR-0027). The same picture uploaded again is not copied: the one already there is used; removing a photo named after an entry in its form renames it so that it leaves the entry (ADR-0029). |
| Wishlist | The titles wanted (media-shelf ADR-0019), filtered by status (wanted by default), media type and priority, most important first, with their links by site. Add and edit wanted wishes (the formats and platforms offered follow the media type); «I bought it» opens the new item's form filled in from the wish, and saving it creates the item and closes the wish in one step; discard the ones no longer wanted. A wanted wish that matches an owned item (same media type and title) says so, with a button to close it with that item; adding a wish that repeats one asks first (ADR-0022). With a notifier, «Ask …» sends a wish request (a note, pictures uploaded into `wishlist/`) and «Ask to complete» one about a wanted wish; the reviewer answers with a proposal (ADR-0023). |
| Photos | Photos waiting to be cataloged (`pending/`), with upload by button or drag and drop, and the other photo folders (the wishlist's pictures among them, never cataloged). Only with `photos_dir` (ADR-0007). Tick the pending photos to catalog (all by default, “Select all” to tick them again); the button sends those. A photo already in a catalog request still open shows it instead of its box («Cataloging», «Proposal ready», a link to the request) and cannot be chosen until that request ends (ADR-0038). A review request from the queue sends the entry's photos unless you leave some out in its form. A photo already in a catalog request still open, or an entry in an open review request, cannot be asked about again until that request ends (ADR-0038). Any photo can be moved to the trash (`.source/.trash/`, ADR-0037), from its thumbnail or its full-screen view: the entries that list it lose it (they are named before), and a request still undecided keeps it from being deleted. The trash, at the end, restores a photo to its folder or deletes it for good. |
| Proposals | Review requests and the proposals reviewers wrote for them (contract `media-shelf-request/1`, media-shelf ADR-0011; wish requests and the `add_wish`/`update_wish` operations, media-shelf ADR-0020): each operation with its reason, evidence and a before/after diff; apply the selected ones (conflicts, invalid ones and rows that would repeat an existing title and year are flagged and cannot be applied, ADR-0038; every row added or changed is left not reviewed, ADR-0036) or reject the proposal; history with the result of each operation. Shown when there are requests (ADR-0008). While a request waits for its reviewer, the page checks every 5 seconds and shows the proposal when it arrives; one whose reviewer stopped beating (`heartbeat_at`, 5 minutes) or, for a reviewer that does not beat, left with it for longer than the command notifiers' `timeout_seconds`, is shown as stalled and can be marked failed, to retry or delete it (media-shelf ADR-0016). |
| Validation | Configuration in use and full validation report (click the status badge in the top bar). |

Every view has its own address (ADR-0005), so reload, Back/Forward, bookmarks and opening in
a new tab keep it: search, filters, order, page and page size are in the query string, and an
open item is in the path.

```text
/movies?formats=DVD&formats=Blu-ray&consumed=false&sort=release_date&order=desc&page=2&size=50
/movies/MOV-0012?formats=DVD          the same list with MOV-0012 open
/video-games?platform=Nintendo%20Switch&platform_match=all
/books?q=planeta&in=publisher            search only in the publisher
/queue?status=all&reason=needs_check
/wishlist?priority=high                  the wishlist; /wishlist/WSH-0003 opens a wish
```

Parameters left out take their default value and invalid ones are ignored. Leaving an item
form with unsaved changes asks for confirmation.

Everything is in English: the interface, code, comments and documentation (ADR-0021). The
data keeps its own language rules (media-shelf `docs/csv-schema.md`).

## Build

Requires Go 1.27.4 or later and network access the first time, to download the
dependencies (ADR-0010, ADR-0011). To change one of those libraries at the same time, use a
Go workspace, never a `replace` in `go.mod`: `go work init . <path to go-web>` writes a
`go.work` (ignored by git) that makes the local copy win on this machine only. Before
pushing, check what everyone else gets with `GOWORK=off go test ./...`. After cloning,
or when `go.mod` changes:

```sh
go mod tidy   # resolves the dependencies and writes go.sum
```

```sh
scripts/build.sh                   # interface, tests and dist/media-shelf-ui[.exe] for this machine
scripts/build.sh --target linux/amd64   # another platform: dist/media-shelf-ui (e.g. a Linux VM)
scripts/build.sh --all             # every release platform, versioned names and checksums
scripts/build.sh --list-targets    # the release platforms and every one Go can target
scripts/build.sh --help            # the other options (--skip-tests, --version, --out)
go test -tags integration ./...    # also the sync against real git (slow, see below)
go vet ./...
```

`scripts/build.sh` needs bash (on Windows, Git Bash), Node 22 or later and Go. It first checks
that the executable compiles for every target, so a wrong one fails at once; then it compiles the
interface (`npm ci`, `npm test`, `npm run build` in `web/`), runs `go test ./...` and compiles
the executable stamped with the version in `go.package.yml`. The release workflow runs the
same script.

The tests tagged `integration` run the sync configuration ADR-0014 recommends against real git
repositories. They start many git processes, which takes about a minute on Windows, so
`go test ./...` leaves them out: run them after changing that configuration or the sync code,
and after updating git.

The interface is TypeScript in `web/src/`, compiled into `web/static/js/`, which the
executable embeds and git ignores (ADR-0018). Run `npm run build` in `web/` before compiling
the executable, and again after changing the interface (or keep `npx tsc --watch` running):
`go build` embeds what is in `static/js`. Go compiles and tests without it, but an executable
built without it refuses to start and says so. `scripts/build.sh` does all of this in order.

## API

All endpoints are JSON and only answer requests addressed to `127.0.0.1`/`localhost`.
Writes must send the file version they are based on in `If-Match`; the response returns the
new version.

The full reference, with every route, its parameters and the shape of each answer, is served
by the running instance at **`/swagger/`** (OpenAPI 3.0; the definition is at
`/swagger/doc.json`). It is generated from the routes and the types the handlers send
(`internal/api/docs.go`, `internal/api/types.go`, ADR-0011), so it is always that of the
running version.

Endpoints by area: `/api/info`, `/api/schema`, `/api/validate`; `/api/items/{media}` (rows);
`/api/queue` (review queue); `/api/wishlist` (wishlist, and buying a wish, ADR-0022); `/api/photos` (list, serve by name, upload); `/api/requests`
(review requests and proposals); `/api/sync` (publishing and downloading the data, ADR-0014); `/api/items/{media}/{id}/images` and
`/api/items/{media}/{id}/covers` (item images and cover lookup, ADR-0015, ADR-0016); `/api/covers` (every cover with its size, ADR-0039); `/api/deleted-images` (the images removed from the items, ADR-0041); `/api/thumbs` (cover thumbnails, ADR-0017, and `/small` after one for the phone's list, ADR-0059); `…/thumb` after a photo or an item image (its thumbnail, ADR-0019). Uploads and the request endpoints that change something need
the `X-Media-Shelf` header (cross-site protection, ADR-0007, ADR-0008).

`media` is a key of `media_types` in the schema (`movie`, `video_game`, `book`,
`technical_book`, `series`).
Errors: `409` conflict (file changed on disk), `412` data not migrated to the schema version,
`422` validation issues, `400` bad request, `404` unknown media type or id.

## Layout

```text
cmd/media-shelf-ui/   entry point: serve / validate / init / config / version
internal/config/      configuration file, flags and their precedence
internal/schema/      loads schema.json
internal/csvio/       CSV parsing, encoding (minimal quoting, LF) and atomic writes
internal/validate/    validator (port of the former validate.py)
internal/store/       read/write rules: versions, ids, validation before writing
internal/photos/      photo folder: list, find by name, save uploads, move settled photos (ADR-0006, ADR-0007)
internal/requests/    review requests: list, create, check and apply proposals (ADR-0008)
internal/notify/      runs a configured notifier (command or URL) for a request (ADR-0008)
internal/remote/      runs the configured sync actions of the data folder (ADR-0014)
internal/imagefile/   recognises images by their content and writes them safely
internal/images/      item images: one folder per id, cover, removal to .deleted, their thumbnails (ADR-0015, ADR-0017, ADR-0019)
internal/thumbs/      thumbnail cache of a folder: made ahead in the background, kept matching the files (ADR-0019)
internal/thumbnail/   reduces an image to a small upright JPEG with the standard library (ADR-0017, ADR-0019)
internal/covers/      cover lookup in configured sources: Wikipedia, Open Library, TMDB (ADR-0015, ADR-0016)
internal/api/         HTTP API, static files and UI routes (index.html for every view path)
web/static/           index.html, css/, js/ (native ES modules; embedded); see docs/architecture.md
web/test/             unit tests of the interface logic (node:test, not embedded)
testdata/project/     small copy of a schema (schema/) and data folder (data/) used by the tests
docs/architecture.md  map of the code: packages, modules, how a write travels, recipes
docs/adr/             architecture decisions of this project
```
