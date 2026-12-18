# ADR-0043: Wikipedia previews at standard widths

- **Status:** Accepted
- **Date:** 2026-12-18
- **Follows:** ADR-0015 (cover lookup), ADR-0016 (cover sources)

## Context

The cover lookup shows a candidate only once its preview loads (`/api/covers/preview`), and
leaves it out when the preview fails. With Wikipedia as the source, the cover the owner wanted
often showed only after "Find cover" was pressed a second or third time.

The lookup asked Wikipedia for 400 px thumbnails. Wikimedia now serves thumbnails only at
standard widths (20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920 and 3840 px) and answers
HTTP 429 to other widths when many are asked for
(<https://www.mediawiki.org/wiki/Common_thumbnail_sizes>). A 400 px thumbnail is not one of
them, and the width of a portrait poster's thumbnail is computed from its height, so it is
almost never standard. A refused preview made its candidate go missing without a word.
Pressing again worked because the previews that had loaded were cached by the browser, and
Wikimedia had made some of the others meanwhile.

Nothing recorded the refusals: the server logged a failed lookup, not a failed preview.

## Decision

- **Previews are small and of a standard width.** A wider image is previewed by its
  thumbnail 330 px wide: the width in the name of the thumbnail Wikipedia returns is replaced
  (`…/400px-Poster.jpg` → `…/330px-Poster.jpg`), and the lookup asks for that width. 330 px is
  enough for the 150 px candidates on screens of up to twice the density, and keeps the
  drawer quick to load. An image no wider than that is previewed as itself; so is one whose
  thumbnail address has another form.
- **A preview that fails is logged** (`covers: preview failed: …`, with the source's host
  and answer), so a source that refuses previews can be seen.
- **The accepted image does not change:** accepting a candidate, as the cover or as an
  image, downloads the original at its full resolution, never the preview.
- **No retries:** with standard widths a refusal should be rare; the log will show whether
  previews still fail.

## Consequences

- Wikipedia's candidates show on the first lookup.
- Previews load as quickly as before (330 px instead of 400 px); the saved cover is as good as
  the source has.
- If Wikimedia changes its standard widths, `previewWidth` in `internal/covers/wikipedia.go`
  is the one value to change.
