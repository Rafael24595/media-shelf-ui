package thumbs

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// picture writes a w×h PNG of one colour at root/rel and returns its Source under key.
func picture(t *testing.T, root, rel, key string, w, h int, c color.RGBA) Source {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := 0; i < len(img.Pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, img))
	p := filepath.Join(root, filepath.FromSlash(rel))
	require.Nil(t, os.MkdirAll(filepath.Dir(p), 0o755))
	require.Nil(t, os.WriteFile(p, b.Bytes(), 0o644))
	s, err := Stat(key, p)
	require.Nil(t, err)
	return s
}

// files lists what is under the thumbnails folder, relative to it, with "/".
func files(t *testing.T, root string) []string {
	t.Helper()
	out := []string{}
	dir := filepath.Join(root, Folder)
	_ = filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			rel, _ := filepath.Rel(dir, p)
			out = append(out, filepath.ToSlash(rel))
		}
		return nil
	})
	sort.Strings(out)
	return out
}

func size(t *testing.T, p string) image.Rectangle {
	t.Helper()
	f, err := os.Open(p)
	require.Nil(t, err)
	defer func() { _ = f.Close() }()
	img, err := jpeg.Decode(f)
	require.Nil(t, err)
	return img.Bounds()
}

func TestGetMakesTheThumbnailOnce(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	s := picture(t, root, "pending/IMG_1.png", "IMG_1.png", 1200, 900, color.RGBA{200, 0, 0, 255})
	assert.False(t, c.Has(s))

	p, err := c.Get(s)
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(root, Folder, "IMG_1.png-"+s.Version()+".jpg"), p)
	assert.Equal(t, image.Rect(0, 0, Size, 405), size(t, p), "fits in the square, same proportions")
	assert.True(t, c.Has(s))

	before, _ := os.Stat(p)
	again, err := c.Get(s)
	require.Nil(t, err)
	after, _ := os.Stat(again)
	assert.Equal(t, p, again)
	assert.True(t, before.ModTime().Equal(after.ModTime()), "not made again")
}

func TestKeysWithFoldersKeepThemApart(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	a := picture(t, root, "MOV-0001/cover.png", "MOV-0001/cover.png", 300, 450, color.RGBA{0, 0, 200, 255})
	b := picture(t, root, "MOV-0002/cover.png", "MOV-0002/cover.png", 300, 450, color.RGBA{0, 200, 0, 255})
	_, err := c.Get(a)
	require.Nil(t, err)
	_, err = c.Get(b)
	require.Nil(t, err)
	assert.DeepEqual(t, []string{"MOV-0001/cover.png-" + a.Version() + ".jpg", "MOV-0002/cover.png-" + b.Version() + ".jpg"}, files(t, root))
}

func TestAChangedImageGetsANewThumbnail(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	first := picture(t, root, "MOV-0001/cover.png", "MOV-0001/cover.png", 400, 600, color.RGBA{200, 0, 0, 255})
	_, err := c.Get(first)
	require.Nil(t, err)

	// replaced by hand keeping the old modification time, as a copy in Explorer does
	second := picture(t, root, "MOV-0001/cover.png", "MOV-0001/cover.png", 500, 500, color.RGBA{0, 200, 0, 255})
	require.Nil(t, os.Chtimes(second.Path, first.Modified, first.Modified))
	second, _ = Stat(second.Key, second.Path)
	assert.NotEqual(t, first.Version(), second.Version(), "the size changed")
	p, err := c.Get(second)
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 500, 500), size(t, p), "the new image, not enlarged")
	assert.DeepEqual(t, []string{"MOV-0001/cover.png-" + second.Version() + ".jpg"}, files(t, root), "the stale one is removed")
}

func TestWhatCannotBeReduced(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	webp := filepath.Join(root, "a.webp")
	require.Nil(t, os.WriteFile(webp, append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), make([]byte, 40)...), 0o644))
	s, _ := Stat("a.webp", webp)
	_, err := c.Get(s)
	assert.True(t, errors.Is(err, ErrUnsupported))
	assert.False(t, Reducible("a.webp"))
	assert.True(t, Reducible("a.JPG"))

	damaged := filepath.Join(root, "b.png")
	require.Nil(t, os.WriteFile(damaged, append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 600)...), 0o644))
	s, _ = Stat("b.png", damaged)
	_, err = c.Get(s)
	assert.True(t, errors.Is(err, ErrUnsupported))
	assert.True(t, c.failed["b.png-"+s.Version()+".jpg"], "remembered: not decoded again on every request")
	assert.DeepEqual(t, []string{}, files(t, root), "nothing left behind")

	// fixed: a new version, tried again
	fixed := picture(t, root, "b.png", "b.png", 10, 10, color.RGBA{1, 2, 3, 255})
	_, err = c.Get(fixed)
	assert.Nil(t, err)
}

func TestKeysCannotLeaveTheFolder(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	s := picture(t, root, "x.png", "x.png", 4, 4, color.RGBA{1, 2, 3, 255})
	for _, key := range []string{"", "../x.png", "/x.png", `a\x.png`, "a/../../x.png", "./x.png", "a//x.png"} {
		s.Key = key
		_, err := c.Get(s)
		assert.NotNil(t, err, "key %q", key)
		assert.False(t, c.enqueue(s), "key %q", key)
	}
	assert.DeepEqual(t, []string{}, files(t, root))
}

func TestManyAskingAtOnceGetTheSameThumbnail(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	s := picture(t, root, "IMG_1.png", "IMG_1.png", 1500, 1000, color.RGBA{200, 0, 0, 255})
	var wg sync.WaitGroup
	paths := make([]string, 8)
	errs := make([]error, 8)
	for i := range paths {
		wg.Add(1)
		go func() {
			defer wg.Done()
			paths[i], errs[i] = c.Get(s)
		}()
	}
	wg.Wait()
	for i := range paths {
		require.Nil(t, errs[i])
		assert.Equal(t, paths[0], paths[i])
	}
	assert.DeepEqual(t, []string{"IMG_1.png-" + s.Version() + ".jpg"}, files(t, root), "one thumbnail, no temporary files left")
}

func TestRefreshMakesTheMissingInTheBackground(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	a := picture(t, root, "pending/a.png", "a.png", 800, 600, color.RGBA{200, 0, 0, 255})
	b := picture(t, root, "review/b.png", "b.png", 600, 800, color.RGBA{0, 200, 0, 255})
	webp := filepath.Join(root, "c.webp")
	require.Nil(t, os.WriteFile(webp, []byte("RIFF\x24\x00\x00\x00WEBPVP8 "), 0o644))
	w, _ := Stat("c.webp", webp)

	assert.Equal(t, 2, c.Refresh("", []Source{a, b, w}), "WebP is not queued")
	assert.Equal(t, 0, c.Refresh("", []Source{a, b, w}), "already queued or made: not twice")
	c.Wait()
	assert.True(t, c.Has(a) && c.Has(b))
	assert.Equal(t, 0, c.Refresh("", []Source{a, b, w}), "nothing missing")
}

func TestRefreshRemovesWhatIsNoLongerThere(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	keep := picture(t, root, "MOV-0001/cover.png", "MOV-0001/cover.png", 30, 45, color.RGBA{200, 0, 0, 255})
	gone := picture(t, root, "MOV-0001/back.png", "MOV-0001/back.png", 30, 45, color.RGBA{0, 200, 0, 255})
	other := picture(t, root, "MOV-0002/cover.png", "MOV-0002/cover.png", 30, 45, color.RGBA{0, 0, 200, 255})
	for _, s := range []Source{keep, gone, other} {
		_, err := c.Get(s)
		require.Nil(t, err)
	}
	thumbs := filepath.Join(root, Folder)
	// a thumbnail of the old layout (ADR-0017) and two half-written ones, one old
	require.Nil(t, os.WriteFile(filepath.Join(thumbs, "MOV-0001-1a-2b.jpg"), []byte("x"), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(thumbs, "MOV-0001", tempPrefix+"new.jpg"), []byte("x"), 0o644))
	old := filepath.Join(thumbs, "MOV-0001", tempPrefix+"old.jpg")
	require.Nil(t, os.WriteFile(old, []byte("x"), 0o644))
	long := time.Now().Add(-2 * staleTemp)
	require.Nil(t, os.Chtimes(old, long, long))

	// an item's own scope: only its folder
	c.Refresh("MOV-0001", []Source{keep})
	assert.DeepEqual(t, []string{
		"MOV-0001-1a-2b.jpg",
		"MOV-0001/" + tempPrefix + "new.jpg",
		"MOV-0001/cover.png-" + keep.Version() + ".jpg",
		"MOV-0002/cover.png-" + other.Version() + ".jpg",
	}, files(t, root))

	// everything: MOV-0002 is gone too, and its folder with it
	c.Refresh("", []Source{keep})
	assert.DeepEqual(t, []string{"MOV-0001/" + tempPrefix + "new.jpg", "MOV-0001/cover.png-" + keep.Version() + ".jpg"}, files(t, root))
	_, err := os.Stat(filepath.Join(thumbs, "MOV-0002"))
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(thumbs)
	assert.Nil(t, err, "the folder itself stays")
}

func TestRefreshWithoutAFolderYet(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	assert.Equal(t, 0, c.Refresh("", nil))
	assert.Equal(t, 0, c.Refresh("MOV-0001", nil))
	_, err := os.Stat(filepath.Join(root, Folder))
	assert.True(t, os.IsNotExist(err), "nothing made for nothing")
}

// The covers' small thumbnails (ADR-0059): their own size, in their own folder, which a
// cache of another size never prunes.
func TestASizedCacheKeepsItsOwnSizeAndFolder(t *testing.T) {
	root := t.TempDir()
	big, small := New(root), NewSized(root, ListFolder, ListSize)
	s := picture(t, root, "MOV-0001/cover.png", "MOV-0001/cover.png", 1000, 1500, color.RGBA{0, 0, 200, 255})

	p, err := small.Get(s)
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(root, ListFolder, "MOV-0001", "cover.png-"+s.Version()+".jpg"), p)
	assert.Equal(t, image.Rect(0, 0, 160, 240), size(t, p), "a 2:3 cover in the list's square")
	q, err := big.Get(s)
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 360, 540), size(t, q), "the other cache keeps its size")

	big.Refresh("", nil) // every image gone, for the big cache
	_, err = os.Stat(p)
	assert.Nil(t, err, "the small one is not the big cache's to prune")
}
