package images

import (
	"errors"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"media-shelf-ui/internal/imagefile"
	"media-shelf-ui/internal/thumbs"
)

// The removed images of the items (Remove), in <root>/.deleted/<id>/: listed, restored to
// their item or deleted for good from the interface, as the photos' trash is (ADR-0041).

// ErrTaken is returned by RestoreDeleted when the item has an image of that name again, or a
// cover when the image is one (an item has one cover).
var ErrTaken = errors.New("the item has an image of that name, or a cover, again")

// deletedThumbPrefix keys the thumbnails of the removed images, apart from the item's.
const deletedThumbPrefix = "deleted/"

// Deleted is a removed image.
type Deleted struct {
	Path      string    `json:"path"` // "<id>/<name>": the key of the other calls
	ID        string    `json:"id"`   // the item it was removed from, and goes back to
	Name      string    `json:"name"`
	Size      int64     `json:"size"`
	Modified  time.Time `json:"modified"`
	Thumbnail bool      `json:"thumbnail"`
}

// DeletedList returns the removed images, by item and name.
func (g *Gallery) DeletedList() ([]Deleted, error) {
	out := []Deleted{}
	if !g.Configured() {
		return out, nil
	}
	root := filepath.Join(g.root, DeletedFolder)
	items, err := os.ReadDir(root)
	if errors.Is(err, os.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		if !item.IsDir() || !idPattern.MatchString(item.Name()) {
			continue
		}
		files, err := os.ReadDir(filepath.Join(root, item.Name()))
		if err != nil {
			return nil, err
		}
		for _, f := range files {
			p := filepath.Join(root, item.Name(), f.Name())
			if !f.Type().IsRegular() || !namePattern.MatchString(f.Name()) || !imagefile.IsImage(p) {
				continue
			}
			info, err := f.Info()
			if err != nil {
				continue
			}
			out = append(out, Deleted{Path: item.Name() + "/" + f.Name(), ID: item.Name(), Name: f.Name(), Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(f.Name())})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out, nil
}

// deleted reads a path of a removed image: "<id>/<name>", nothing else.
func deleted(rel string) (id, name string, ok bool) {
	if path.Clean(rel) != rel || strings.Contains(rel, "\\") {
		return "", "", false
	}
	id, name, found := strings.Cut(rel, "/")
	if !found || !idPattern.MatchString(id) || !namePattern.MatchString(name) {
		return "", "", false
	}
	return id, name, true
}

// DeletedFile returns the file of a removed image.
func (g *Gallery) DeletedFile(rel string) (string, error) {
	if !g.Configured() {
		return "", ErrNotConfigured
	}
	id, name, ok := deleted(rel)
	if !ok {
		return "", ErrNotFound
	}
	p := filepath.Join(g.root, DeletedFolder, id, name)
	if info, err := os.Stat(p); err != nil || !info.Mode().IsRegular() || !imagefile.IsImage(p) {
		return "", ErrNotFound
	}
	return p, nil
}

// DeletedThumb returns the thumbnail of a removed image, made when missing or stale;
// thumbs.ErrUnsupported when it cannot be reduced.
func (g *Gallery) DeletedThumb(rel string) (string, error) {
	p, err := g.DeletedFile(rel)
	if err != nil {
		return "", err
	}
	s, err := thumbs.Stat(deletedThumbPrefix+rel, p)
	if err != nil {
		return "", err
	}
	return g.thumbs.Get(s)
}

// RestoreDeleted puts a removed image back among its item's images, with its name. It refuses
// (ErrTaken) when the item has an image of that name again, or a cover when it is one.
func (g *Gallery) RestoreDeleted(rel string) (Image, error) { return g.RestoreDeletedAs(rel, "") }

// RestoreDeletedAs is RestoreDeleted, putting the image back as name: the name it had, when the
// trash gave it another (an undo, ADR-0066); empty, the trash's.
func (g *Gallery) RestoreDeletedAs(rel, as string) (Image, error) {
	src, err := g.DeletedFile(rel)
	if err != nil {
		return Image{}, err
	}
	id, name, _ := deleted(rel)
	if as != "" {
		if !namePattern.MatchString(as) || !strings.EqualFold(filepath.Ext(as), filepath.Ext(name)) {
			return Image{}, ErrNotFound // not a name of an image, or not of this one's kind
		}
		name = as
	}
	g.settle()
	list, err := g.List(id)
	if err != nil {
		return Image{}, err
	}
	for _, img := range list {
		if strings.EqualFold(img.Name, name) || (img.Cover && isCover(name)) {
			return Image{}, ErrTaken
		}
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	dir := filepath.Join(g.root, id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return Image{}, err
	}
	if err := os.Rename(src, filepath.Join(dir, name)); err != nil {
		return Image{}, err
	}
	removeIfEmpty(filepath.Dir(src))
	return g.stat(dir, name)
}

// PurgeDeleted deletes a removed image for good.
func (g *Gallery) PurgeDeleted(rel string) error {
	p, err := g.DeletedFile(rel)
	if err != nil {
		return err
	}
	g.settle()
	g.mu.Lock()
	defer g.mu.Unlock()
	if err := os.Remove(p); err != nil {
		return err
	}
	removeIfEmpty(filepath.Dir(p))
	return nil
}

// EmptyDeleted deletes every removed image for good, and returns how many.
func (g *Gallery) EmptyDeleted() (int, error) {
	list, err := g.DeletedList()
	if err != nil {
		return 0, err
	}
	n := 0
	for _, d := range list {
		if err := g.PurgeDeleted(d.Path); err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}

// removeIfEmpty removes an item's folder of removed images once it holds nothing.
func removeIfEmpty(dir string) {
	if entries, err := os.ReadDir(dir); err == nil && len(entries) == 0 {
		_ = os.Remove(dir) // an empty folder left behind does no harm
	}
}

// deletedSources are the thumbnails of the removed images, for WarmThumbs to keep.
func (g *Gallery) deletedSources() []thumbs.Source {
	list, _ := g.DeletedList()
	out := make([]thumbs.Source, 0, len(list))
	for _, d := range list {
		out = append(out, thumbs.Source{Key: deletedThumbPrefix + d.Path, Path: filepath.Join(g.root, DeletedFolder, filepath.FromSlash(d.Path)), Size: d.Size, Modified: d.Modified})
	}
	return out
}
