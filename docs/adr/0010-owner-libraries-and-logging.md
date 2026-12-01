# ADR-0010: The owner's Go libraries, and logging

- **Status:** Accepted (points 2, 3 and 5 amended by ADR-0011)
- **Date:** 2026-11-10
- **Amends:** ADR-0001 (standard library only)

## Context

ADR-0001 allowed only the Go standard library. The owner maintains three Go libraries of his
own and wants this project to use them, both to benefit from them and to shape them with a
real consumer:

- `github.com/Rafael24595/go-assert`: assertions for tests (`assert/test`);
- `github.com/Rafael24595/go-log`: asynchronous logging to the console and to files;
- `github.com/Rafael24595/go-web`: an HTTP router with OpenAPI documentation.

They bring third-party code in transitively (go-web pulls the swaggo and go-openapi
packages, `gopkg.in/yaml.v3` and several `golang.org/x` modules) and require Go 1.25.5.

Before this change the server logged with the standard `log` package to the console only. When
the executable is started with a double-click the console window is the only record, and it
is gone when the window closes, so a failed notifier or a photo that could not be moved left
no trace.

## Decision

1. **Allowed dependencies:** the owner's libraries (`github.com/Rafael24595/*`) and what they
   require. Nothing else; adding any other module needs an ADR. The frontend is unchanged: no
   npm, no build step, no CDN. Still no Python.
2. **Go 1.25.5** is the minimum version (what the libraries require). `go.sum` is committed
   once `go mod tidy` has been run.
3. **Tests use go-assert** (`assert "github.com/Rafael24595/go-assert/assert/test"`) for the
   checks. Set-up steps whose failure makes the rest of the test meaningless keep a local
   `must(t, err)` helper that stops the test: go-assert's assertions report and continue.
4. **Logging uses go-log**, through `internal/logging`:
   - the console always; with the new optional configuration key **`log_dir`** (relative to
     the configuration file, like the other paths), also one text file per run,
     `log-media-shelf-ui-<timestamp>.log`;
   - a `log_dir` that cannot be created is reported and the server continues on the console;
   - the HTTP server's own error log goes to the same logger (category `WARNING`);
   - Ctrl+C, and on Windows closing the console window, stop the server cleanly so the
     logger writes what it still holds before the process ends.

   The rest of the code logs with go-log's package functions (`log.Errorf`,
   `log.Warningf`, ...). Subcommands other than `serve` print their results and do not log.
5. **go-web replaces `net/http`'s `ServeMux` in `internal/api`**, with the routes documented
   for OpenAPI, once a go-web version that the review of v0.11.0 asked for is published: a
   router with its own `ServeMux` (v0.11.0 registers on the process-wide default one, so two
   routers, e.g. in tests, collide), headers written before the status line (v0.11.0 sends
   JSON as `text/plain`) and `Handler()` to mount it on a server listening on 127.0.0.1
   only. The local-only checks, `If-Match` and the `X-Media-Shelf` header keep their current
   behaviour. Until then `internal/api` stays on the standard library.

## Alternatives considered

- *Keep the standard library only* (ADR-0001): no transitive code, but the owner wants to use
  and evolve his libraries here.
- *Vendor the dependencies* (`go mod vendor`): builds without network, at the cost of
  thousands of files in the repository; not needed while `proxy.golang.org` is reachable.
- *Log to a file next to the executable by default*: convenient, but a location the owner did
  not choose (CLAUDE.md rule 6), so the file is opt-in through `log_dir`.

## Consequences

- The build needs network once (`go mod download`) and Go 1.25.5 or later.
- The dependency tree is no longer reviewable at a glance; `go.mod` lists it and `go.sum`
  pins it.
- Log files accumulate in `log_dir`, one per run; go-log has no rotation, so old files are
  removed by hand.
- go-log keeps records in memory until it writes them: a crash (not a normal stop) can lose
  the last lines.
