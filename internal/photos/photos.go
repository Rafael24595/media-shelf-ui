// Package photos gives read access to the photo folder of a media-shelf data repository
// (its .source/ folder, ADR-0006) and moves review photos once their entries are closed.
//
// Photos are referenced by file name only (the review queue's photo column), so a name is
// looked up in every subfolder. Layout, as defined by media-shelf's ADR-0010:
//
//	pending/            new photos to catalog
//	pending/processed/  photos already cataloged
//	review/             photos that answer review-queue entries
//	review/processed/   review photos whose entries are all closed
//	wishlist/           pictures of wanted titles, sent with wish requests (media-shelf ADR-0020)
//	wishlist/processed/ pictures whose request was applied or rejected
//
// Every photo has a reduced copy in .thumbs/ for the interface's grids (ADR-0019); hidden
// folders are not part of the layout.
package photos

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/imagefile"
	"media-shelf-ui/internal/thumbs"
)

// Folders of the photo layout the tool acts on (media-shelf ADR-0010).
const (
	PendingFolder          = "pending"
	PendingProcessedFolder = "pending/processed"
	ReviewFolder           = "review"
	ProcessedFolder        = "review/processed"
	WishlistFolder         = "wishlist"
	WishlistProcessed      = "wishlist/processed"
)

// MaxUpload is the largest photo accepted by Save.
const MaxUpload = imagefile.MaxSize

// ErrNotImage is returned by Save when the content is not a supported image.
var ErrNotImage = imagefile.ErrNotImage

// ErrNotFound is returned when no photo has the given name.
var ErrNotFound = errors.New("photo not found")

// imageExt lists the extensions served (formats browsers can show).
var imageExt = imagefile.Extensions

// Photo describes one image file.
type Photo struct {
	Name     string    `json:"name"`
	Folder   string    `json:"folder"` // relative to the root, with "/" ("" for the root itself)
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

// ErrUnsupported is returned by Thumb for a photo that cannot be reduced: serve the original.
var ErrUnsupported = thumbs.ErrUnsupported

// Library is the photo folder. A zero root means photos are not configured.
type Library struct {
	root   string
	mu     sync.Mutex    // serializes moves
	thumbs *thumbs.Cache // the photos' thumbnails, in <root>/.thumbs (ADR-0019); nil when not configured
}

// New returns the library rooted at dir ("" when not configured).
func New(dir string) *Library {
	l := &Library{root: dir}
	if dir != "" {
		l.thumbs = thumbs.New(dir)
	}
	return l
}

// Configured reports whether a photo folder is set.
func (l *Library) Configured() bool { return l.root != "" }

// Root returns the photo folder.
func (l *Library) Root() string { return l.root }

// ValidName reports whether name is a plain file name (no folders) with an image extension.
func ValidName(name string) bool {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\:`) {
		return false
	}
	return imageExt[strings.ToLower(filepath.Ext(name))]
}

// List returns every image under the root, sorted by folder and name. Hidden folders are
// skipped.
func (l *Library) List() ([]Photo, error) {
	if !l.Configured() {
		return nil, nil
	}
	var out []Photo
	err := filepath.WalkDir(l.root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if p != l.root && strings.HasPrefix(d.Name(), ".") {
				return filepath.SkipDir
			}
			return nil
		}
		if !ValidName(d.Name()) {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(l.root, filepath.Dir(p))
		if rel == "." {
			rel = ""
		}
		out = append(out, Photo{Name: d.Name(), Folder: filepath.ToSlash(rel), Size: info.Size(), Modified: info.ModTime()})
		return nil
	})
	sort.Slice(out, func(i, j int) bool {
		if out[i].Folder != out[j].Folder {
			return out[i].Folder < out[j].Folder
		}
		return out[i].Name < out[j].Name
	})
	return out, err
}

// Find returns the path of the photo with that name, wherever it is under the root.
func (l *Library) Find(name string) (string, error) {
	if !l.Configured() || !ValidName(name) {
		return "", ErrNotFound
	}
	list, err := l.List()
	if err != nil {
		return "", err
	}
	for _, p := range list {
		if p.Name == name {
			return filepath.Join(l.root, filepath.FromSlash(p.Folder), name), nil
		}
	}
	return "", ErrNotFound
}

// Settle moves a photo that is directly in review/ to review/processed/. Photos elsewhere
// are left alone. It reports whether the photo was moved.
func (l *Library) Settle(name string) (bool, error) {
	return l.move(name, ReviewFolder, ProcessedFolder)
}

// SettlePending moves a photo that is directly in pending/ to pending/processed/ (its items
// were cataloged). Photos elsewhere are left alone.
func (l *Library) SettlePending(name string) (bool, error) {
	return l.move(name, PendingFolder, PendingProcessedFolder)
}

// SettleWish moves a picture that is directly in wishlist/ to wishlist/processed/ (its wish
// request was applied or rejected). Photos elsewhere are left alone.
func (l *Library) SettleWish(name string) (bool, error) {
	return l.move(name, WishlistFolder, WishlistProcessed)
}

func (l *Library) move(name, from, to string) (bool, error) {
	if !l.Configured() || !ValidName(name) {
		return false, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	src := filepath.Join(l.root, filepath.FromSlash(from), name)
	if _, err := os.Stat(src); err != nil {
		return false, nil
	}
	dstDir := filepath.Join(l.root, filepath.FromSlash(to))
	if err := os.MkdirAll(dstDir, 0o755); err != nil {
		return false, err
	}
	dst := filepath.Join(dstDir, name)
	if _, err := os.Stat(dst); err == nil {
		return false, fmt.Errorf("cannot move %s: %s already exists", name, dst)
	}
	if err := os.Rename(src, dst); err != nil {
		return false, err
	}
	return true, nil
}

var unsafeChars = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

// SafeName turns an uploaded file name into a plain name: no folders, only letters, digits,
// '.', '_' and '-', at most 80 characters, without its extension.
func SafeName(name string) string {
	name = filepath.Base(strings.ReplaceAll(name, `\`, "/"))
	name = strings.TrimSuffix(name, filepath.Ext(name))
	name = strings.Trim(unsafeChars.ReplaceAllString(name, "_"), "._-")
	if len(name) > 80 {
		name = name[:80]
	}
	if name == "" {
		name = "photo"
	}
	return name
}

// Save stores an uploaded image in folder (PendingFolder, ReviewFolder or WishlistFolder) as
// base plus the extension of its real type, adding -2, -3… when the name is already used
// anywhere under the root (names must stay unique). It never overwrites a file.
func (l *Library) Save(folder, base string, r io.Reader) (Photo, error) {
	if !l.Configured() {
		return Photo{}, errors.New("photo folder not configured")
	}
	if folder != PendingFolder && folder != ReviewFolder && folder != WishlistFolder {
		return Photo{}, fmt.Errorf("cannot save photos in %q", folder)
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	existing, err := l.List()
	if err != nil {
		return Photo{}, err
	}
	used := map[string]bool{}
	for _, p := range existing {
		used[strings.ToLower(p.Name)] = true
	}
	dir := filepath.Join(l.root, filepath.FromSlash(folder))
	name, _, err := imagefile.Write(dir, base, r, func(n string) bool { return used[strings.ToLower(n)] })
	if err != nil {
		return Photo{}, err
	}
	dst := filepath.Join(dir, name)
	info, err := os.Stat(dst)
	if err != nil {
		return Photo{}, err
	}
	return Photo{Name: name, Folder: folder, Size: info.Size(), Modified: info.ModTime()}, nil
}

// Thumb returns the file of a photo's thumbnail (ADR-0019), making it when it is missing or
// stale; ErrUnsupported when the photo cannot be reduced. Photos are keyed by name, which is
// unique under the root, so a photo moved to another folder keeps its thumbnail.
func (l *Library) Thumb(name string) (string, error) {
	p, err := l.Find(name)
	if err != nil {
		return "", err
	}
	s, err := thumbs.Stat(name, p)
	if err != nil {
		return "", err
	}
	return l.thumbs.Get(s)
}

// RefreshThumbs brings the thumbnails in line with list, every photo now under the root:
// those of photos gone or changed are removed, the missing ones are made in the background.
// It returns how many are being made.
func (l *Library) RefreshThumbs(list []Photo) int {
	if !l.Configured() {
		return 0
	}
	sources := make([]thumbs.Source, 0, len(list))
	for _, p := range list {
		path := filepath.Join(l.root, filepath.FromSlash(p.Folder), p.Name)
		sources = append(sources, thumbs.Source{Key: p.Name, Path: path, Size: p.Size, Modified: p.Modified})
	}
	return l.thumbs.Refresh("", sources)
}

// WarmThumbs refreshes the thumbnails of every photo (at start-up, so the photos copied in
// by hand meanwhile are ready when shown). It returns how many are being made.
func (l *Library) WarmThumbs() int {
	if !l.Configured() {
		return 0
	}
	list, err := l.List()
	if err != nil {
		return 0 // unreadable: better to remove nothing
	}
	return l.RefreshThumbs(list)
}

// WaitThumbs returns once the thumbnails being made in the background are done.
func (l *Library) WaitThumbs() {
	if l.Configured() {
		l.thumbs.Wait()
	}
}
