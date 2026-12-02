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
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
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

// thumbFiles lists what is in .thumbs.
func thumbFiles(t *testing.T, root string) []string {
	t.Helper()
	entries, _ := os.ReadDir(filepath.Join(root, thumbsFolder))
	out := []string{}
	for _, e := range entries {
		out = append(out, e.Name())
	}
	sort.Strings(out)
	return out
}

func TestTheCoverGetsAThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	_, _, err := g.Thumb("MOV-0001")
	assert.ErrorIs(t, ErrNoThumb, err, "no cover yet")

	_, err = g.Save("MOV-0001", "front", bytes.NewReader(poster(t, 1000, 1500, color.RGBA{200, 0, 0, 255})), true)
	require.Nil(t, err)
	path, version, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	assert.Equal(t, filepath.Join(root, ".thumbs", "MOV-0001-"+version+".jpg"), path)
	f, err := os.Open(path)
	require.Nil(t, err)
	img, err := jpeg.Decode(f)
	require.Nil(t, err)
	require.Nil(t, f.Close())
	assert.Equal(t, image.Rect(0, 0, ThumbWidth, ThumbHeight), img.Bounds())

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
	_, err := g.Save("MOV-0001", "red", bytes.NewReader(poster(t, 400, 600, color.RGBA{200, 0, 0, 255})), true)
	require.Nil(t, err)
	_, first, err := g.Thumb("MOV-0001")
	require.Nil(t, err)

	// another image becomes the cover through the application
	_, err = g.Save("MOV-0001", "blue", bytes.NewReader(poster(t, 300, 600, color.RGBA{0, 0, 200, 255})), false)
	require.Nil(t, err)
	_, err = g.SetCover("MOV-0001", "blue.png")
	require.Nil(t, err)
	_, second, err := g.Thumb("MOV-0001")
	require.Nil(t, err)
	assert.NotEqual(t, first, second)
	assert.DeepEqual(t, []string{"MOV-0001-" + second + ".jpg"}, thumbFiles(t, root), "the stale one is removed")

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

	// the cover removed: no thumbnail, and the old one goes
	require.Nil(t, g.Remove("MOV-0001", "cover.png"))
	_, _, err = g.Thumb("MOV-0001")
	assert.ErrorIs(t, ErrNoThumb, err)
	assert.DeepEqual(t, []string{}, thumbFiles(t, root))
	thumbs, _ := g.Thumbs()
	assert.Equal(t, 0, len(thumbs))
}

func TestCoversWithoutThumbnail(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	dir := filepath.Join(root, "MOV-0002")
	require.Nil(t, os.MkdirAll(dir, 0o755))
	webp := append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), make([]byte, 40)...)
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.webp"), webp, 0o644))
	_, _, err := g.Thumb("MOV-0002")
	assert.ErrorIs(t, ErrNoThumb, err, "WebP cannot be reduced without another library")
	thumbs, _ := g.Thumbs()
	_, listed := thumbs["MOV-0002"]
	assert.False(t, listed, "so the page does not offer a preview")

	// a cover that sniffs as PNG but cannot be decoded: no thumbnail, nothing left behind
	dir = filepath.Join(root, "MOV-0003")
	require.Nil(t, os.MkdirAll(dir, 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "cover.png"), append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 600)...), 0o644))
	_, _, err = g.Thumb("MOV-0003")
	assert.ErrorIs(t, ErrNoThumb, err)
	assert.DeepEqual(t, []string{}, thumbFiles(t, root))
	_, _, err = g.Thumb("../x")
	assert.NotNil(t, err)
}
