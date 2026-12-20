// Package stats measures what the data takes on disk (ADR-0045): the data files, the item
// images, the photos, the thumbnail caches and the trash. It only reads; every figure is
// worked out when asked, so it is never stale.
package stats

import (
	"cmp"
	"encoding/csv"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Usage is a number of files and the bytes they take.
type Usage struct {
	Files int   `json:"files"`
	Bytes int64 `json:"bytes"`
}

func (u *Usage) add(size int64) {
	u.Files++
	u.Bytes += size
}

// DataFile is a file of the data folder; Rows only for CSV files (the header not counted).
type DataFile struct {
	Name     string    `json:"name"`
	Bytes    int64     `json:"bytes"`
	Rows     int       `json:"rows"`
	Modified time.Time `json:"modified"`
}

// DataFiles lists the files directly in dir, hidden ones left out, by name.
func DataFiles(dir string) ([]DataFile, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	out := []DataFile{}
	for _, e := range entries {
		if e.IsDir() || hidden(e.Name()) {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue // gone since listed
		}
		f := DataFile{Name: e.Name(), Bytes: info.Size(), Modified: info.ModTime()}
		if strings.EqualFold(filepath.Ext(e.Name()), ".csv") {
			f.Rows, _ = csvRows(filepath.Join(dir, e.Name())) // an unreadable file shows no rows; validation tells why
		}
		out = append(out, f)
	}
	return out, nil
}

// csvRows counts the records of a CSV file after its header, quoted line breaks included.
func csvRows(path string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer func() { _ = f.Close() }() // read only: nothing to lose
	r := csv.NewReader(f)
	r.FieldsPerRecord = -1
	r.ReuseRecord = true
	n := -1
	for {
		if _, err := r.Read(); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return 0, err
		}
		n++
	}
	return max(n, 0), nil
}

// Tree is the usage of every file under root, at any depth; a missing root is empty.
func Tree(root string) (Usage, error) {
	var u Usage
	err := walk(root, func(_ string, info fs.FileInfo) { u.add(info.Size()) })
	return u, err
}

// Folder is the usage of the files directly in a folder (Name relative to the root, with
// "/", "" for the root itself).
type Folder struct {
	Name string `json:"name"`
	Usage
}

// Folders is the usage of each folder under root that holds files, hidden folders (the
// thumbnails, the trash) left out, by name.
func Folders(root string) ([]Folder, error) {
	by := map[string]*Usage{}
	err := walkVisible(root, func(p string, info fs.FileInfo) {
		rel, _ := filepath.Rel(root, filepath.Dir(p))
		name := filepath.ToSlash(rel)
		if name == "." {
			name = ""
		}
		if by[name] == nil {
			by[name] = &Usage{}
		}
		by[name].add(info.Size())
	})
	out := make([]Folder, 0, len(by))
	for name, u := range by {
		out = append(out, Folder{Name: name, Usage: *u})
	}
	slices.SortFunc(out, func(a, b Folder) int { return strings.Compare(a.Name, b.Name) })
	return out, err
}

// Image is a file of an item's images.
type Image struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Bytes int64  `json:"bytes"`
}

// Gallery is the usage of the item images (one folder per id under root, ADR-0015).
type Gallery struct {
	ByPrefix       map[string]Usage `json:"by_prefix"`        // the id's prefix (MOV, GAM…) -> its images
	Items          map[string]int   `json:"items"`            // the id's prefix -> how many items have images
	Shared         Usage            `json:"shared"`           // images that are the same file as a photo (a hard link): they take no space of their own
	SharedByPrefix map[string]Usage `json:"shared_by_prefix"` // the id's prefix -> its images shared with a photo, part of by_prefix
	Largest        []Image          `json:"largest"`          // the largest images, largest first
}

// Images measures the gallery at root; photos is the photo folder, to tell the images linked
// to a photo (empty: none are). At most top images are listed as the largest.
func Images(root, photos string, top int) (Gallery, error) {
	g := Gallery{ByPrefix: map[string]Usage{}, Items: map[string]int{}, SharedByPrefix: map[string]Usage{}, Largest: []Image{}}
	linked := photoFiles(photos)
	entries, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return g, nil
	}
	if err != nil {
		return g, err
	}
	var all []Image
	for _, e := range entries {
		if !e.IsDir() || hidden(e.Name()) {
			continue
		}
		id := e.Name()
		prefix, _, _ := strings.Cut(id, "-")
		files, err := os.ReadDir(filepath.Join(root, id))
		if err != nil {
			continue // gone since listed
		}
		had := false
		for _, f := range files {
			info, err := f.Info()
			if err != nil || !info.Mode().IsRegular() {
				continue
			}
			had = true
			u := g.ByPrefix[prefix]
			u.add(info.Size())
			g.ByPrefix[prefix] = u
			if linked.same(f.Name(), info) {
				g.Shared.add(info.Size())
				s := g.SharedByPrefix[prefix]
				s.add(info.Size())
				g.SharedByPrefix[prefix] = s
			}
			all = append(all, Image{ID: id, Name: f.Name(), Bytes: info.Size()})
		}
		if had {
			g.Items[prefix]++
		}
	}
	slices.SortStableFunc(all, func(a, b Image) int { return cmp.Compare(b.Bytes, a.Bytes) })
	g.Largest = append(g.Largest, all[:min(top, len(all))]...)
	return g, nil
}

// photoIndex holds the photos by base name without extension, folded, to find the photo an
// image was linked from: a linked image keeps the photo's name (images.Gallery.Link).
type photoIndex map[string][]fs.FileInfo

func photoFiles(root string) photoIndex {
	idx := photoIndex{}
	if root == "" {
		return idx
	}
	_ = walkVisible(root, func(p string, info fs.FileInfo) { // an unreadable photo is just not matched
		idx[stem(p)] = append(idx[stem(p)], info)
	})
	return idx
}

func (idx photoIndex) same(name string, info fs.FileInfo) bool {
	for _, p := range idx[stem(name)] {
		if os.SameFile(p, info) {
			return true
		}
	}
	return false
}

func stem(p string) string {
	base := filepath.Base(p)
	return strings.ToLower(strings.TrimSuffix(base, filepath.Ext(base)))
}

func hidden(name string) bool { return strings.HasPrefix(name, ".") }

// walk calls fn for every regular file under root; a missing root has none.
func walk(root string, fn func(string, fs.FileInfo)) error {
	return walkDir(root, false, fn)
}

// walkVisible is walk without hidden folders and files.
func walkVisible(root string, fn func(string, fs.FileInfo)) error {
	return walkDir(root, true, fn)
}

func walkDir(root string, skipHidden bool, fn func(string, fs.FileInfo)) error {
	if root == "" {
		return nil
	}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == root {
				return err
			}
			return nil // a file or folder gone since listed, or unreadable: left out
		}
		if skipHidden && p != root && hidden(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		if info, err := d.Info(); err == nil {
			fn(p, info)
		}
		return nil
	})
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}
