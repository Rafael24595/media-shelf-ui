package imagefile

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// The testdata pictures were made with Pillow: a WebP of each kind of first chunk, and a
// 30×20 JPEG whose EXIF says to turn it a quarter (orientation 6).
func TestDimensionsReadsTheHeader(t *testing.T) {
	cases := []struct {
		file string
		w, h int
	}{
		{"lossy.webp", 37, 23},
		{"lossless.webp", 41, 19},
		{"extended.webp", 53, 29},
		{"turned.jpg", 20, 30},
	}
	for _, c := range cases {
		w, h, err := Dimensions(filepath.Join("testdata", c.file))
		require.Nil(t, err, c.file)
		assert.Equal(t, c.w, w, "%s: width", c.file)
		assert.Equal(t, c.h, h, "%s: height", c.file)
	}

	dir := t.TempDir()
	var buf bytes.Buffer
	require.Nil(t, png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 640, 480))))
	p := filepath.Join(dir, "a.png")
	require.Nil(t, os.WriteFile(p, buf.Bytes(), 0o644))
	w, h, err := Dimensions(p)
	require.Nil(t, err)
	assert.Equal(t, "640×480", sizeText(w, h))

	g := filepath.Join(dir, "g.gif")
	require.Nil(t, os.WriteFile(g, gif, 0o644))
	w, h, err = Dimensions(g)
	require.Nil(t, err)
	assert.Equal(t, "1×1", sizeText(w, h))
}

func TestDimensionsRefusesWhatIsNotAnImage(t *testing.T) {
	dir := t.TempDir()
	broken := append([]byte("RIFF\x00\x00\x00\x00WEBPVP8 "), make([]byte, 20)...)
	for name, b := range map[string][]byte{"x.jpg": []byte("<html>"), "y.webp": broken} {
		p := filepath.Join(dir, name)
		require.Nil(t, os.WriteFile(p, b, 0o644))
		_, _, err := Dimensions(p)
		assert.NotNil(t, err, name)
	}
	_, _, err := Dimensions(filepath.Join(dir, "missing.png"))
	assert.NotNil(t, err)
}

func sizeText(w, h int) string { return strconv.Itoa(w) + "×" + strconv.Itoa(h) }
