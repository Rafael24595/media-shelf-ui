# ADR-0005: The UI state lives in the URL

- **Status:** Accepted
- **Date:** 2026-11-10

## Context

The interface used hash routes (`#/c/movie/MOV-0012`) for the screen and the open item only.
Search, filters, order, page and page size lived in memory: a reload lost them, Back/Forward
did not undo them, and a useful view (e.g. "Switch games not played") could not be
bookmarked or opened in another tab.

## Decision

- **Real paths with the History API**, not hash routes:

  | URL | Shows |
  |---|---|
  | `/` | Summary |
  | `/<collection>` | A collection; `<collection>` is its data file name without `.csv`, with `-` for `_` (`/movies`, `/video-games`, `/books`, `/series`) |
  | `/<collection>/<id>` | The same list with that item open in the drawer |
  | `/queue` | Review queue |
  | `/validate` | Validation report |
  | `/photos` | Photos (added by ADR-0007) |
  | `/proposals` | Review requests and proposals (added by ADR-0008) |

  Any other path shows a "not found" view.
- **Collection query parameters** (all optional): `q`; `in` (repeated: the columns `q`
  looks in, any text column of the media type; without it, id, titles, creator, tags,
  genres and notes); `consumed` and `reviewed`
  (`true`/`false`); `incomplete=1`; `queued=1`; one repeated parameter per list filter
  (`formats`, `platform`, `genre`, `tags`, `missing_items`) plus `<field>_match=all` for
  "all of them"; `sort` (a list column) and `order=desc`; `page` (1-based); `size` (any
  positive integer; the selector also offers 50/100/250/500).
- **Queue parameters:** `q`, `status` (`open` by default, `resolved`, `discarded`, `all`),
  `reason`, `media` (collection slug).
- **Defaults are omitted.** A parameter that is absent takes its default; an invalid one
  (unknown column, non-numeric page, `consumed=maybe`…) is ignored and removed from the URL.
  A filter value that no row has is kept and shown as a removable chip, so a stale bookmark
  explains its empty list instead of silently showing everything.
- **History:** changing screen, opening an item and changing page add a history entry;
  typing in the search box, changing filters, order or page size replace the current one,
  so Back is not flooded by intermediate states.
- **Drawer:** closing an item opened from the list (✕, Cancelar, Esc, click outside) goes
  back in history, so it ends exactly where Back would. While the form has unsaved changes,
  leaving it (closing, Back, a link, reloading or closing the tab) asks for confirmation.
- **Navigation bar:** each collection link remembers the last query used for it in the tab,
  as the in-memory state did before; "Limpiar filtros" returns to the defaults.
- **Server:** every GET without a file extension outside `/api/` returns `index.html`;
  unknown `/api/` paths and missing static files are still 404. Assets are referenced with
  absolute paths.
- **Item addresses reached from elsewhere** (a related id in the review queue, a bookmark):
  when the item is in the filtered list, the list moves to the page holding it and scrolls
  to its row. The row of the item last opened stays highlighted.
- **The summary links to filtered views:** every figure of the summary (formats, platforms,
  consumed, reviewed, incomplete, genres, missing pieces, queue reasons) opens its view with
  only that filter, discarding the filters used before in that view.
- Old `#/…` addresses are redirected to the new paths on load.
- The row selection used for bulk actions is not part of the URL.

## Alternatives considered

- **Keep hash routes and add the query to the hash.** No server change, but URLs are uglier
  and links cannot be opened in a new tab as cleanly; rejected.
- **Remember the state in `localStorage`.** Survives reloads but not Back/Forward, cannot be
  bookmarked per view and is invisible; rejected.

## Consequences

- Reload, Back/Forward, bookmarks and ctrl/middle click (new tab) work for every view.
- More code in `app.js` (parsing, serializing and normalizing the state; guarding unsaved
  changes) and one more server rule, covered by `internal/api` tests and a browser test.
- The URL is now an interface: renaming a parameter or a collection's data file breaks
  existing bookmarks, so such changes need an ADR.
