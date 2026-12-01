# ADR-0011: go-web serves the API

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR-0010 (points 2, 3 and 5)

## Context

ADR-0010 put off moving `internal/api` to go-web until a version fixed what the review of
v0.11.0 found. The owner fixed it in go-web and, while doing it, gave go-web what this project
needed to stop building its own `http.Server`:

- `NewRouterWithMux(nil)`: a router with its own `ServeMux`;
- `Context`, `ShutdownTimeout` and `OnListen`: `Listen` owns the server's lifetime: it stops
  cleanly when the context ends, and tells the caller the address it listens on;
- `WithReadHeaderTimeout` and the other `ServerOption`s;
- `Use(...Middleware)`: middlewares around every route (`func(http.Handler) http.Handler`),
  inside the built-in CORS handling;
- `swagger.OpenAPI3Viewer.Load(...OpenAPI3ViewerOption)`: the OpenAPI definition can be built
  in code or from embedded YAML, so a single executable needs no file next to it.

The same round brought go-assert v0.11, which splits assertions that report and continue
(`assert`) from those that stop the test (`require`), and go-log v0.5. go-web requires
Go 1.27.4.

## Decision

1. **Go 1.27.4** is the minimum version (amends ADR-0010 point 2).
2. **Tests use go-assert v0.11**: `assert` for checks, `require` for set-up steps and for
   checks whose failure makes the rest of the test meaningless, such as a size checked before
   indexing. The local `must` helpers are gone (amends ADR-0010 point 3).
3. **`internal/api` is a go-web router** (replaces ADR-0010 point 5):
   - `api.New` returns the `*router.Router`; `serve` starts it with
     `Context(signal).ShutdownTimeout(5s).OnListen(open the browser).Listen(addr,
     WithReadHeaderTimeout(10s))`. `Handler()` is only used by tests.
   - The Host check (DNS-rebinding guard) and `Cache-Control: no-store` are middlewares added
     with `Use`, so they cover every route, the static files included.
   - Handlers return `result.Result`: `JsonOk`/`JsonOks` for answers, `JsonErr` through one
     `failure(err)` that maps store and request errors to status codes. Photos are served
     with `FileOk`; the page shell writes its own response and returns `Continue`.
   - The request endpoints get the `X-Media-Shelf` check from a `requireHeader` wrapper at
     registration time instead of a call inside each handler.
   - The HTTP server's error log is go-web's: it goes to go-log as `WARNING`, as before, so
     `logging.ServerErrorLog` is gone.
4. **OpenAPI documentation at `/swagger/`** (definition at `/swagger/doc.json`):
   - every API route is registered with `RouteDocument`; its description, parameters and
     answers are in `internal/api/docs.go`;
   - the payloads are the request and response types of `internal/api/types.go`, the same the
     handlers encode, so the documentation cannot drift from what is sent; there are no
     `map[string]any` answers;
   - title, description, tags and version are set in code (`definition`), with the version
     of the executable;
   - 403 and 500 are documented once for `/api` (`RegisterGroup`);
   - the page and the definition go through the same middlewares as the API: localhost only,
     no cache. Swagger UI's files are embedded in the binary (no CDN);
   - `time.Time` is described as a `date-time` string with `DefineType`: it writes itself
     (`MarshalJSON`), so go-web would otherwise document it as any value;
   - the page shell is registered with `Route`, which go-web serves but leaves out of the
     documentation.
5. **Unpublished go-web:** until go-web publishes a version with `Use`, `go.mod` points to a
   sibling checkout (`replace github.com/Rafael24595/go-web => ../go-web`). The `replace` is
   removed and the published version required before a release.

## Alternatives considered

- *Keep `net/http`'s `ServeMux` and only use go-web's `Handler()`*: no change in behaviour,
  but go-web would only be a mux and `serve` would keep its own server, signal and shutdown
  code, which go-web now owns.
- *Adapt the handlers without changing them* (each one writes its response and returns
  `Continue`): less change, but the JSON and error encoding would stay duplicated next to
  go-web's.
- *No OpenAPI documentation*: a smaller binary (the Swagger UI files and the schema
  generator), but the routes would only be described in a comment that nothing checks.
- *Host check as a group contextualizer*: it exists in go-web, but it does not cover what is
  mounted directly on the mux; the owner added `Use` instead.
- *A `go.work` for the local go-web*: keeps `go.mod` clean, but a fresh clone would not build
  until someone wrote it; the `replace` is visible and is removed in one line.

## Consequences

- The executable grows from about 9 MB to about 25 MB: Swagger UI's files (11 MB, source
  maps included, embedded by `swaggo/files`) and the code that builds the definition.
- JSON responses are indented, with `Content-Type: application/json` (no `charset`, as JSON
  is always UTF-8); the page does not depend on either.
- A missing photo answers the JSON 404 of the other endpoints instead of a plain-text one.
- The server logs go-web's "listening at" line next to its own "open … (Ctrl+C to stop)",
  and the viewer one `SWAGGER` line per documented route at start-up.
- Swagger UI's "Try it out" cannot send `If-Match` or `X-Media-Shelf`, so writes tried from
  the page fail as documented.
- Until go-web is published, building needs go-web checked out next to this repository.
