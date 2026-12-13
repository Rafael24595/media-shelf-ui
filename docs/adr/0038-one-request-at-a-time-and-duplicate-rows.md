# ADR-0038: One request at a time for the same photos, and duplicate rows said before applying

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amends:** ADR-0008 (review requests and proposals)

## Context

Two catalog requests for the same photo were sent eleven seconds apart (REQ-20261213-190704
and REQ-20261213-190715), and both reviewers proposed the same six games. Nothing stopped the
second request: creating one did not look at the others. Applying the second proposal would not
have added the games twice, since the store refuses a row with the same original title and year
as another (one row per title), but the proposal showed every operation as fine and only said
so when applied, as six "invalid" results; and the reviewer's work was spent for nothing.

## Decision

### 1. A photo or entry is asked about once at a time

- A **catalog** request whose photos include one that an **active** catalog request already has
  (pending, in progress, or with a proposal not applied or rejected yet) is refused; so is a
  **review** request for an entry an active review request already has. Wish and other requests
  are never held back. The answer is 409, naming each photo or entry and its request.
- Creations are taken one at a time, from looking at the other requests to writing the new one,
  so two sent together (a double click, two tabs) cannot both pass.
- The request form says it before sending: such photos start left out, cannot be chosen and
  name their request; photos chosen before (from the Photos page) or entries that are busy keep
  the form from being sent, with the reason.
- To ask again, the owner applies or rejects the active request, or waits for its reviewer;
  a stalled one can be marked failed (media-shelf ADR-0016), which ends it.

### 2. Duplicate rows are said before applying

The check of a proposal reports an `add_row` as **duplicate** when the store would refuse it:
a row of the same media type with the same original title (folded: case, accents and
punctuation ignored) and year exists, or an earlier `add_row` of the same proposal adds one.
Like a conflict, it cannot be chosen, and its message names the row. The check and the store
use the same rule (`store.DuplicateOf`), so what the card says is what applying finds.

## Consequences

- The same photos cannot be catalogued twice at once, whoever sends the second request.
- A request that stays with its reviewer holds its photos until it ends; a stuck one is
  released by marking it failed.
- A proposal that repeats rows shows it before anything is applied; a second copy of a title
  is still added to its row by hand or by an `update_row` (media-shelf ADR-0025).
- Requests written by other means (a reviewer writing a file) are not checked when written,
  only when their proposals are checked.
