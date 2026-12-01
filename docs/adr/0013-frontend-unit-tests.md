# ADR-0013: Unit tests for the frontend with Node's built-in runner

- **Status:** Accepted
- **Date:** 2026-11-15

## Context

The Go code has unit tests; the interface had none in the repository (ADR-0009 left it to
checking the screens by hand). Its logic (URL parsing, data-model questions, the figures of
the summary) was mixed with building the page inside the views, which cannot run outside a
browser.

## Decision

1. **Node's built-in runner** (`node:test` and `node:assert`), no third-party packages:
   `node --test "web/test/*.test.js"`. Node is a development tool, like Go: it is not needed
   to build or run the application, and nothing in `web/static` depends on it. Requires
   Node 22 or later (ES modules without a `package.json`).
2. **Tests live in `web/test/`**, outside `web/static`, so they are not embedded in the
   binary. They import the modules under test by relative path. `fixture.js` holds a small
   schema of their own and `resetState()`, which puts `core/state.js` back as it is on load
   before each test.
3. **What is tested is the logic, not the drawing:** modules that do not touch the DOM
   (`core/`, except `template.js` and the DOM parts of `dom.js`). Calculations a view needs are
   moved to such a module, so the view only puts them into its template: `summary.js`,
   `listview.js` (a collection's list), `queue.js`, `proposals.js`, `photos.js` and `item.js`,
   besides `dom.js`, `model.js` and `urls.js`.
4. **No simulated DOM** (jsdom, happy-dom): they are third-party packages, and they do not
   prove that a real browser behaves the same. Drawing is still checked in a browser.

## Alternatives considered

- *A test framework* (Jest, Vitest, Mocha): more features (snapshots, watch mode), but
  third-party code against ADR-0001 and ADR-0010; `node:test` covers what is needed.
- *Tests running in the browser* (a test page served by the binary): no Node needed, but
  test code embedded or served by the application, and no command to run them all.
- *Keep checking by hand*: no new tool, but no protection against regressions in the logic.

## Consequences

- `node --test "web/test/*.test.js"` must pass before delivering, next to `go test ./...`.
- Logic leaves the views: they become thinner, and modules in `core/` grow.
- `core/state.js` is one shared object: a test that changes it without `resetState()` can
  affect the next ones.
- The drawing of the views has no automated test in the repository; it is checked in a
  browser.
