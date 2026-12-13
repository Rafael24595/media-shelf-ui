# ADR-0008: Review requests, proposals and configurable notifiers

- **Status:** Accepted; one request at a time for the same photos, and duplicate rows checked, since ADR-0038
- **Date:** 2026-11-10

## Context

media-shelf ADR-0011 defines a request/proposal contract (`media-shelf-request/1`,
`docs/review-requests.md` there): reviewers do not change the data, they write proposals the
owner approves. This tool must show and apply proposals, and let the owner ask a reviewer for
work, without depending on any particular reviewer.

## Decision

1. **Requests live in `<photos_dir>/requests/`** (the data repository's `.source/requests/`).
   Without `photos_dir` there are no requests.
2. **Package `internal/requests`** lists and reads requests (keeping unknown fields when it
   rewrites one), creates new ones, checks a proposal against the current data and applies
   the operations the owner selects:
   - *check*: shape of each operation, `${ref}` defined by an earlier operation, `from`
     values equal to the current data (else *conflict*), and the row an `add_row` /
     `update_row` would produce validated against the schema (else *invalid*);
   - *apply*: in order, each through the store (validated, versioned, atomic); an operation
     whose reference was not created is *skipped*; the request becomes `applied` with a
     result per operation; `reject` closes it without changes;
   - closing entries moves their review photos (ADR-0006), and applying a `catalog` request
     moves its photos from `pending/` to `pending/processed/`.
3. **Notifiers are configuration only** (`notifiers` in the configuration file): a list of
   `{name, command | url, timeout_seconds}`.
   - `command`: run without a shell; `{request}` in an argument becomes the request file's
     path; the request JSON is sent on standard input; default limit 10 minutes.
   - `url`: the request JSON is POSTed to it; default limit 15 seconds.
   - They run in the background; the outcome (`ok`, last lines of output or HTTP status) is
     recorded in the request's `notifications`.
   No reviewer is named anywhere in the code; nothing typed in the interface is executed.
4. **Without notifiers, nothing to notify:** the interface shows no *Pedir catalogación* /
   *Pedir revisión* buttons and does not create requests (owner's choice: requests are made
   by a reviewer when the owner asks it directly). The *Propuestas* screen appears whenever
   there are requests, whoever created them.
5. **Interface:**
   - *Propuestas* (path `/proposals`, ADR-0005): open requests first; for a
     proposal, each operation with its reason, evidence and a diff (`from` → `to`), a
     checkbox (invalid and conflicting ones cannot be selected; operations depending on an
     unselected one are disabled), *Aplicar seleccionadas* and *Rechazar propuesta*; then the
     history with the result of every operation. Its count is in the navigation bar and in
     the summary.
   - Failed requests stay with the open ones, with their reason and, with notifiers,
     *Reintentar*: a new request with the same kind, photos, entries and note; the failed one
     gets `superseded_by` and moves to the history (`retry_of` in `POST /api/requests`).
   - Closed requests (applied, rejected, failed) can be deleted, one by one or by emptying
     the history, after a confirmation; open ones cannot (a reviewer may still be writing
     one; a proposal must be applied or rejected first). The applied changes stay in the data.
   - With notifiers: *Pedir catalogación* on the photos screen (all photos in `pending/`) and
     *Pedir revisión* on each open queue entry, with a note and, if there are several, the
     notifier to use.
6. **Cross-site protection:** request endpoints require the `X-Media-Shelf` header, as uploads
   do (ADR-0007).

## Alternatives considered

- *Hard-coding a reviewer* (e.g. launching a specific assistant): rejected by the owner; any
  reviewer is a configured command or URL.
- *Applying proposals in the reviewer.* That is writing directly again; applying in the
  interface keeps validation and the owner's choice in one place.

## Consequences

- The owner sees every change before it is made and can accept part of a proposal.
- A configured command runs with the owner's permissions: the configuration file is as
  sensitive as a script.
- Requests and their history are not committed (`.source/` is git-ignored); the applied
  changes are, through the data repository.
