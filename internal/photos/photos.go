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
// Photos deleted from the interface wait in .trash/, under the folder they were in, to be
// restored or deleted for good (ADR-0037; trash.go).
//
// Every photo has a reduced copy in .thumbs/ for the interface's grids (ADR-0019); hidden
// folders are not part of the layout.
package photos

import (
	"bytes"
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
	Name      string    `json:"name"`
	Folder    string    `json:"folder"` // relative to the root, with "/" ("" for the root itself)
	Size      int64     `json:"size"`
	Modified  time.Time `json:"modified"`
	Thumbnail bool      `json:"thumbnail"` // a thumbnail can be made of it; not of WebP (ADR-0030)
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
		out = append(out, Photo{Name: d.Name(), Folder: filepath.ToSlash(rel), Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(d.Name())})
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

// ErrClash is returned by Settle when review/processed/ already has a photo of that name with
// other bytes: the one in review/ stays, for the owner to tell which to keep (ADR-0079).
var ErrClash = errors.New("a different photo of that name is already in review/processed/")

// Settle moves a photo that is directly in review/ to review/processed/. Photos elsewhere
// are left alone. When review/processed/ already has one of that name with the same bytes,
// this one is a copy and goes to the trash instead, where it can be restored (ADR-0079); with
// other bytes it stays, and ErrClash says so. It reports whether the photo left review/.
func (l *Library) Settle(name string) (bool, error) {
	moved, err := l.move(name, ReviewFolder, ProcessedFolder)
	if !errors.Is(err, errTaken) {
		return moved, err
	}
	same, err := sameBytes(filepath.Join(l.root, ReviewFolder, name), filepath.Join(l.root, filepath.FromSlash(ProcessedFolder), name))
	if err != nil {
		return false, err
	}
	if !same {
		return false, fmt.Errorf("cannot move %s: %w", name, ErrClash)
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, err := l.trashFile(ReviewFolder, name); err != nil {
		return false, err
	}
	return true, nil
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

// errTaken is returned by move when the destination already has a file of that name.
var errTaken = errors.New("already exists")

func (l *Library) move(name, from, to string) (bool, error) {
	if !l.Configured() || !ValidName(name) {
		return false, nil
	}
	l.settle()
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
		return false, fmt.Errorf("cannot move %s: %s %w", name, dst, errTaken)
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
	return Photo{Name: name, Folder: folder, Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(name)}, nil
}

// SaveUnique is Save, but when a photo with the same bytes is already directly in folder it
// keeps that one: the copy just written is removed and the photo there is returned, with
// reused true (ADR-0029). The same picture uploaded again is not stored twice.
func (l *Library) SaveUnique(folder, base string, r io.Reader) (Photo, bool, error) {
	p, err := l.Save(folder, base, r)
	if err != nil {
		return p, false, err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	list, err := l.List()
	if err != nil {
		return p, false, err
	}
	dir := filepath.Join(l.root, filepath.FromSlash(folder))
	saved := filepath.Join(dir, p.Name)
	for _, o := range list {
		if o.Folder != folder || o.Name == p.Name || o.Size != p.Size {
			continue
		}
		same, err := sameBytes(saved, filepath.Join(dir, o.Name))
		if err != nil {
			return p, false, err
		}
		if same {
			if err := os.Remove(saved); err != nil {
				return p, false, err
			}
			return o, true, nil
		}
	}
	return p, false, nil
}

// sameBytes tells whether two files hold the same bytes.
func sameBytes(a, b string) (bool, error) {
	fa, err := os.Open(a)
	if err != nil {
		return false, err
	}
	defer func() { _ = fa.Close() }()
	fb, err := os.Open(b)
	if err != nil {
		return false, err
	}
	defer func() { _ = fb.Close() }()
	ba, bb := make([]byte, 64*1024), make([]byte, 64*1024)
	for {
		na, ea := io.ReadFull(fa, ba)
		nb, eb := io.ReadFull(fb, bb)
		if na != nb || !bytes.Equal(ba[:na], bb[:nb]) {
			return false, nil
		}
		if ea == io.EOF || ea == io.ErrUnexpectedEOF {
			return eb == io.EOF || eb == io.ErrUnexpectedEOF, nil
		}
		if ea != nil {
			return false, ea
		}
		if eb != nil {
			return false, eb
		}
	}
}

// Unbind renames a photo directly in review/ that is named after an entry (REV-0003_box.jpg)
// so that it is no longer that entry's (box.jpg, or box-2.jpg when taken): it goes back to
// the photos no entry has (ADR-0029). It returns the photo under its new name.
func (l *Library) Unbind(name, entry string) (Photo, error) {
	rest, ok := strings.CutPrefix(name, entry)
	if !l.Configured() || !ValidName(name) || entry == "" || !ok || (rest != "" && rest[0] >= '0' && rest[0] <= '9') {
		return Photo{}, fmt.Errorf("%s is not named after %s", name, entry)
	}
	l.settle()
	l.mu.Lock()
	defer l.mu.Unlock()
	dir := filepath.Join(l.root, filepath.FromSlash(ReviewFolder))
	src := filepath.Join(dir, name)
	if _, err := os.Stat(src); err != nil {
		return Photo{}, ErrNotFound
	}
	ext := filepath.Ext(name)
	base := strings.Trim(strings.TrimSuffix(rest, ext), "._-")
	if base == "" {
		base = "photo"
	}
	list, err := l.List()
	if err != nil {
		return Photo{}, err
	}
	used := map[string]bool{}
	for _, p := range list {
		used[strings.ToLower(p.Name)] = true
	}
	to := base + ext
	for i := 2; used[strings.ToLower(to)]; i++ {
		to = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
	dst := filepath.Join(dir, to)
	if err := os.Rename(src, dst); err != nil {
		return Photo{}, err
	}
	info, err := os.Stat(dst)
	if err != nil {
		return Photo{}, err
	}
	return Photo{Name: to, Folder: ReviewFolder, Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(to)}, nil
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
	sources = append(sources, l.trashSources()...) // the trash keeps its thumbnails too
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

// settle waits for the thumbnails being made in the background before a photo is moved,
// renamed or deleted: one may be reading it, and Windows refuses to move or delete a file
// that is open. Not with mu held: waiting with it would hold up every other change.
func (l *Library) settle() {
	l.WaitThumbs()
}

// WaitThumbs returns once the thumbnails being made in the background are done.
func (l *Library) WaitThumbs() {
	if l.Configured() {
		l.thumbs.Wait()
	}
}
