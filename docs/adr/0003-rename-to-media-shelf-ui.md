# ADR-0003: Rename the project to media-shelf-ui

- **Status:** Accepted
- **Date:** 2026-11-10

## Context

The data project was renamed from `media-track` to `media-shelf` (ADR-0007 there): it is a
catalogue of a physical collection rather than a progress tracker. This project follows it.

## Decision

- Project, Go module, command and executables: `media-track-ui` → `media-shelf-ui`
  (`cmd/media-shelf-ui`, `dist/media-shelf-ui.exe`, `dist/media-shelf-ui-linux-amd64`).
- Configuration (ADR-0002): environment variable `MEDIA_TRACK_UI_CONFIG` →
  `MEDIA_SHELF_UI_CONFIG`; user configuration folder `media-track-ui` → `media-shelf-ui`.
  `config.json` next to the executable is unchanged.
- ADR-0001 and ADR-0002 keep the old name as historical records.

## Consequences

- Existing configurations must point to the renamed data folder.
- Scripts or skills calling `media-track-ui` must use `media-shelf-ui`.

## Migration

Rename the project folder, the command folder and the executables; update `dist/config.json`
to the new data paths.
