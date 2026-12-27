package images

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"media-shelf-ui/internal/thumbs"
)

// Thumbnails of the images (ADR-0017, ADR-0019): derived files kept by internal/thumbs in
// <root>/.thumbs/<id>/<name>-<version>.jpg. Every image has one, the cover's is also the
// preview of the collection tables, and a thumbnail whose image changed (even by hand) is
// made again. The folder can be deleted at any time.

// ErrNoThumb is returned for an item without a cover.
var ErrNoThumb = errors.New("no cover thumbnail")

// ErrUnsupported is returned for an image that cannot be reduced: serve the original.
var ErrUnsupported = thumbs.ErrUnsupported

// source is the image name of item id as a thumbnail source.
func (g *Gallery) source(id, name string) (thumbs.Source, error) {
	return thumbs.Stat(id+"/"+name, filepath.Join(g.root, id, name))
}

// Thumbs returns the version of the cover preview of every item with a cover, by id. The
// page asks for each with its version, so it can keep it in its cache.
func (g *Gallery) Thumbs() (map[string]string, error) {
	covers, err := g.Covers()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for id, name := range covers {
		if s, err := g.source(id, name); err == nil {
			out[id] = s.Version()
		}
	}
	return out, nil
}

// Thumb returns the file of the preview of an item's cover and its version: its thumbnail,
// made when missing or stale, or the cover itself when it cannot be reduced (WebP, or a file
// the decoder refuses), which the browser can still show (ADR-0030). Without a cover it
// returns ErrNoThumb.
func (g *Gallery) Thumb(id string) (string, string, error) { return g.coverThumb(id, g.thumbs) }

// ListThumb is Thumb's small version, for the phone's list and its copy offline (ADR-0059).
// Its version is the cover's, as Thumbs gives it.
func (g *Gallery) ListThumb(id string) (string, string, error) { return g.coverThumb(id, g.list) }

func (g *Gallery) coverThumb(id string, cache *thumbs.Cache) (string, string, error) {
	if _, err := g.dir(id); err != nil {
		return "", "", err
	}
	s, err := g.coverSource(id)
	if err != nil {
		return "", "", err
	}
	if !thumbs.Reducible(s.Key) {
		return s.Path, s.Version(), nil
	}
	p, err := cache.Get(s)
	if errors.Is(err, thumbs.ErrUnsupported) {
		return s.Path, s.Version(), nil
	}
	return p, s.Version(), err
}

// ImageThumb returns the file of the thumbnail of one of an item's images, making it when
// it is missing or stale; ErrUnsupported when the image cannot be reduced.
func (g *Gallery) ImageThumb(id, name string) (string, error) {
	p, err := g.Path(id, name)
	if err != nil {
		return "", err
	}
	s, err := thumbs.Stat(id+"/"+name, p)
	if err != nil {
		return "", err
	}
	return g.thumbs.Get(s)
}

// RefreshThumbs brings an item's thumbnails in line with its images after a change: the
// stale ones go at once, the missing ones are made in the background.
func (g *Gallery) RefreshThumbs(id string) {
	if _, err := g.dir(id); err != nil {
		return
	}
	g.thumbs.Refresh(id, g.sources(id))
	g.list.Refresh(id, g.coverSources(id))
}

// WarmThumbs brings every thumbnail in line with the images (at start-up, so the images
// copied in by hand meanwhile are ready when shown), and removes those of items that are
// gone. It returns how many are being made in the background.
func (g *Gallery) WarmThumbs() int {
	if !g.Configured() {
		return 0
	}
	entries, err := os.ReadDir(g.root)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return 0 // unreadable: better to remove nothing
	}
	all, covers := []thumbs.Source{}, []thumbs.Source{}
	for _, e := range entries {
		if e.IsDir() && idPattern.MatchString(e.Name()) {
			all = append(all, g.sources(e.Name())...)
			covers = append(covers, g.coverSources(e.Name())...)
		}
	}
	all = append(all, g.deletedSources()...) // the removed images' too (ADR-0041)
	return g.thumbs.Refresh("", all) + g.list.Refresh("", covers)
}

// WaitThumbs returns once the thumbnails being made in the background are done.
func (g *Gallery) WaitThumbs() {
	if g.Configured() {
		g.thumbs.Wait()
		g.list.Wait()
	}
}

// coverSource is an item's cover as a thumbnail source; ErrNoThumb without one.
func (g *Gallery) coverSource(id string) (thumbs.Source, error) {
	list, err := g.List(id)
	if err != nil {
		return thumbs.Source{}, err
	}
	if len(list) == 0 || !list[0].Cover {
		return thumbs.Source{}, ErrNoThumb
	}
	return g.source(id, list[0].Name)
}

// coverSources is an item's cover, if it has one, as the sources of the small thumbnails.
func (g *Gallery) coverSources(id string) []thumbs.Source {
	if s, err := g.coverSource(id); err == nil {
		return []thumbs.Source{s}
	}
	return nil
}

// sources are the images of an item as thumbnail sources.
func (g *Gallery) sources(id string) []thumbs.Source {
	list, _ := g.List(id)
	out := make([]thumbs.Source, 0, len(list))
	for _, img := range list {
		out = append(out, thumbs.Source{Key: id + "/" + img.Name, Path: filepath.Join(g.root, id, img.Name), Size: img.Size, Modified: img.Modified})
	}
	return out
}
