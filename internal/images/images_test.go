package images

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/imagefile"
)

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 2, 2))))
	return b.Bytes()
}

func names(list []Image) []string {
	n := []string{}
	for _, i := range list {
		if i.Cover {
			n = append(n, "*"+i.Name)
		} else {
			n = append(n, i.Name)
		}
	}
	return n
}

func TestNotConfigured(t *testing.T) {
	g := New("")
	assert.False(t, g.Configured())
	_, err := g.List("MOV-0001")
	assert.ErrorIs(t, ErrNotConfigured, err)
	covers, err := g.Covers()
	require.Nil(t, err)
	assert.Equal(t, 0, len(covers))
}

func TestAnItemWithoutAFolderHasNoImages(t *testing.T) {
	list, err := New(t.TempDir()).List("MOV-0001")
	require.Nil(t, err)
	assert.Equal(t, 0, len(list))
}

func TestOnlyRealImagesAreListed(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "MOV-0001")
	require.Nil(t, os.MkdirAll(filepath.Join(dir, "sub"), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "b.png"), pngBytes(t), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), pngBytes(t), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "broken.jpg"), []byte("not an image"), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "empty.png"), nil, 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, ".hidden.png"), pngBytes(t), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "A.png"), pngBytes(t), 0o644))
	g := New(root)
	list, err := g.List("MOV-0001")
	require.Nil(t, err)
	assert.DeepEqual(t, []string{"*cover.png", "A.png", "b.png"}, names(list), "cover first, then by name; nothing that would show broken")
	_, err = g.Path("MOV-0001", "broken.jpg")
	assert.ErrorIs(t, ErrNotFound, err)
	_, err = g.Path("MOV-0001", "../MOV-0001/b.png")
	assert.ErrorIs(t, ErrNotFound, err)
	_, err = g.List("../etc")
	assert.NotNil(t, err)
}

func TestSaveSetCoverAndRemove(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	a, err := g.Save("MOV-0001", "front", bytes.NewReader(pngBytes(t)), false)
	require.Nil(t, err)
	assert.Equal(t, "front.png", a.Name)
	_, err = g.Save("MOV-0001", "front", bytes.NewReader(pngBytes(t)), false)
	require.Nil(t, err)
	_, err = g.Save("MOV-0001", "x", strings.NewReader("hello"), false)
	assert.ErrorIs(t, imagefile.ErrNotImage, err)
	c, err := g.Save("MOV-0001", "cover", bytes.NewReader(pngBytes(t)), false)
	require.Nil(t, err)
	assert.Equal(t, "image.png", c.Name, "the cover name is only given by SetCover")

	list, _ := g.List("MOV-0001")
	assert.DeepEqual(t, []string{"front-2.png", "front.png", "image.png"}, names(list))

	cov, err := g.SetCover("MOV-0001", "front.png", 0)
	require.Nil(t, err)
	assert.Equal(t, "cover.png", cov.Name)
	_, err = g.SetCover("MOV-0001", "image.png", 0)
	require.Nil(t, err)
	list, _ = g.List("MOV-0001")
	assert.DeepEqual(t, []string{"*cover.png", "former-cover.png", "front-2.png"}, names(list), "the previous cover is kept")

	s, err := g.Save("MOV-0001", "new", bytes.NewReader(pngBytes(t)), true)
	require.Nil(t, err)
	assert.True(t, s.Cover)
	list, _ = g.List("MOV-0001")
	assert.DeepEqual(t, []string{"*cover.png", "former-cover-2.png", "former-cover.png", "front-2.png"}, names(list))

	covers, err := g.Covers()
	require.Nil(t, err)
	assert.DeepEqual(t, map[string]string{"MOV-0001": "cover.png"}, covers)

	require.Nil(t, g.Remove("MOV-0001", "front-2.png", 0))
	require.Nil(t, g.Remove("MOV-0001", "cover.png", 0))
	_, err = os.Stat(filepath.Join(root, ".deleted", "MOV-0001", "front-2.png"))
	assert.Nil(t, err, "moved, not deleted")
	list, _ = g.List("MOV-0001")
	assert.DeepEqual(t, []string{"former-cover-2.png", "former-cover.png"}, names(list), "no cover left")
	assert.ErrorIs(t, ErrNotFound, g.Remove("MOV-0001", "front-2.png", 0))
}

// A page that has not caught up after a cover change acts on a name that is now another
// image: with the version it saw, it is refused and nothing moves (ADR-0047).
func TestActionsOnAnImageThatChangedAreRefused(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	old, err := g.Save("MOV-0001", "old", bytes.NewReader(pngBytes(t)), true)
	require.Nil(t, err)
	seen := old.Modified.UnixMilli() // the page lists cover.png at this version
	later := time.Now().Add(time.Minute)
	fresh, err := g.Save("MOV-0001", "fresh", bytes.NewReader(pngBytes(t)), false)
	require.Nil(t, err)
	require.Nil(t, os.Chtimes(filepath.Join(root, "MOV-0001", fresh.Name), later, later))
	_, err = g.SetCover("MOV-0001", fresh.Name, later.UnixMilli())
	require.Nil(t, err, "the version it was listed at")

	// the old cover is former-cover.png now; cover.png is the fresh image
	assert.ErrorIs(t, ErrChanged, g.Remove("MOV-0001", "cover.png", seen), "the page meant the old cover")
	_, err = g.SetCover("MOV-0001", "cover.png", seen)
	assert.ErrorIs(t, ErrChanged, err)
	list, _ := g.List("MOV-0001")
	assert.DeepEqual(t, []string{"*cover.png", "former-cover.png"}, names(list), "nothing moved")

	require.Nil(t, g.Remove("MOV-0001", "former-cover.png", seen), "the old cover by its new name and the version seen")
	assert.ErrorIs(t, ErrNotFound, g.Remove("MOV-0001", "former-cover.png", seen))
	require.Nil(t, g.Remove("MOV-0001", "cover.png", 0), "without a version, any")
}

func TestLinkAddsAPhotoOnce(t *testing.T) {
	root, src := t.TempDir(), filepath.Join(t.TempDir(), "PXL_1.jpg")
	// a PNG with a .jpg name is still an image; its extension is kept as found
	require.Nil(t, os.WriteFile(src, pngBytes(t), 0o644))
	g := New(root)
	a, err := g.Link("MOV-0001", src)
	require.Nil(t, err)
	assert.Equal(t, "PXL_1.jpg", a.Name)
	b, err := g.Link("MOV-0001", src)
	require.Nil(t, err)
	assert.Equal(t, "PXL_1.jpg", b.Name, "the same photo is not added twice")
	_, err = g.Link("MOV-0002", src)
	require.Nil(t, err, "the same photo can show several items")
	list, _ := g.List("MOV-0002")
	assert.Equal(t, 1, len(list))
	bad := filepath.Join(t.TempDir(), "x.jpg")
	require.Nil(t, os.WriteFile(bad, []byte("no"), 0o644))
	_, err = g.Link("MOV-0001", bad)
	assert.ErrorIs(t, imagefile.ErrNotImage, err)
}

// Covers goes by the names in each item's folder: cover.<ext> as a file, in coverExts' order
// (ADR-0049).
func TestCoversGoByTheNames(t *testing.T) {
	root := t.TempDir()
	put := func(rel string) {
		require.Nil(t, os.MkdirAll(filepath.Dir(filepath.Join(root, rel)), 0o755))
		require.Nil(t, os.WriteFile(filepath.Join(root, rel), []byte("x"), 0o644))
	}
	put("MOV-0001/cover.png")
	put("MOV-0001/cover.jpg")
	put("MOV-0002/back.jpg")
	put("MOV-0003/Cover.WEBP")
	put("MOV-0004/cover.txt")
	require.Nil(t, os.MkdirAll(filepath.Join(root, "MOV-0005", "cover.jpg"), 0o755))
	put("notes/cover.jpg")
	covers, err := New(root).Covers()
	require.Nil(t, err)
	assert.DeepEqual(t, map[string]string{"MOV-0001": "cover.jpg", "MOV-0003": "Cover.WEBP"}, covers,
		"jpg before png; any case; not another extension, a folder, nor a folder that is not an item's")
}
