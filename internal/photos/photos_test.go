package photos

import (
	"bytes"
	"image"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/thumbs"
)

func write(t *testing.T, path string) {
	t.Helper()
	require.Nil(t, os.MkdirAll(filepath.Dir(path), 0o755))
	require.Nil(t, os.WriteFile(path, []byte("x"), 0o644))
}

func TestLibrary(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "pending", "processed", "A.jpg"))
	write(t, filepath.Join(root, "review", "REV-0001_back.jpg"))
	write(t, filepath.Join(root, "review", "notes.txt"))
	write(t, filepath.Join(root, ".hidden", "B.jpg"))
	l := New(root)

	list, err := l.List()
	require.Nil(t, err)
	require.Size(t, 2, list, "hidden folders and non-images must be skipped")
	assert.Equal(t, "pending/processed", list[0].Folder)
	assert.Equal(t, "review", list[1].Folder)

	p, err := l.Find("A.jpg")
	require.Nil(t, err)
	assert.Equal(t, "processed", filepath.Base(filepath.Dir(p)))

	for _, bad := range []string{"../A.jpg", "B.jpg", "notes.txt", "", "a/b.jpg", `..\A.jpg`} {
		_, err := l.Find(bad)
		assert.ErrorIs(t, ErrNotFound, err, "Find(%q)", bad)
	}

	moved, err := l.Settle("REV-0001_back.jpg")
	require.Nil(t, err)
	assert.True(t, moved, "a review photo must settle")
	_, err = os.Stat(filepath.Join(root, "review", "processed", "REV-0001_back.jpg"))
	assert.Nil(t, err, "photo not moved: %v", err)

	moved, _ = l.Settle("A.jpg")
	assert.False(t, moved, "photos outside review/ must not move")
	assert.False(t, New("").Configured(), "empty root must be unconfigured")
}

var jpegHead = []byte("\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")

func TestSave(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "pending", "processed", "shelf.jpg"))
	l := New(root)
	p, err := l.Save(ReviewFolder, "REV-0003_"+SafeName(`C:\fotos\Caja trasera (1).JPEG`), bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.Equal(t, "REV-0003_Caja_trasera_1.jpg", p.Name)
	assert.Equal(t, "review", p.Folder)

	// same name again (anywhere under the root) gets a suffix, never overwrites
	p2, err := l.Save(ReviewFolder, "REV-0003_Caja_trasera_1", bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.Equal(t, "REV-0003_Caja_trasera_1-2.jpg", p2.Name)

	p3, err := l.Save(PendingFolder, "shelf", bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.Equal(t, "shelf-2.jpg", p3.Name, "name used in another folder must not repeat")

	_, err = l.Save(PendingFolder, "x", strings.NewReader("<html>not an image</html>"))
	assert.ErrorIs(t, ErrNotImage, err)

	_, err = l.Save("review/processed", "x", bytes.NewReader(jpegHead))
	assert.NotNil(t, err, "saving outside pending/review must fail")

	big := io.MultiReader(bytes.NewReader(jpegHead), io.LimitReader(zeros{}, MaxUpload))
	_, err = l.Save(PendingFolder, "big", big)
	assert.NotNil(t, err, "oversized upload must fail")

	list, _ := l.List()
	assert.Size(t, 4, list, "rejected uploads must leave no files")

	for in, want := range map[string]string{"../../etc/passwd": "passwd", "": "photo", "a b/c d.png": "c_d", "...": "photo"} {
		assert.Equal(t, want, SafeName(in), "SafeName(%q)", in)
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = 0
	}
	return len(p), nil
}

// photo writes a w×h PNG at path.
func photo(t *testing.T, path string, w, h int) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range img.Pix {
		img.Pix[i] = 200
	}
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, img))
	require.Nil(t, os.MkdirAll(filepath.Dir(path), 0o755))
	require.Nil(t, os.WriteFile(path, b.Bytes(), 0o644))
}

func TestPhotoThumbnails(t *testing.T) {
	root := t.TempDir()
	photo(t, filepath.Join(root, "review", "REV-0001_a.png"), 1200, 900)
	photo(t, filepath.Join(root, "pending", "b.png"), 900, 1200)
	l := New(root)

	assert.Equal(t, 2, l.WarmThumbs(), "both copied in by hand")
	l.WaitThumbs()
	assert.Equal(t, 0, l.WarmThumbs(), "nothing left to make")
	list, _ := l.List()
	assert.Size(t, 2, list, "thumbnails are not photos")

	p, err := l.Thumb("REV-0001_a.png")
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(root, thumbs.Folder), filepath.Dir(p))

	// moved when its entry closes: same name, same file, same thumbnail
	moved, err := l.Settle("REV-0001_a.png")
	require.Nil(t, err)
	require.True(t, moved)
	again, err := l.Thumb("REV-0001_a.png")
	require.Nil(t, err)
	assert.Equal(t, p, again)

	// a photo removed by hand loses its thumbnail at the next refresh
	require.Nil(t, os.Remove(filepath.Join(root, "pending", "b.png")))
	list, _ = l.List()
	assert.Equal(t, 0, l.RefreshThumbs(list))
	entries, _ := os.ReadDir(filepath.Join(root, thumbs.Folder))
	assert.Size(t, 1, entries)

	_, err = l.Thumb("missing.png")
	assert.ErrorIs(t, ErrNotFound, err)
	assert.Equal(t, 0, New("").WarmThumbs())
	assert.Equal(t, 0, New("").RefreshThumbs(nil))
}

func TestSaveUnique(t *testing.T) {
	root := t.TempDir()
	l := New(root)
	first, reused, err := l.SaveUnique(ReviewFolder, "PXL_1", bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.False(t, reused)

	// the same bytes again, bound to an entry: the photo there is kept, no copy is left
	again, reused, err := l.SaveUnique(ReviewFolder, "REV-0004_PXL_1", bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.True(t, reused)
	assert.Equal(t, first.Name, again.Name)

	// other bytes, or the same ones in another folder, are new photos
	other, reused, err := l.SaveUnique(ReviewFolder, "PXL_2", bytes.NewReader(append(append([]byte{}, jpegHead...), 1)))
	require.Nil(t, err)
	assert.False(t, reused)
	assert.Equal(t, "PXL_2.jpg", other.Name)
	_, reused, err = l.SaveUnique(PendingFolder, "PXL_1", bytes.NewReader(jpegHead))
	require.Nil(t, err)
	assert.False(t, reused, "only photos of the same folder count")

	list, _ := l.List()
	assert.Size(t, 3, list)
}

func TestUnbind(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "review", "REV-0003_box.jpg"))
	write(t, filepath.Join(root, "review", "REV-0003_shelf.jpg"))
	write(t, filepath.Join(root, "review", "processed", "shelf.jpg"))
	write(t, filepath.Join(root, "review", "REV-0003.png"))
	l := New(root)

	p, err := l.Unbind("REV-0003_box.jpg", "REV-0003")
	require.Nil(t, err)
	assert.Equal(t, "box.jpg", p.Name)
	assert.Equal(t, "review", p.Folder)

	p, err = l.Unbind("REV-0003_shelf.jpg", "REV-0003")
	require.Nil(t, err)
	assert.Equal(t, "shelf-2.jpg", p.Name, "a name used anywhere under the root is not reused")

	p, err = l.Unbind("REV-0003.png", "REV-0003")
	require.Nil(t, err)
	assert.Equal(t, "photo.png", p.Name)

	_, err = l.Unbind("box.jpg", "REV-0003")
	assert.NotNil(t, err, "a photo not named after the entry is not its own")
	_, err = l.Unbind("REV-00031_x.jpg", "REV-0003")
	assert.NotNil(t, err, "REV-00031 is not REV-0003")
	_, err = l.Unbind("REV-0003_gone.jpg", "REV-0003")
	assert.ErrorIs(t, ErrNotFound, err)

	list, _ := l.List()
	names := []string{}
	for _, x := range list {
		names = append(names, x.Folder+"/"+x.Name)
	}
	assert.DeepEqual(t, []string{"review/box.jpg", "review/photo.png", "review/shelf-2.jpg", "review/processed/shelf.jpg"}, names)
}

func TestSettleACopyGoesToTheTrash(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "review", "A.jpg"))
	write(t, filepath.Join(root, "review", "processed", "A.jpg")) // same bytes
	l := New(root)

	moved, err := l.Settle("A.jpg")
	require.Nil(t, err)
	assert.True(t, moved, "the copy left review/")
	_, err = os.Stat(filepath.Join(root, "review", "A.jpg"))
	assert.True(t, os.IsNotExist(err), "the copy is still in review/")
	_, err = os.Stat(filepath.Join(root, TrashFolder, "review", "A.jpg"))
	assert.Nil(t, err, "the copy is not in the trash: %v", err)
	_, err = os.Stat(filepath.Join(root, "review", "processed", "A.jpg"))
	assert.Nil(t, err, "the settled photo must stay: %v", err)
}

func TestSettleADifferentPhotoOfTheSameNameStays(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "review", "A.jpg"))
	require.Nil(t, os.MkdirAll(filepath.Join(root, "review", "processed"), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(root, "review", "processed", "A.jpg"), []byte("other"), 0o644))
	l := New(root)

	moved, err := l.Settle("A.jpg")
	assert.False(t, moved)
	assert.ErrorIs(t, ErrClash, err)
	_, err = os.Stat(filepath.Join(root, "review", "A.jpg"))
	assert.Nil(t, err, "it must stay in review/: %v", err)
	trash, _ := l.TrashList()
	assert.Equal(t, 0, len(trash))
}
