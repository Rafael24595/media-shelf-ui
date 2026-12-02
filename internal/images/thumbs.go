package images

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"media-shelf-ui/internal/thumbnail"
)

// Thumbnails of the covers (ADR-0017): derived files in <root>/.thumbs/, named
// <id>-<version>.jpg, where the version comes from the cover's size and modification time.
// A thumbnail whose name does not match the current cover is stale: it is made again on
// request and the old one is removed, so changes made outside the application (a cover
// copied in by hand) are noticed too. The folder can be deleted at any time.

// thumbsFolder holds the thumbnails, by item.
const thumbsFolder = ".thumbs"

// The size thumbnails fit in: twice what the preview shows, for high-density screens.
const (
	ThumbWidth  = 360
	ThumbHeight = 540
)

// ErrNoThumb is returned for an item without a cover, or whose cover cannot be reduced
// (WebP, damaged).
var ErrNoThumb = errors.New("no cover thumbnail")

// Thumbs returns the version of the cover thumbnail of every item that can have one, by
// id. The page asks for each thumbnail with its version, so it can keep it in its cache.
func (g *Gallery) Thumbs() (map[string]string, error) {
	covers, err := g.Covers()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for id, name := range covers {
		if v, ok := g.thumbVersion(id, name); ok {
			out[id] = v
		}
	}
	return out, nil
}

// thumbVersion is the version of the thumbnail of an item's cover file; false when the
// cover cannot have one.
func (g *Gallery) thumbVersion(id, cover string) (string, bool) {
	if strings.EqualFold(filepath.Ext(cover), ".webp") {
		return "", false
	}
	info, err := os.Stat(filepath.Join(g.root, id, cover))
	if err != nil {
		return "", false
	}
	return fmt.Sprintf("%x-%x", info.Size(), info.ModTime().UnixNano()), true
}

// Thumb returns the file of the thumbnail of an item's cover and its version, making it
// when it is missing or stale. Without a cover (removed, or never set) it removes the
// item's old thumbnails and returns ErrNoThumb.
func (g *Gallery) Thumb(id string) (string, string, error) {
	if _, err := g.dir(id); err != nil {
		return "", "", err
	}
	g.thumbMu.Lock()
	defer g.thumbMu.Unlock()
	folder := filepath.Join(g.root, thumbsFolder)
	cover := ""
	if list, err := g.List(id); err == nil && len(list) > 0 && list[0].Cover {
		cover = list[0].Name
	}
	version, ok := g.thumbVersion(id, cover)
	if cover == "" || !ok {
		g.removeThumbs(folder, id, "")
		return "", "", ErrNoThumb
	}
	name := id + "-" + version + ".jpg"
	path := filepath.Join(folder, name)
	if _, err := os.Stat(path); err == nil {
		return path, version, nil
	}
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return "", "", err
	}
	if err := g.makeThumb(filepath.Join(g.root, id, cover), folder, path); err != nil {
		if errors.Is(err, thumbnail.ErrUnsupported) {
			return "", "", fmt.Errorf("%w: %v", ErrNoThumb, err)
		}
		return "", "", err
	}
	g.removeThumbs(folder, id, name)
	return path, version, nil
}

// makeThumb writes the thumbnail of src to a temporary file, then renames it into place, so
// a thumbnail is never seen half written.
func (g *Gallery) makeThumb(src, folder, path string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }() // read only: closing cannot lose anything
	tmp, err := os.CreateTemp(folder, ".making-*.jpg")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }() // nothing left behind when it fails; a no-op once renamed
	if err := thumbnail.Make(in, tmp, ThumbWidth, ThumbHeight); err != nil {
		_ = tmp.Close() // the error of Make is the one reported
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// removeThumbs removes the thumbnails of an item but keep. They are derived files, so they
// are deleted, not moved to .deleted.
func (g *Gallery) removeThumbs(folder, id, keep string) {
	old, _ := filepath.Glob(filepath.Join(folder, id+"-*.jpg"))
	for _, p := range old {
		if filepath.Base(p) != keep {
			_ = os.Remove(p) // derived: one left behind is only a stale file
		}
	}
}
