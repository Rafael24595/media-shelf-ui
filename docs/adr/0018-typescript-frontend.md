# ADR-0018: TypeScript for the frontend

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

ADR-0001 chose plain HTML, CSS and JavaScript with no build step and no dependencies, and
ADR-0009 and ADR-0013 kept it so. The frontend has grown to about 3,400 lines in 34 modules
and is expected to keep growing. It was written mostly by an assistant and has to be read and
changed by the owner and others: without types, what a function takes and returns, and the
shape of what the server sends, are only in comments and in the reader's head. Several
changes have had to follow a field or a signature across modules by hand (the API's
`review_limit_seconds`, `heartbeat_at`; the reviewer limits passed as a number and then as an
object), and only tests caught the places left behind.

Alternatives considered:

- *Stay with JavaScript.* No cost, but the problem above grows with the code.
- *JSDoc annotations checked by `tsc --noEmit`.* Types without a build step, but written in
  comments: harder to read than TypeScript, which is the point of the change.
- *A bundler or framework* (Vite, esbuild, React…): far more than needed; ADR-0009's reasons
  against them still hold.

## Decision

1. **The frontend is written in TypeScript**, in `web/src/`, and compiled by `tsc` alone into
   `web/static/js/`: one ES module per source file, no bundler, no framework, no runtime code.
   The browser loads what was written, minus the types.
2. **Only erasable syntax** (`erasableSyntaxOnly`: no `enum`, `namespace`, parameter
   properties…), `strict` checks, `verbatimModuleSyntax`. Imports name the compiled file
   (`./state.js`), as the browser loads it.
3. **Two development dependencies**, at exact versions in `web/package.json` with its lock
   file (`npm ci`): `typescript` and `@types/node` (Node's types, for the tests; it brings
   `undici-types`, types only). `@types/node` follows the major version of Node the project
   uses (22). They are the owner's approved exception to ADR-0001's "no dependencies" and to
   the "no npm" rule: nothing from npm reaches the executable, and the browser code is checked
   against the browser's globals only (`types: []`).
4. **`npm run build`** rebuilds `web/static/js/` from scratch: it empties it, runs `tsc` and
   copies the HTML templates, which stay next to their scripts in `src/` (ADR-0012).
5. **The compiled files are not in the repository** (`web/static/js/` is ignored): the
   sources are the only copy, so they cannot fall out of step with what is built.
   - **Go compiles without them.** `go build`, `go test` and golangci-lint need no Node (the
     Go tests do not use the scripts), so the shared `go-ci.yml` stays as it is, with no Node
     in it.
   - **An executable without them refuses to start.** `serve` checks that the embedded
     interface has `js/main.js` (`web.FS`) and otherwise stops, saying to run
     `npm run build`: an unbuilt interface is found at once, not in the browser.
   - **The release has its own workflow** (`release.yml`), not the shared
     `go-executable.yml`: it builds and tests the interface with Node, then tests and
     compiles Go, so the executables it publishes always carry it. Its version and branch
     rules are copied from `go-executable.yml`.
6. **Gradual migration.** `allowJs` lets JavaScript and TypeScript modules live together;
   JavaScript ones are compiled unchecked (`checkJs: false`) until migrated. A module is
   migrated whole, with its types and with its tests passing, and gets precise types for what
   it exports. Fields of shared types that belong to modules not migrated yet are typed `any`
   and say so.
7. **The server's shapes** are written by hand in `src/core/api-types.ts`, each next to the
   name of the Go type it mirrors, and kept in step with it. They check how the frontend uses
   a response, not what the server sends.
8. **Tests are TypeScript too** (ADR-0013's `node:test`, unchanged), migrated with their
   module. `npm test` compiles `src/` and `test/` together into `web/.test-build/` (ignored
   by git; `tsconfig.test.json`) and runs them there; they import the sources
   (`../src/core/x.js`). Test data is built with typed helpers in `test/fixture.ts`
   (`request()`), so a test cannot use a shape the server does not send.

## Consequences

- The editor knows what every migrated function takes and returns, and the compiler finds
  the places a changed field or signature was not followed.
- A working executable takes `npm run build` in `web/` (after `npm ci`) before `go build`,
  and again after changing the frontend (or `npx tsc --watch` while working); one built
  without it says so when it starts. Compiling and testing the Go code alone needs no Node.
- The release workflow repeats the version and branch rules of `go-executable.yml`: a change
  to them has to be made in both.
- Node and npm become development tools of the project (Node was already, for the tests).
- The compiled JavaScript is the source re-printed (four-space indentation, no blank lines):
  readable when debugging in the browser, without source maps.
- `typescript` is updated on purpose, by changing the version in `package.json`.
- `@types/node` is moved to the next major version when the project's Node is.
- Partly supersedes ADR-0001 (no build step, no dependencies), ADR-0009 (plain modules under
  `static/js`) and ADR-0013 (tests in JavaScript importing `static/js`): the rest of them
  holds.

## Migration

None for the data. The pilot migrates `core/state`, `core/proposals`, their tests and the
test fixture, and adds `core/api-types.ts`; the other modules follow one at a time.
