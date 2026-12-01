# ADR-0001: Go server with embedded vanilla web UI

- **Status:** Accepted (data location handling amended by ADR-0002; dependencies amended by ADR-0010)
- **Date:** 2026-11-10

## Context

The owner wants a visual interface to browse and manage the media-track CSV files, with no
Python and no third-party libraries. A browser-only page would need the File System Access
API to write local files (Chrome/Edge only) and would duplicate CSV handling and validation in
JavaScript, next to the Python validator of the data project.

## Decision

- A single Go executable built with the standard library only:
  - `serve` (default): local HTTP server on `127.0.0.1:8737`, a small JSON API over the CSV
    files, and the UI embedded with `go:embed`; it opens the default browser;
  - `validate`: the reference validator of the data project (replaces `scripts/validate.py`,
    see ADR-0006 in media-track).
- The UI is plain HTML, CSS and JavaScript (ES modules, no build step, no dependencies).
- The data model is read at runtime from `media-track/schema/schema.json`.
- Write safety:
  - every file has a version (modification time + FNV-64 hash of its content); writes must
    send the version they are based on (`If-Match`) and are refused with 409 if the file
    changed on disk;
  - changed rows are validated with the same rules as the validator before writing; any error
    refuses the write (422 with the issues);
  - files are written to a temporary file in the same folder and renamed over the original;
  - unchanged rows are re-encoded byte-identically (minimal quoting, LF), so diffs only show
    real changes.
- The server only accepts requests whose Host is `127.0.0.1`, `localhost` or `[::1]`.

## Consequences

- Any browser works; distribution is one `.exe` (plus a Linux build for automation).
- Building requires Go, the executable does not.
- One validator (Go) serves the UI, the command line and Claude's workflows.
- New cross-field rules require Go code and tests; vocabulary and column changes only need
  `schema.json`.
