// Package imagefile recognises image files by their content and writes them safely. The photo
// folder (internal/photos) and the item images (internal/images) both use it.
package imagefile

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// MaxSize is the largest image accepted.
const MaxSize = 25 << 20

// ErrNotImage is returned for content that is not a supported image.
var ErrNotImage = errors.New("not a JPEG, PNG, WebP or GIF image")

var extFor = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}

// Extensions are the extensions of the supported types (lowercase, with the dot).
var Extensions = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true}

// Ext is the extension for content starting with head, or "" when it is not a supported
// image.
func Ext(head []byte) string { return extFor[http.DetectContentType(head)] }

// IsImage tells whether the file at path has a supported extension and its content is an
// image of a supported type: a file that would show as a broken image is not one.
func IsImage(path string) bool {
	if !Extensions[strings.ToLower(filepath.Ext(path))] {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }() // read only: closing cannot lose anything
	head := make([]byte, 512)
	n, _ := io.ReadFull(f, head)
	return n > 0 && Ext(head[:n]) != ""
}

// Write stores the image read from r in dir as base plus the extension of its real type,
// adding -2, -3… while taken says the name is used. It writes to a temporary file and
// renames it, never overwriting a file. It returns the name and size written.
func Write(dir, base string, r io.Reader, taken func(name string) bool) (string, int64, error) {
	head := make([]byte, 512)
	n, err := io.ReadFull(r, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", 0, ErrNotImage
	}
	head = head[:n]
	ext := Ext(head)
	if ext == "" {
		return "", 0, ErrNotImage
	}
	name := base + ext
	for i := 2; taken(name); i++ {
		name = fmt.Sprintf("%s-%d%s", base, i, ext)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", 0, err
	}
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return "", 0, err
	}
	defer func() { _ = os.Remove(tmp.Name()) }() // nothing left behind when it fails; a no-op once renamed
	size, err := io.Copy(tmp, io.MultiReader(strings.NewReader(string(head)), io.LimitReader(r, MaxSize+1-int64(len(head)))))
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return "", 0, err
	}
	if size > MaxSize {
		return "", 0, fmt.Errorf("larger than %d MB", MaxSize>>20)
	}
	dst := filepath.Join(dir, name)
	if _, err := os.Stat(dst); err == nil {
		return "", 0, fmt.Errorf("%s already exists", name)
	}
	if err := os.Rename(tmp.Name(), dst); err != nil {
		return "", 0, err
	}
	return name, size, nil
}
