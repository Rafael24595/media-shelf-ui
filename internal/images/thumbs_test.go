package images

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/thumbs"
)

// poster is a w×h PNG of one colour.
func poster(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := 0; i < len(img.Pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, img))
	return b.Bytes()
}

// thumbFiles lists what is under .thumbs, relative to it, with "/".
func thumbFiles(t *testing.T, root string) []string { return filesIn(t, root, thumbs.Folder) }

// filesIn lists what is under root/folder, relative to it, with "/".
func filesIn(t *testing.T, root, folder string) []string {
	t.Helper()
	dir := filepath.Join(root, folder)
	out := []string{}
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

func TestTheCoverGetsAThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	_, _, err := g.Thumb("MOV-0001")
	assert.ErrorIs(t, ErrNoThumb, err, "no cover yet")

	_, err = g.Save("MOV-0001", bytes.NewReader(poster(t, 1000, 1500, color.RGBA{200, 0, 0, 255})), true)
	require.Nil(t, err)
	path, version, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(root, ".thumbs", "MOV-0001", "cover.png-"+version+".jpg"), path)
	f, err := os.Open(path)
	require.Nil(t, err)
	img, err := jpeg.Decode(f)
	require.Nil(t, err)
	require.Nil(t, f.Close())
	assert.Equal(t, image.Rect(0, 0, 360, 540), img.Bounds(), "a 2:3 cover fits in the square")

	thumbs, err := g.Thumbs()
	require.Nil(t, err)
	assert.DeepEqual(t, map[string]string{"MOV-0001": version}, thumbs)
	list, _ := g.List("MOV-0001")
	assert.Size(t, 1, list, "the thumbnail is not one of the item's images")

	// asked again: the same file, not made again
	before, _ := os.Stat(path)
	again, _, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	after, _ := os.Stat(again)
	assert.Equal(t, path, again)
	assert.True(t, before.ModTime().Equal(after.ModTime()))
}

func TestAChangedCoverGetsANewThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	_, err := g.Save("MOV-0001", bytes.NewReader(poster(t, 400, 600, color.RGBA{200, 0, 0, 255})), true)
	require.Nil(t, err)
	_, first, err := g.Thumb("MOV-0001")
	require.Nil(t, err)

	// another image becomes the cover through the application
	_, err = g.Save("MOV-0001", bytes.NewReader(poster(t, 300, 600, color.RGBA{0, 0, 200, 255})), false)
	require.Nil(t, err)
	_, err = g.SetCover("MOV-0001", "MOV-0001-001.png", 0)
	require.Nil(t, err)
	_, second, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	assert.NotEqual(t, first, second)
	assert.DeepEqual(t, []string{"MOV-0001/cover.png-" + second + ".jpg"}, thumbFiles(t, root), "the stale one is removed")

	// a cover replaced by hand, keeping the old modification time (as a copy in Explorer does)
	cover := filepath.Join(root, "MOV-0001", "cover.png")
	info, _ := os.Stat(cover)
	require.Nil(t, os.WriteFile(cover, poster(t, 500, 500, color.RGBA{0, 200, 0, 255}), 0o644))
	require.Nil(t, os.Chtimes(cover, info.ModTime(), info.ModTime()))
	path, third, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	assert.NotEqual(t, second, third, "the size changed")
	f, err := os.Open(path)
	require.Nil(t, err)
	img, err := jpeg.Decode(f)
	require.Nil(t, err)
	require.Nil(t, f.Close())
	r, gr, _, _ := img.At(10, 10).RGBA()
	assert.True(t, gr > r, "the new cover's thumbnail")

	// the cover removed: no thumbnail, and once refreshed the old one goes while the other
	// image gets its own
	require.Nil(t, g.Remove("MOV-0001", "cover.png", 0))
	_, _, err = g.Thumb("MOV-0001")
	assert.ErrorIs(t, ErrNoThumb, err)
	g.RefreshThumbs("MOV-0001")
	g.WaitThumbs()
	list, _ := g.List("MOV-0001")
	require.Size(t, 1, list)
	former, _ := g.source("MOV-0001", list[0].Name)
	assert.DeepEqual(t, []string{"MOV-0001/" + list[0].Name + "-" + former.Version() + ".jpg"}, thumbFiles(t, root))
	covers, _ := g.Thumbs()
	assert.Equal(t, 0, len(covers))
}

func TestCoversWithoutThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	dir := filepath.Join(root, "MOV-0002")
	require.Nil(t, os.MkdirAll(dir, 0o755))
	webp := append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), make([]byte, 40)...)
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.webp"), webp, 0o644))
	path, version, err := g.Thumb("MOV-0002")
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(dir, "cover.webp"), path, "WebP cannot be reduced: the cover itself is the preview (ADR-0030)")
	thumbs, _ := g.Thumbs()
	assert.Equal(t, version, thumbs["MOV-0002"], "so the page offers its preview")
	list, _ := g.List("MOV-0002")
	assert.False(t, list[0].Thumbnail, "and says it has no thumbnail")

	// a cover that sniffs as PNG but cannot be decoded: served as it is, nothing left behind
	dir = filepath.Join(root, "MOV-0003")
	require.Nil(t, os.MkdirAll(dir, 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 600)...), 0o644))
	path, _, err = g.Thumb("MOV-0003")
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(dir, "cover.png"), path)
	assert.DeepEqual(t, []string{}, thumbFiles(t, root))
	_, _, err = g.Thumb("MOV-0004")
	assert.NotNil(t, err, "no folder, no cover")
	_, _, err = g.Thumb("../x")
	assert.NotNil(t, err)
}

func TestEveryImageHasAThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	_, err := g.Save("MOV-0001", bytes.NewReader(poster(t, 1200, 900, color.RGBA{0, 0, 200, 255})), false)
	require.Nil(t, err)
	p, err := g.ImageThumb("MOV-0001", "MOV-0001-001.png")
	require.Nil(t, err)
	assert.True(t, strings.HasPrefix(p, filepath.Join(root, ".thumbs", "MOV-0001", "MOV-0001-001.png-")), p)
	f, err := os.Open(p)
	require.Nil(t, err)
	img, err := jpeg.Decode(f)
	require.Nil(t, err)
	require.Nil(t, f.Close())
	assert.Equal(t, image.Rect(0, 0, 540, 405), img.Bounds())

	_, err = g.ImageThumb("MOV-0001", "missing.png")
	assert.ErrorIs(t, ErrNotFound, err)
	dir := filepath.Join(root, "MOV-0001")
	require.Nil(t, os.WriteFile(filepath.Join(dir, "front.webp"), append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), make([]byte, 40)...), 0o644))
	_, err = g.ImageThumb("MOV-0001", "front.webp")
	assert.ErrorIs(t, ErrUnsupported, err, "the original is served instead")
}

func TestWarmingMakesWhatIsMissingAndRemovesTheRest(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	// images copied in by hand, and a thumbnail of the old layout (ADR-0017)
	for _, id := range []string{"MOV-0001", "BOO-0002"} {
		dir := filepath.Join(root, id)
		require.Nil(t, os.MkdirAll(dir, 0o755))
		require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), poster(t, 30, 45, color.RGBA{200, 0, 0, 255}), 0o644))
	}
	require.Nil(t, os.MkdirAll(filepath.Join(root, ".thumbs"), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(root, ".thumbs", "MOV-0001-1a-2b.jpg"), []byte("x"), 0o644))

	assert.Equal(t, 4, g.WarmThumbs(), "each cover's thumbnail and its small one (ADR-0059)")
	g.WaitThumbs()
	for _, folder := range []string{thumbs.Folder, thumbs.ListFolder} {
		files := filesIn(t, root, folder)
		require.Size(t, 2, files)
		assert.True(t, strings.HasPrefix(files[0], "BOO-0002/cover.png-") && strings.HasPrefix(files[1], "MOV-0001/cover.png-"), "%s: %v", folder, files)
	}
	assert.Equal(t, 0, g.WarmThumbs(), "nothing left to make")
	assert.Equal(t, 0, New("").WarmThumbs(), "no images folder")
}

// The covers' small thumbnails, for the phone's list (ADR-0059): of the cover only, with the
// cover's version, made again when it changes, the old one removed.
func TestTheCoverGetsASmallThumbnailToo(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	dir := filepath.Join(root, "MOV-0001")
	require.Nil(t, os.MkdirAll(dir, 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), poster(t, 600, 900, color.RGBA{0, 0, 200, 255}), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "back.png"), poster(t, 600, 900, color.RGBA{0, 200, 0, 255}), 0o644))

	p, version, err := g.ListThumb("MOV-0001")
	require.Nil(t, err)
	versions, err := g.Thumbs()
	require.Nil(t, err)
	assert.Equal(t, versions["MOV-0001"], version, "the version the page asks with")
	f, err := os.Open(p)
	require.Nil(t, err)
	img, err := jpeg.Decode(f)
	_ = f.Close()
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 160, 240), img.Bounds())

	// a new cover: a new small one, the old one gone with the refresh
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), poster(t, 300, 450, color.RGBA{200, 0, 0, 255}), 0o644))
	g.RefreshThumbs("MOV-0001")
	g.WaitThumbs()
	files := filesIn(t, root, thumbs.ListFolder)
	require.Size(t, 1, files, "only the cover's, and only the current one: %v", files)
	_, err = os.Stat(p)
	assert.NotNil(t, err, "the old one removed")

	_, _, err = g.ListThumb("MOV-0404")
	assert.NotNil(t, err, "no such item")
}
