package thumbnail

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestFit(t *testing.T) {
	for _, c := range []struct{ w, h, mw, mh, ww, wh int }{
		{2000, 3000, 360, 540, 360, 540}, // same proportions
		{2000, 2000, 360, 540, 360, 360}, // square: the width limits
		{3000, 1000, 360, 540, 360, 120}, // wide
		{1000, 4000, 360, 540, 135, 540}, // tall: the height limits
		{300, 450, 360, 540, 300, 450},   // already fits: never enlarged
		{5000, 2, 360, 540, 360, 1},      // never 0
		{1001, 1501, 360, 540, 360, 540}, // rounded, not truncated
	} {
		w, h := Fit(c.w, c.h, c.mw, c.mh)
		assert.Equal(t, c.ww, w, "%dx%d", c.w, c.h)
		assert.Equal(t, c.wh, h, "%dx%d", c.w, c.h)
	}
}

// halves is a w×h image whose left half is red and right half blue.
func halves(w, h int) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := color.RGBA{255, 0, 0, 255}
			if x >= w/2 {
				c = color.RGBA{0, 0, 255, 255}
			}
			img.Set(x, y, c)
		}
	}
	return img
}

func TestShrinkAveragesAreas(t *testing.T) {
	out := Shrink(halves(400, 200), 4, 2)
	assert.Equal(t, image.Rect(0, 0, 4, 2), out.Bounds())
	assert.Equal(t, color.RGBA{255, 0, 0, 255}, out.RGBAAt(0, 0), "inside the red half")
	assert.Equal(t, color.RGBA{0, 0, 255, 255}, out.RGBAAt(3, 1), "inside the blue half")

	// one result pixel over both halves gets the mean
	mixed := Shrink(halves(4, 2), 1, 1)
	assert.Equal(t, color.RGBA{128, 0, 128, 255}, mixed.RGBAAt(0, 0))

	// sizes that do not divide evenly still cover every pixel of the result
	odd := Shrink(halves(7, 5), 3, 2)
	assert.Equal(t, color.RGBA{255, 0, 0, 255}, odd.RGBAAt(0, 0))
	assert.Equal(t, color.RGBA{0, 0, 255, 255}, odd.RGBAAt(2, 1))
}

func encode(t *testing.T, img image.Image) []byte {
	t.Helper()
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, img))
	return b.Bytes()
}

func TestMakeWritesASmallJPEG(t *testing.T) {
	var out bytes.Buffer
	require.Nil(t, Make(bytes.NewReader(encode(t, halves(1000, 1500))), &out, 360, 540))
	img, format, err := image.Decode(&out)
	require.Nil(t, err)
	assert.Equal(t, "jpeg", format)
	assert.Equal(t, image.Rect(0, 0, 360, 540), img.Bounds())
	r, _, b, _ := img.At(10, 10).RGBA()
	assert.True(t, r > 0xE000 && b < 0x2000, "still red on the left")
}

func TestTransparencyBecomesWhite(t *testing.T) {
	clear := image.NewNRGBA(image.Rect(0, 0, 20, 20)) // fully transparent
	var out bytes.Buffer
	require.Nil(t, Make(bytes.NewReader(encode(t, clear)), &out, 10, 10))
	img, err := jpeg.Decode(&out)
	require.Nil(t, err)
	r, g, b, _ := img.At(5, 5).RGBA()
	assert.True(t, r > 0xF000 && g > 0xF000 && b > 0xF000, "white, not black")
}

func TestWhatCannotBeReduced(t *testing.T) {
	webp := []byte("RIFF\x24\x00\x00\x00WEBPVP8 ")
	for name, data := range map[string][]byte{
		"webp":    webp,
		"damaged": []byte("\x89PNG\r\n\x1a\n not really"),
		"text":    []byte(strings.Repeat("x", 100)),
	} {
		err := Make(bytes.NewReader(data), &bytes.Buffer{}, 10, 10)
		assert.True(t, errors.Is(err, ErrUnsupported), name)
	}
}
