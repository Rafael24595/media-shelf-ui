# ADR-0004: Check the data manifest before validating or writing

- **Status:** Accepted
- **Date:** 2026-11-10

## Context

The data now lives in its own repository (`media-shelf-data`), separate from the schema
(`media-shelf`), so the two can be at different versions (ADR-0008 in media-shelf). The data
folder declares the schema version it conforms to in a manifest (`shelf.json`, named by
`manifest.file` in `schema.json`).

## Decision

- `validate` reports an error when the manifest is missing, is not valid JSON, has no
  `schema_version`, or declares a version different from `schema.json`'s `version`.
- Every write (create, update, bulk reviewed, review queue) checks the manifest first and is
  refused with `412 Precondition Failed` while the versions differ; nothing is written.
- The validation report carries both versions (`schema_version`, `data_schema_version`); the
  UI shows them in the Validación screen and explains a refused write.
- A schema without a `manifest` section needs no manifest (older schemas keep working).

## Consequences

- Data cannot be edited with rules it was not migrated to.
- Migrating the data (and bumping `schema_version`) is a required step after every schema ADR.
