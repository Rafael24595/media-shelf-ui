# ADR-0036: Applying a proposal leaves its rows unreviewed

- **Status:** Accepted
- **Date:** 2026-12-12
- **Follows:** media-shelf ADR-0023 (a change not made by hand resets `reviewed`)

## Context

`reviewed=true` says the owner confirmed a row against the copy on the shelf (media-shelf
ADR-0004). Until now a row lost the mark only when one of the five identifying fields changed
without the owner dictating it, and a reviewer could propose `reviewed=true` when the owner's
note said so. A reviewer's change to any field (notes, countries, actors, a format's
condition) can bring details that are wrong or worth a look, and the owner wants to check
them before the row counts as reviewed again. media-shelf ADR-0023 changes the rule: any
change to a row that the owner does not make by hand leaves it `reviewed=false`, and only the
owner marks it.

In media-shelf-ui the rows change in three ways: the owner's own edits (the item form, the
copies, the bulk mark), the proposals applied from Proposals, and the data downloaded by the
sync. The first are by hand; the last are rows as another computer wrote them.

## Decision

1. **A row a proposal adds or changes is left `reviewed=false`**, whatever the proposal says:
   `add_row` writes `false`, and `update_row` writes `false` with its changes, also when it
   proposed `true`. The check of a proposal judges the row as it would be left.
2. **Proposals says so.** A change to a row reviewed now shows the line *Reviewed: true →
   false*; a change of the mark to `true` is not shown, since it will not happen; a new row
   shows no line for it, as it is never reviewed.
3. **The owner's own changes keep the mark as the owner leaves it**: the item form, the
   copies and the bulk mark do not touch it. The owner decides there whether the row is still
   reviewed.
4. **The sync is left out.** Downloaded rows are as another computer wrote them, by hand or
   by a proposal applied there, which has already applied this rule; the sync does not judge
   them again.

## Consequences

- After a proposal is applied, every row it touched is in the list of rows to review again,
  and the summary's reviewed percentage drops until the owner checks them.
- A row edited directly in the CSV files, outside the application, is not seen: the rule binds
  the skills and agents that edit the files (media-shelf ADR-0023), not the application.
- The schema's `identifying_fields` no longer decides when the mark is reset; it is kept, as
  it is the contract's.
