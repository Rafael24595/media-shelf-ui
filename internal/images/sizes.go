package images

import (
	"path/filepath"
	"sync"

	"github.com/Rafael24595/go-log/log"

	"media-shelf-ui/internal/imagefile"
	"media-shelf-ui/internal/thumbs"
)

// Cover is an item's cover and its size as shown (ADR-0039); 0×0 when its header could not
// be read.
type Cover struct {
	Name   string `json:"name"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

// sizes keeps the size of each cover file read, with the version it was read at, so a
// listing reads only the covers that changed.
type sizes struct {
	mu    sync.Mutex
	known map[string]sized // by file
}

type sized struct {
	version       string
	width, height int
}

// CoverSizes returns every item's cover with its size, by id.
func (g *Gallery) CoverSizes() (map[string]Cover, error) {
	names, err := g.Covers()
	if err != nil {
		return nil, err
	}
	out := make(map[string]Cover, len(names))
	g.sizes.mu.Lock()
	defer g.sizes.mu.Unlock()
	if g.sizes.known == nil {
		g.sizes.known = map[string]sized{}
	}
	seen := make(map[string]bool, len(names))
	for id, name := range names {
		file := filepath.Join(g.root, id, name)
		seen[file] = true
		src, err := thumbs.Stat(id+"/"+name, file)
		if err != nil {
			continue // gone since listed
		}
		s, ok := g.sizes.known[file]
		if !ok || s.version != src.Version() {
			s = sized{version: src.Version()}
			if s.width, s.height, err = imagefile.Dimensions(file); err != nil {
				log.Warningf("size of the cover of %s: %v", id, err)
			}
			g.sizes.known[file] = s
		}
		out[id] = Cover{Name: name, Width: s.width, Height: s.height}
	}
	for file := range g.sizes.known {
		if !seen[file] {
			delete(g.sizes.known, file)
		}
	}
	return out, nil
}
