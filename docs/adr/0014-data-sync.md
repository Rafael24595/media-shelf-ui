# ADR-0014: Syncing the data folder with configured commands

- **Status:** Accepted
- **Date:** 2026-11-16
- **Amended:** 2026-12-01 (`--autostash` in `publish` and `pull`)

## Context

The data lives in a git repository on GitHub (media-shelf-data). After changing it in the
interface, publishing meant leaving the application (a terminal, or asking Claude to
commit and push), and nothing told the owner that another machine had pushed changes.

As with the notifiers (ADR-0008), the application must not depend on a particular tool:
git today, perhaps another tool or a script later.

## Decision

1. **An optional `sync` section in the configuration** describes five actions, each a list
   of commands run in `dir` without a shell, in order, stopping at the first that fails (a
   step written as `{"run": [...], "may_fail": true}` does not stop it):
   - `ready`: exits with 0 when the folder can be synced;
   - `changes`: each non-empty line it prints is a local change not published;
   - `incoming`: each non-empty line it prints is a remote change not downloaded;
   - `publish`: publishes; `{message}` in an argument becomes a summary
     (`Update data from media-shelf-ui (N changes)`);
   - `pull`: downloads;
   - `recover` (optional): runs when `publish` or `pull` fails, to leave the folder as it
     was (a rebase stopped by a conflict).

   Counting lines is the whole contract between the application and the tool: `git status
   --porcelain`, `git log --oneline` and most tools can print one line per change.
2. **Nothing is shown unless it can work:** without `sync`, or while `ready` fails (not a
   repository, no upstream branch), the interface shows nothing. The exception is a folder
   that stops being ready after an action failed: the warning stays, since hiding it would
   hide that something went wrong.
3. **Publishing is manual**: a `Publicar (N)` button in the top bar while there are local
   changes. It is refused while the data has validation errors (the page disables it; the
   server checks again). While it runs, writes are refused with `409 syncing`, so what is
   published is what is on disk.
4. **Remote changes** are looked at on start, on coming back to the tab and every 10
   minutes (`incoming` may use the network; the local count runs after every write).
   They show as `N cambios remotos`, with a `Descargar` button **only when there are no
   local changes**: with changes on both sides, publishing brings the remote ones (the
   recommended `publish` rebases), so there is a single path. While downloading, reads and
   writes wait; then the page reads everything again.
5. **One action at a time**; a second one gets `409 busy`. Each action has a time limit
   (`timeout_seconds`, default 120). Commands get no input, so one that asks for a password
   fails instead of hanging: credentials must come from the tool's own helper.

Recommended configuration for a git repository whose data is under `data/`:

```json
"sync": {
  "dir": "E:\\path\\to\\media-shelf-data",
  "ready": [["git", "rev-parse", "--abbrev-ref", "@{u}"]],
  "changes": [["git", "status", "--porcelain", "--untracked-files=all", "--", "data"], ["git", "log", "--oneline", "@{u}..HEAD"]],
  "incoming": [["git", "fetch", "--quiet"], ["git", "log", "--oneline", "HEAD..@{u}"]],
  "publish": [
    ["git", "add", "--", "data"],
    { "run": ["git", "commit", "--quiet", "-m", "{message}"], "may_fail": true },
    ["git", "pull", "--rebase", "--autostash", "--quiet"],
    ["git", "push", "--quiet"]
  ],
  "pull": [["git", "pull", "--ff-only", "--autostash", "--quiet"]],
  "recover": [{ "run": ["git", "rebase", "--abort"], "may_fail": true }]
}
```

`changes` also counts commits not pushed, so a publish whose push failed is offered again;
`commit` may fail because there may be nothing new to commit in that case. Only `data/` is
added: other files of the repository are never published by the application.

`--autostash` lets both actions run when the owner has changes not committed outside
`data/`: git refuses to rebase with any change in the working tree, and to update a file
changed locally. git stores them, runs, and restores them, still not committed. If the
remote changed the same lines, git leaves that file in conflict and the change in the stash
(`git stash list`); the data is published anyway, and the next sync fails until the owner
resolves it.

## Consequences

- Publishing and checking need no terminal and no Claude; the application still knows
  nothing about git.
- **Conflicts are not resolved by the application.** git merges CSV files by lines: when
  both sides change the same row (or neighbouring rows), the rebase stops. `recover` aborts
  it, so the data files never keep conflict markers; the local commit and the remote changes
  both remain, the warning shows git's output, and the owner resolves it outside (git, or
  Claude). A merge that understands rows by id would avoid most of these, at the cost of
  writing and maintaining it; not done until conflicts prove frequent.
- Without `recover`, a failed rebase leaves the folder mid-rebase, `ready` fails and only
  the warning is shown. The recommended configuration includes it.
- The counts are as good as the commands: a `changes` command that prints extra lines
  overcounts. The commands are the owner's, like the notifiers.
- Writes refused during a publish (a few seconds) must be repeated; the page says so.
- The recommended configuration is checked against real git by the tests tagged
  `integration`, which are slow and run on demand (`go test -tags integration ./...`); the
  rest of the tests use a scripted runner instead of commands.
