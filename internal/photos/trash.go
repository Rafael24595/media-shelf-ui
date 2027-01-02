package photos

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"

	"media-shelf-ui/internal/thumbs"
)

// TrashFolder holds the photos deleted from the interface (ADR-0037), under the folder they
// were in: .trash/review/processed/box.jpg. It is hidden, so List, Find, the duplicate check
// and the photos of an entry do not see what it holds; .source/ is not in git, so the trash
// is the only way back for a photo deleted by mistake.
const TrashFolder = ".trash"

// thumbPrefix keys the thumbnails of the photos in the trash, apart from the others.
const thumbPrefix = "trash/"

// ErrTaken is returned by Restore when a photo with that name is already under the root.
var ErrTaken = errors.New("a photo with that name is already in the folders")

// layoutFolders are the folders a photo can be deleted from, and restored to.
var layoutFolders = []string{"", PendingFolder, PendingProcessedFolder, ReviewFolder, ProcessedFolder, WishlistFolder, WishlistProcessed}

// Trashed is a photo in the trash.
type Trashed struct {
	Path      string    `json:"path"`   // in the trash, with "/": its folder and name, the key of the other calls
	Name      string    `json:"name"`   // the name it had, and gets back
	Folder    string    `json:"folder"` // where it was, and goes back to
	Size      int64     `json:"size"`
	Modified  time.Time `json:"modified"`
	Thumbnail bool      `json:"thumbnail"`
}

// Trash moves the photo with that name to the trash, under the folder it was in; a photo of
// the same name already there is kept, and this one gets a free name in the trash, but keeps
// its own to go back with. With a folder, the photo of that name in that folder: two photos
// may share a name in different folders (ADR-0080); without, the first of that name.
func (l *Library) Trash(name, folder string) (Trashed, error) {
	if !l.Configured() || !ValidName(name) {
		return Trashed{}, ErrNotFound
	}
	l.settle()
	l.mu.Lock()
	defer l.mu.Unlock()
	list, err := l.List()
	if err != nil {
		return Trashed{}, err
	}
	i := slices.IndexFunc(list, func(p Photo) bool { return p.Name == name && (folder == "" || p.Folder == folder) })
	if i < 0 {
		return Trashed{}, ErrNotFound
	}
	p := list[i]
	rel, err := l.trashFile(p.Folder, name)
	if err != nil {
		return Trashed{}, err
	}
	return Trashed{Path: rel, Name: name, Folder: p.Folder, Size: p.Size, Modified: p.Modified, Thumbnail: p.Thumbnail}, nil
}

// trashFile moves folder/name to the trash, under its folder, with a free name there; it
// returns its path in the trash. The caller holds l.mu.
func (l *Library) trashFile(folder, name string) (string, error) {
	dir := filepath.Join(l.root, TrashFolder, filepath.FromSlash(folder))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	to := name
	for n := 2; exists(filepath.Join(dir, to)); n++ {
		to = fmt.Sprintf("%s~%d%s", base, n, ext)
	}
	if err := os.Rename(filepath.Join(l.root, filepath.FromSlash(folder), name), filepath.Join(dir, to)); err != nil {
		return "", err
	}
	return path.Join(folder, to), nil
}

// Namesakes is how many photos under the root have that name: more than one when a name is
// shared by photos in different folders (ADR-0079, ADR-0080).
func (l *Library) Namesakes(name string) (int, error) {
	list, err := l.List()
	n := 0
	for _, p := range list {
		if p.Name == name {
			n++
		}
	}
	return n, err
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// TrashList returns the photos in the trash, by folder and name.
func (l *Library) TrashList() ([]Trashed, error) {
	if !l.Configured() {
		return nil, nil
	}
	root := filepath.Join(l.root, TrashFolder)
	var out []Trashed
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) && p == root {
			return fs.SkipAll
		}
		if err != nil || d.IsDir() || !ValidName(d.Name()) {
			return err
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		t, ok := trashed(filepath.ToSlash(rel))
		if !ok {
			return nil // not put there by Trash
		}
		t.Size, t.Modified, t.Thumbnail = info.Size(), info.ModTime(), thumbs.Reducible(d.Name())
		out = append(out, t)
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out, err
}

// trashed reads a path in the trash: a folder of the layout and a name, with the ~n that
// Trash adds to a name taken in the trash taken away.
func trashed(rel string) (Trashed, bool) {
	clean := path.Clean(rel)
	if clean != rel || strings.HasPrefix(rel, "/") || strings.Contains(rel, "\\") {
		return Trashed{}, false
	}
	folder, file := path.Split(rel)
	folder = strings.TrimSuffix(folder, "/")
	if !ValidName(file) || !slices.Contains(layoutFolders, folder) {
		return Trashed{}, false
	}
	ext := path.Ext(file)
	base := strings.TrimSuffix(file, ext)
	if i := strings.LastIndex(base, "~"); i > 0 && isDigits(base[i+1:]) {
		base = base[:i]
	}
	return Trashed{Path: rel, Name: base + ext, Folder: folder}, true
}

func isDigits(s string) bool {
	return s != "" && strings.Trim(s, "0123456789") == ""
}

// TrashFile returns the file of a photo in the trash.
func (l *Library) TrashFile(rel string) (string, error) {
	if !l.Configured() {
		return "", ErrNotFound
	}
	if _, ok := trashed(rel); !ok {
		return "", ErrNotFound
	}
	p := filepath.Join(l.root, TrashFolder, filepath.FromSlash(rel))
	if !exists(p) {
		return "", ErrNotFound
	}
	return p, nil
}

// TrashThumb returns the thumbnail of a photo in the trash, as Thumb does for the others.
func (l *Library) TrashThumb(rel string) (string, error) {
	p, err := l.TrashFile(rel)
	if err != nil {
		return "", err
	}
	s, err := thumbs.Stat(thumbPrefix+rel, p)
	if err != nil {
		return "", err
	}
	return l.thumbs.Get(s)
}

// Restore puts a photo of the trash back where it was, with its name. It refuses when a
// photo of that name is in the folders again (names are unique under the root).
func (l *Library) Restore(rel string) (Photo, error) {
	src, err := l.TrashFile(rel)
	if err != nil {
		return Photo{}, err
	}
	t, _ := trashed(rel)
	l.settle()
	l.mu.Lock()
	defer l.mu.Unlock()
	list, err := l.List()
	if err != nil {
		return Photo{}, err
	}
	if slices.ContainsFunc(list, func(p Photo) bool { return strings.EqualFold(p.Name, t.Name) }) {
		return Photo{}, ErrTaken
	}
	dir := filepath.Join(l.root, filepath.FromSlash(t.Folder))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return Photo{}, err
	}
	dst := filepath.Join(dir, t.Name)
	if err := os.Rename(src, dst); err != nil {
		return Photo{}, err
	}
	info, err := os.Stat(dst)
	if err != nil {
		return Photo{}, err
	}
	return Photo{Name: t.Name, Folder: t.Folder, Size: info.Size(), Modified: info.ModTime(), Thumbnail: thumbs.Reducible(t.Name)}, nil
}

// Purge deletes a photo of the trash for good.
func (l *Library) Purge(rel string) error {
	p, err := l.TrashFile(rel)
	if err != nil {
		return err
	}
	l.settle()
	l.mu.Lock()
	defer l.mu.Unlock()
	return os.Remove(p)
}

// EmptyTrash deletes every photo of the trash for good, and returns how many.
func (l *Library) EmptyTrash() (int, error) {
	list, err := l.TrashList()
	if err != nil {
		return 0, err
	}
	l.settle()
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for _, t := range list {
		if err := os.Remove(filepath.Join(l.root, TrashFolder, filepath.FromSlash(t.Path))); err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}

// trashSources are the thumbnails of the trash, for RefreshThumbs to keep.
func (l *Library) trashSources() []thumbs.Source {
	list, err := l.TrashList()
	if err != nil {
		return nil
	}
	out := make([]thumbs.Source, 0, len(list))
	for _, t := range list {
		out = append(out, thumbs.Source{Key: thumbPrefix + t.Path, Path: filepath.Join(l.root, TrashFolder, filepath.FromSlash(t.Path)), Size: t.Size, Modified: t.Modified})
	}
	return out
}
