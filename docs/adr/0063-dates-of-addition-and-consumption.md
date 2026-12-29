# ADR-0063: Dates of addition and of consumption

- **Status:** Accepted
- **Date:** 2026-12-29
- **Follows:** media-shelf ADR-0032 (`created`, `consumed_on`)

## Context

media-shelf ADR-0032 adds two dates to the collections: `created`, when the row was added,
and `consumed_on`, when it was last consumed. They are marks to sort and filter by, which
must not block, and which the owner should rarely have to type.

## Decision

1. **The server sets them**, whatever saves a row (the form, a bulk edit, an applied
   proposal), so every way of saving does the same:
   - a new row gets `created`, today, if it has none; an existing row's is kept;
   - a row whose `consumed` turns true without `consumed_on` gets today;
   - a row whose `consumed` turns false loses its `consumed_on`.
2. **The form shows them**: *Watched on* (*Played on*, *Read on*, by the media's word for
   consumed), a date field after *Watched* with a *Today* button; and *Added*, read only, by
   the id. Unmarking *Watched* with a date says, on saving, that the date will be
   cleared (*Watched on 2026-03-12 will be cleared*).
3. **The validation's warnings** (ADR-0032) show as the others do: they do not keep a row
   from being saved.
4. **They are shown and sorted by**: on the item's page and the phone's record; by the
   order menu of the computer's list (*Added*, *Watched on*), not as columns, so the table is
   no wider: the menu, the grid's until now (ADR-0050), shows in the list too, where a click
   on a column's head still sorts by it; on the phone too (ADR-0061), and the wishlist by its
   `created`. Rows without a date go last, either way.

## Consequences

- Marking an item consumed dates it; nothing else needs doing.
- A date set by hand in a CSV is kept, and checked only for warnings.
