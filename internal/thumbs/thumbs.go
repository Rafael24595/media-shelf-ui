// Package thumbs keeps the reduced versions of a folder's images (ADR-0019): the photos of
// the photo folder and the images of every item. The interface shows these in its grids
// and opens the original only full screen, so a page with a few dozen photos loads a few
// hundred kilobytes instead of a hundred megabytes.
//
// A thumbnail is a derived file in <root>/.thumbs/, named after its image's key and the
// version of the image's file: <key>-<version>.jpg, where the key is the image's name
// relative to what owns it ("IMG_0012.jpg" for a photo, "MOV-0012/cover.jpg" for an item's
// image) and the version comes from the file's size and modification time. A thumbnail
// whose version is not the image's current one is stale: a change made by hand is noticed
// the next time the image is listed or asked for. The folder can be deleted at any time.
//
// Thumbnails are made ahead, one at a time in the background (Refresh: at start-up, after
// an upload, whenever a list shows images without one), and on request when one is asked
// for before then (Get). At most Workers are made at once, as each needs the whole image
// in memory (about 75 MB for a 12-megapixel photo).
package thumbs

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/Rafael24595/go-log/log"

	"media-shelf-ui/internal/thumbnail"
)

// Folder is where the thumbnails of a root are kept, inside it.
const Folder = ".thumbs"

// Size is the square every thumbnail fits in: a 2:3 cover becomes 360×540, which is twice
// what the cover preview shows (for high-density screens), and a 4:3 photo 540×405, which
// covers the largest grid cell twice over.
const Size = 540

// ListFolder and ListSize are the covers' small thumbnails, for the phone's list and its copy
// offline (ADR-0059): a 2:3 cover becomes 160×240, about 11 KB, sharp in its 46×66 box on
// any phone's screen. Their own folder, so each cache prunes only its own files.
const (
	ListFolder = ".thumbs-list"
	ListSize   = 240
)

// Workers is how many thumbnails may be made at once, the background one included.
const Workers = 2

// ErrUnsupported is returned for an image that cannot be reduced (WebP, damaged, too big):
// callers serve the original instead.
var ErrUnsupported = thumbnail.ErrUnsupported

// staleTemp is how old a half-written thumbnail left by a stopped program must be before it
// is removed: newer ones may still be being written.
const staleTemp = time.Hour

const tempPrefix = ".making-"

// thumbName splits a thumbnail's file name into its key's last part and its version.
var thumbName = regexp.MustCompile(`^(.+)-([0-9a-f]+-[0-9a-f]+)\.jpg$`)

// Source is an image that can have a thumbnail.
type Source struct {
	Key      string    // its name relative to what owns it, with "/" (see the package)
	Path     string    // its file
	Size     int64     // the file's size and modification time, which make its version
	Modified time.Time //
}

// Stat returns the Source of the image at path.
func Stat(key, path string) (Source, error) {
	info, err := os.Stat(path)
	if err != nil {
		return Source{}, err
	}
	return Source{Key: key, Path: path, Size: info.Size(), Modified: info.ModTime()}, nil
}

// Version is the version of an image file of that size and modification time.
func Version(size int64, modified time.Time) string {
	return fmt.Sprintf("%x-%x", uint64(size), uint64(modified.UnixNano()))
}

// Version is the image's current version.
func (s Source) Version() string { return Version(s.Size, s.Modified) }

// Reducible tells whether a file name is of a format that can be reduced: everything served
// but WebP, which the standard library cannot decode.
func Reducible(name string) bool {
	return !strings.EqualFold(filepath.Ext(name), ".webp")
}

// Cache is the thumbnails of one root.
type Cache struct {
	dir   string
	size  int           // the square the thumbnails fit in
	slots chan struct{} // Workers of them: taken while a thumbnail is being made

	mu      sync.Mutex
	making  map[string]*flight // by thumbnail file, those being made
	failed  map[string]bool    // thumbnail files that cannot be made (the image's version is in the name)
	queue   []Source           // waiting to be made in the background
	queued  map[string]bool    // thumbnail files in queue
	working chan struct{}      // closed when the background work ends; nil when there is none
}

// flight is a thumbnail being made: whoever asks for it meanwhile waits for the same one.
type flight struct {
	done chan struct{}
	err  error
}

// New returns the cache of the images under root.
func New(root string) *Cache { return NewSized(root, Folder, Size) }

// NewSized returns a cache of the images under root whose thumbnails fit in size×size, kept
// in root/folder.
func NewSized(root, folder string, size int) *Cache {
	return &Cache{
		dir:    filepath.Join(root, folder),
		size:   size,
		slots:  make(chan struct{}, Workers),
		making: map[string]*flight{},
		failed: map[string]bool{},
		queued: map[string]bool{},
	}
}

// file is the thumbnail file of s, relative to the cache's folder; false for a key that
// would leave it.
func file(s Source) (string, bool) {
	k := s.Key
	if k == "" || strings.HasPrefix(k, "/") || strings.Contains(k, `\`) || path.Clean(k) != k || strings.HasPrefix(k, "..") {
		return "", false
	}
	return filepath.FromSlash(k + "-" + s.Version() + ".jpg"), true
}

// Has tells whether the current thumbnail of s is made.
func (c *Cache) Has(s Source) bool {
	name, ok := file(s)
	if !ok {
		return false
	}
	_, err := os.Stat(filepath.Join(c.dir, name))
	return err == nil
}

// Get returns the file of the thumbnail of s, making it when it is missing or stale (and
// then removing the stale ones). It returns ErrUnsupported when the image cannot be
// reduced.
func (c *Cache) Get(s Source) (string, error) {
	name, ok := file(s)
	if !ok {
		return "", fmt.Errorf("invalid thumbnail key %q", s.Key)
	}
	dst := filepath.Join(c.dir, name)
	if _, err := os.Stat(dst); err == nil {
		return dst, nil
	}
	c.mu.Lock()
	if c.failed[name] {
		c.mu.Unlock()
		return "", ErrUnsupported
	}
	if f, ok := c.making[name]; ok {
		c.mu.Unlock()
		<-f.done
		return dst, f.err
	}
	f := &flight{done: make(chan struct{})}
	c.making[name] = f
	c.mu.Unlock()

	c.slots <- struct{}{}
	f.err = c.make(s.Path, dst)
	<-c.slots

	c.mu.Lock()
	delete(c.making, name)
	if errors.Is(f.err, ErrUnsupported) {
		c.failed[name] = true
	}
	c.mu.Unlock()
	close(f.done)
	if f.err != nil {
		return "", f.err
	}
	c.removeStale(s.Key, filepath.Base(name))
	return dst, nil
}

// make writes the thumbnail of src to a temporary file, then renames it into place, so a
// thumbnail is never seen half written.
func (c *Cache) make(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }() // read only: closing cannot lose anything
	folder := filepath.Dir(dst)
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(folder, tempPrefix+"*.jpg")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }() // nothing left behind when it fails; a no-op once renamed
	if err := thumbnail.Make(in, tmp, c.size, c.size); err != nil {
		_ = tmp.Close() // the error of Make is the one reported
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), dst)
}

// removeStale removes the other versions of a key's thumbnail. They are derived files, so
// they are deleted, not set aside.
func (c *Cache) removeStale(key, keep string) {
	folder := filepath.Join(c.dir, filepath.FromSlash(path.Dir(key)))
	base := path.Base(key)
	entries, _ := os.ReadDir(folder)
	for _, e := range entries {
		m := thumbName.FindStringSubmatch(e.Name())
		if m != nil && m[1] == base && e.Name() != keep {
			_ = os.Remove(filepath.Join(folder, e.Name())) // derived: one left behind is only a stale file
		}
	}
}

// Refresh brings the thumbnails under scope ("" for all of them, or a folder of keys such
// as an item's id) in line with sources, the images now there: it removes the thumbnails
// of images that are gone or changed, and queues those missing to be made in the
// background. It returns how many were queued.
func (c *Cache) Refresh(scope string, sources []Source) int {
	current := map[string]bool{}
	for _, s := range sources {
		if name, ok := file(s); ok {
			current[name] = true
		}
	}
	c.prune(scope, current)
	queued := 0
	for _, s := range sources {
		if Reducible(s.Key) && !c.Has(s) && c.enqueue(s) {
			queued++
		}
	}
	return queued
}

// prune removes the files under scope that are not the current thumbnail of an image, and
// half-written ones left by a stopped program.
func (c *Cache) prune(scope string, current map[string]bool) {
	root := filepath.Join(c.dir, filepath.FromSlash(scope))
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil // nothing there yet, or unreadable: nothing to prune
		}
		rel, _ := filepath.Rel(c.dir, p)
		if strings.HasPrefix(d.Name(), tempPrefix) {
			if info, err := d.Info(); err != nil || time.Since(info.ModTime()) < staleTemp {
				return nil
			}
		} else if current[rel] {
			return nil
		}
		_ = os.Remove(p) // derived: one left behind is only a stale file
		return nil
	})
	removeEmpty(root, root == c.dir)
}

// removeEmpty removes the empty folders under root, and root too unless keep.
func removeEmpty(root string, keep bool) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	empty := true
	for _, e := range entries {
		if !e.IsDir() {
			empty = false
			continue
		}
		removeEmpty(filepath.Join(root, e.Name()), false)
		if _, err := os.Stat(filepath.Join(root, e.Name())); err == nil {
			empty = false
		}
	}
	if empty && !keep {
		_ = os.Remove(root) // fails harmlessly if something was just written in it
	}
}

// enqueue adds s to the background work, starting it when idle; false when it is already
// waiting, being made or known not to be reducible.
func (c *Cache) enqueue(s Source) bool {
	name, ok := file(s)
	if !ok {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.queued[name] || c.making[name] != nil || c.failed[name] {
		return false
	}
	c.queue = append(c.queue, s)
	c.queued[name] = true
	if c.working == nil {
		c.working = make(chan struct{})
		go c.work(c.working)
	}
	return true
}

// work makes the queued thumbnails one at a time, then ends.
func (c *Cache) work(done chan struct{}) {
	for {
		c.mu.Lock()
		if len(c.queue) == 0 {
			c.working = nil
			c.mu.Unlock()
			close(done)
			return
		}
		s := c.queue[0]
		c.queue = c.queue[1:]
		if name, ok := file(s); ok {
			delete(c.queued, name)
		}
		c.mu.Unlock()
		if _, err := c.Get(s); err != nil && !errors.Is(err, ErrUnsupported) && !errors.Is(err, fs.ErrNotExist) {
			log.Warningf("thumbnail of %s: %v", s.Key, err)
		}
	}
}

// Wait returns once the background work queued so far is done.
func (c *Cache) Wait() {
	c.mu.Lock()
	done := c.working
	c.mu.Unlock()
	if done != nil {
		<-done
	}
}
