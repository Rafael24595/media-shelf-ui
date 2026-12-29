// Package images keeps the images of each item in a folder named after its id (ADR-0015):
// <root>/<id>/. The cover is the file named cover.<ext>; the rest are related images in
// name order. An image stored here, uploaded or downloaded, is named <id>-<n>.<ext>, as is a
// cover replaced (ADR-0051); a photo linked keeps its name. Removed images are moved to <root>/.deleted/<id>/, never deleted. Every
// image has a thumbnail in <root>/.thumbs/ (thumbs.go, ADR-0017, ADR-0019).
//
// Only files whose content is a supported image are listed or served, so the interface
// never gets a name that would show as a broken image.
package images

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/imagefile"
	"media-shelf-ui/internal/thumbs"
)

// CoverBase is the name, without extension, of an item's cover.
const CoverBase = "cover"

// DeletedFolder holds the removed images, by item.
const DeletedFolder = ".deleted"

var (
	// ErrNotFound is returned for an image that does not exist (or is not an image).
	ErrNotFound = errors.New("image not found")
	// ErrChanged: the image of that name is not the one the page meant (ADR-0047)
	ErrChanged = errors.New("the image changed meanwhile")
	// ErrNotConfigured is returned when no images folder is configured.
	ErrNotConfigured = errors.New("images folder not configured (images_dir)")
)

var (
	idPattern   = regexp.MustCompile(`^[A-Z]+-[0-9]+$`)
	namePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
)

// Image is one image of an item.
type Image struct {
	Name     string    `json:"name"`
	Cover    bool      `json:"cover"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
	// Thumbnail tells whether a thumbnail can be made of it; WebP cannot (the standard
	// library does not decode it), so it is shown as it is (ADR-0030).
	Thumbnail bool `json:"thumbnail"`
}

// Gallery is the images folder.
type Gallery struct {
	root   string
	mu     sync.Mutex    // serializes changes
	thumbs *thumbs.Cache // nil when not configured
	list   *thumbs.Cache // the covers' small thumbnails, for the phone's list (ADR-0059)
	sizes  sizes         // the covers' sizes read (sizes.go)
}

// New returns the gallery rooted at dir ("" for none).
func New(dir string) *Gallery {
	g := &Gallery{root: dir}
	if dir != "" {
		g.thumbs = thumbs.New(dir)
		g.list = thumbs.NewSized(dir, thumbs.ListFolder, thumbs.ListSize)
	}
	return g
}

// Configured tells whether there is an images folder.
func (g *Gallery) Configured() bool { return g.root != "" }

// Root is the images folder ("" when not configured).
func (g *Gallery) Root() string { return g.root }

func (g *Gallery) dir(id string) (string, error) {
	if !g.Configured() {
		return "", ErrNotConfigured
	}
	if !idPattern.MatchString(id) {
		return "", fmt.Errorf("invalid id %q", id)
	}
	return filepath.Join(g.root, id), nil
}

// List returns the images of an item: the cover first, then the rest by name. An item
// without a folder has none.
func (g *Gallery) List(id string) ([]Image, error) {
	dir, err := g.dir(id)
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return []Image{}, nil
	}
	if err != nil {
		return nil, err
	}
	list := []Image{}
	cover := false
	for _, e := range entries {
		name := e.Name()
		if !e.Type().IsRegular() || !namePattern.MatchString(name) || !imagefile.IsImage(filepath.Join(dir, name)) {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		img := Image{Name: name, Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(name)}
		if !cover && isCover(name) {
			img.Cover, cover = true, true
		}
		list = append(list, img)
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Cover != list[j].Cover {
			return list[i].Cover
		}
		return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name)
	})
	return list, nil
}

func isCover(name string) bool {
	return strings.EqualFold(strings.TrimSuffix(name, filepath.Ext(name)), CoverBase)
}

// Covers returns the cover file name of every item that has one, by id. It reads each item's
// folder once and goes by the names, opening no file: the gallery stores only files whose
// content it has checked to be an image (imagefile.Write), and opening a thousand covers on
// every list was slow, on Windows above all, where each open may be scanned (ADR-0049). A file
// named so that is not an image shows as a cover whose thumbnail and size cannot be read.
func (g *Gallery) Covers() (map[string]string, error) {
	covers := map[string]string{}
	if !g.Configured() {
		return covers, nil
	}
	entries, err := os.ReadDir(g.root)
	if errors.Is(err, fs.ErrNotExist) {
		return covers, nil
	}
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		if !e.IsDir() || !idPattern.MatchString(e.Name()) {
			continue
		}
		files, err := os.ReadDir(filepath.Join(g.root, e.Name()))
		if err != nil {
			continue // gone since listed
		}
		if name := coverIn(files); name != "" {
			covers[e.Name()] = name
		}
	}
	return covers, nil
}

// coverExts are the cover's extensions, in the order a cover is looked for when an item has
// more than one (which the gallery does not make).
var coverExts = []string{".jpg", ".jpeg", ".png", ".webp", ".gif"}

// coverIn is the name of the cover among a folder's files: cover.<ext>, a regular file, the
// first extension of coverExts that is there ("" without one).
func coverIn(files []fs.DirEntry) string {
	names := map[string]string{} // folded name -> name
	for _, f := range files {
		if f.Type().IsRegular() {
			names[strings.ToLower(f.Name())] = f.Name()
		}
	}
	for _, ext := range coverExts {
		if name, ok := names[CoverBase+ext]; ok {
			return name
		}
	}
	return ""
}

// Path returns the file of an image, checking that it is one.
func (g *Gallery) Path(id, name string) (string, error) {
	dir, err := g.dir(id)
	if err != nil {
		return "", err
	}
	if !namePattern.MatchString(name) {
		return "", ErrNotFound
	}
	p := filepath.Join(dir, name)
	if info, err := os.Stat(p); err != nil || !info.Mode().IsRegular() || !imagefile.IsImage(p) {
		return "", ErrNotFound
	}
	return p, nil
}

// Save stores an image read from r among the item's images, as <id>-<n> plus its real
// extension (ADR-0051). With cover, it becomes the cover (the previous one stays as a related
// image).
func (g *Gallery) Save(id string, r io.Reader, cover bool) (Image, error) {
	dir, err := g.dir(id)
	if err != nil {
		return Image{}, err
	}
	if cover {
		g.settle() // the cover in place is renamed
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	name, _, err := imagefile.Write(dir, g.nextBase(id), r, g.taken(dir))
	if err != nil {
		return Image{}, err
	}
	if cover {
		if name, err = g.setCover(dir, name); err != nil {
			return Image{}, err
		}
	}
	return g.stat(dir, name)
}

// nextBase is the name, without extension, of the next image stored for an item: <id>-<n>,
// n one past the highest in its folder and in its trash, so a removed image can still be
// restored under its own name. Three digits at least, so the names sort as they were added.
// Called with mu held.
func (g *Gallery) nextBase(id string) string {
	pattern := regexp.MustCompile(`(?i)^` + regexp.QuoteMeta(id) + `-([0-9]+)(-[0-9]+)?\.[a-z0-9]+$`)
	last := 0
	for _, dir := range []string{filepath.Join(g.root, id), filepath.Join(g.root, DeletedFolder, id)} {
		entries, _ := os.ReadDir(dir) // a folder not made yet: none
		for _, e := range entries {
			if m := pattern.FindStringSubmatch(e.Name()); m != nil {
				if n, err := strconv.Atoi(m[1]); err == nil && n > last {
					last = n
				}
			}
		}
	}
	return fmt.Sprintf("%s-%03d", id, last+1)
}

// Link adds the file at src to the item's images without copying it when it can (a hard
// link, which takes no space, on the same disk), and with a copy otherwise.
func (g *Gallery) Link(id, src string) (Image, error) {
	dir, err := g.dir(id)
	if err != nil {
		return Image{}, err
	}
	if !imagefile.IsImage(src) {
		return Image{}, imagefile.ErrNotImage
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	base := strings.TrimSuffix(filepath.Base(src), filepath.Ext(src))
	ext := strings.ToLower(filepath.Ext(src))
	if ext == ".jpeg" {
		ext = ".jpg"
	}
	taken := g.taken(dir)
	for _, img := range mustList(g, id) {
		// the same photo linked twice: nothing to do
		if same(filepath.Join(dir, img.Name), src) {
			return img, nil
		}
	}
	name := base + ext
	for i := 2; taken(name) || isCover(name); i++ {
		name = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return Image{}, err
	}
	dst := filepath.Join(dir, name)
	if err := os.Link(src, dst); err != nil {
		f, err := os.Open(src)
		if err != nil {
			return Image{}, err
		}
		defer func() { _ = f.Close() }() // read only: closing cannot lose anything
		written, _, err := imagefile.Write(dir, strings.TrimSuffix(name, ext), f, taken)
		if err != nil {
			return Image{}, err
		}
		name = written
	}
	return g.stat(dir, name)
}

func mustList(g *Gallery, id string) []Image {
	list, _ := g.List(id)
	return list
}

func same(a, b string) bool {
	ia, err1 := os.Stat(a)
	ib, err2 := os.Stat(b)
	return err1 == nil && err2 == nil && os.SameFile(ia, ib)
}

// SetCover makes an image the item's cover; the previous cover stays as a related image.
//
// expect is the image's modification time in milliseconds as the page saw it (0: any): the
// names change as covers do, so a page that has not caught up could otherwise act on another
// image of the same name (ADR-0047).
func (g *Gallery) SetCover(id, name string, expect int64) (Image, error) {
	src, err := g.Path(id, name)
	if err != nil {
		return Image{}, err
	}
	dir, _ := g.dir(id)
	g.settle()
	g.mu.Lock()
	defer g.mu.Unlock()
	if err := asSeen(src, expect); err != nil {
		return Image{}, err
	}
	name, err = g.setCover(dir, name)
	if err != nil {
		return Image{}, err
	}
	return g.stat(dir, name)
}

// setCover renames: the current cover to the item's next image name (ADR-0051), then name to
// cover.<ext>. Renames only, so nothing can be lost. Called with mu held.
func (g *Gallery) setCover(dir, name string) (string, error) {
	if isCover(name) {
		return name, nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	taken := g.taken(dir)
	id := filepath.Base(dir)
	for _, e := range entries {
		if !isCover(e.Name()) {
			continue
		}
		ext := strings.ToLower(filepath.Ext(e.Name()))
		base := g.nextBase(id)
		old := base + ext
		for i := 2; taken(old); i++ {
			old = fmt.Sprintf("%s-%d%s", base, i, ext)
		}
		if err := os.Rename(filepath.Join(dir, e.Name()), filepath.Join(dir, old)); err != nil {
			return "", err
		}
	}
	cover := CoverBase + strings.ToLower(filepath.Ext(name))
	if err := os.Rename(filepath.Join(dir, name), filepath.Join(dir, cover)); err != nil {
		return "", err
	}
	return cover, nil
}

// Remove moves an image to <root>/.deleted/<id>/.
func (g *Gallery) Remove(id, name string, expect int64) error {
	_, err := g.RemoveToTrash(id, name, expect)
	return err
}

// RemoveToTrash is Remove, and says where in the trash the image went (<id>/<name>, the key
// of RestoreDeleted): a free name there when one of its own name is already in (ADR-0066).
func (g *Gallery) RemoveToTrash(id, name string, expect int64) (string, error) {
	src, err := g.Path(id, name)
	if err != nil {
		return "", err
	}
	g.settle()
	g.mu.Lock()
	defer g.mu.Unlock()
	if err := asSeen(src, expect); err != nil {
		return "", err
	}
	bin := filepath.Join(g.root, DeletedFolder, id)
	if err := os.MkdirAll(bin, 0o755); err != nil {
		return "", err
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	dst := name
	for i := 2; exists(filepath.Join(bin, dst)); i++ {
		dst = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
	if err := os.Rename(src, filepath.Join(bin, dst)); err != nil {
		return "", err
	}
	return id + "/" + dst, nil
}

// settle waits for the thumbnails being made in the background before an image is renamed,
// moved or deleted: one may be reading it, and Windows refuses to move or delete a file that
// is open. Not with mu held: the thumbnails do not take it, but waiting with it would hold up
// every other change.
func (g *Gallery) settle() {
	g.WaitThumbs()
}

// taken tells whether a name is used in dir (case-insensitively, as on Windows).
func (g *Gallery) taken(dir string) func(string) bool {
	used := map[string]bool{}
	if entries, err := os.ReadDir(dir); err == nil {
		for _, e := range entries {
			used[strings.ToLower(e.Name())] = true
		}
	}
	return func(name string) bool { return used[strings.ToLower(name)] }
}

func (g *Gallery) stat(dir, name string) (Image, error) {
	info, err := os.Stat(filepath.Join(dir, name))
	if err != nil {
		return Image{}, err
	}
	return Image{Name: name, Cover: isCover(name), Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(name)}, nil
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// asSeen checks that the file at path is the one the page saw: modified at expect, in
// milliseconds (0: any). Called with mu held, so nothing renames it between the check and
// the change.
func asSeen(path string, expect int64) error {
	if expect == 0 {
		return nil
	}
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if info.ModTime().UnixMilli() != expect {
		return ErrChanged
	}
	return nil
}
