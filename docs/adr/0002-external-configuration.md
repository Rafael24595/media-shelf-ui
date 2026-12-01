# ADR-0002: External configuration of data locations

- **Status:** Accepted
- **Date:** 2026-11-10

## Context

ADR-0001 located the data by convention: a sibling folder called `media-track`, with
`data/` and `schema/schema.json` inside. Those paths were hard-coded. The owner wants to keep
data outside this project and, in the future, to store large assets (cover images) wherever
suits them, so locations must be configurable and nothing about them may be assumed.

## Decision

- The data folder and the schema file are **configuration**, never constants:

  ```json
  {
    "data_dir": "E:\\media\\media-track\\data",
    "schema_file": "E:\\media\\media-track\\schema\\schema.json",
    "addr": "127.0.0.1:8737",
    "open_browser": true
  }
  ```

  Only `data_dir` and `schema_file` are required. Relative paths are resolved against the
  folder of the configuration file.
- Resolution order (first match wins; command-line flags override individual values):
  1. `-config FILE`;
  2. the file named by the `MEDIA_TRACK_UI_CONFIG` environment variable;
  3. `config.json` next to the executable;
  4. `<user config dir>/media-track-ui/config.json` (`%AppData%` on Windows).
  An explicitly named file (1 or 2) must exist.
- Flags `-data`, `-schema` and `-addr` override the file, so automation can run without one.
- `media-track-ui init -data DIR -schema FILE [-o FILE]` writes a configuration file with
  absolute paths; `media-track-ui config` prints the configuration in use and its source.
- Without a data folder and a schema file the program stops and explains how to configure it.
- `GET /api/info` exposes the version and the paths in use, shown in the UI.
- The data file names inside the data folder (`movies.csv`…) remain part of the data
  contract and come from `schema.json`, not from this code.
- Future locations (e.g. a covers folder) are added as new optional keys through a new ADR.

## Consequences

- The executable can live anywhere and serve any inventory that has a schema.
- Personal paths stay out of the repository: `config.json` is not committed (it lives in the
  git-ignored `dist/` or in the user's config folder); `config.example.json` documents the
  format.
- Breaking change from ADR-0001: `validate <project dir>` is replaced by
  `validate [-config FILE] [-data DIR -schema FILE]`.
