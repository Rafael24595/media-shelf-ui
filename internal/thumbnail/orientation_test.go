package thumbnail

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// exifSegment is an APP1 segment whose EXIF says orientation o, in the given byte order.
func exifSegment(order binary.ByteOrder, o uint16) []byte {
	tiff := make([]byte, 8+2+12+4)
	if order == binary.LittleEndian {
		copy(tiff, "II")
	} else {
		copy(tiff, "MM")
	}
	order.PutUint16(tiff[2:], 42)
	order.PutUint32(tiff[4:], 8) // IFD0 right after the header
	order.PutUint16(tiff[8:], 1) // one entry
	order.PutUint16(tiff[10:], exifTag)
	order.PutUint16(tiff[12:], 3) // SHORT
	order.PutUint32(tiff[14:], 1) // one value
	order.PutUint16(tiff[18:], o)
	body := append([]byte("Exif\x00\x00"), tiff...)
	seg := []byte{0xFF, markerApp1, 0, 0}
	binary.BigEndian.PutUint16(seg[2:], uint16(len(body)+2))
	return append(seg, body...)
}

// withSegment puts seg right after the start of a JPEG.
func withSegment(jpg, seg []byte) []byte {
	out := append([]byte{}, jpg[:2]...)
	out = append(out, seg...)
	return append(out, jpg[2:]...)
}

func jpegOf(t *testing.T, img image.Image) []byte {
	t.Helper()
	var b bytes.Buffer
	require.Nil(t, jpeg.Encode(&b, img, &jpeg.Options{Quality: 95}))
	return b.Bytes()
}

func TestReadOrientation(t *testing.T) {
	plain := jpegOf(t, image.NewRGBA(image.Rect(0, 0, 8, 8)))
	assert.Equal(t, Upright, ReadOrientation(plain), "no EXIF")
	for o := uint16(1); o <= 8; o++ {
		assert.Equal(t, Orientation(o), ReadOrientation(withSegment(plain, exifSegment(binary.LittleEndian, o))), "II %d", o)
		assert.Equal(t, Orientation(o), ReadOrientation(withSegment(plain, exifSegment(binary.BigEndian, o))), "MM %d", o)
	}
	assert.Equal(t, Upright, ReadOrientation(withSegment(plain, exifSegment(binary.BigEndian, 9))), "out of range")
	assert.Equal(t, Upright, ReadOrientation(encode(t, halves(4, 4))), "not a JPEG (PNG)")
	assert.Equal(t, Upright, ReadOrientation(nil))

	// damaged headers never panic and say nothing
	seg := exifSegment(binary.BigEndian, 6)
	for cut := 0; cut < len(seg); cut++ {
		data := append([]byte{0xFF, markerStart}, seg[:cut]...)
		assert.Equal(t, Upright, ReadOrientation(data), "cut at %d", cut)
	}
	bad := append([]byte{}, seg...)
	binary.BigEndian.PutUint32(bad[4+6+4:], 0xFFFFFF) // IFD0 far outside
	assert.Equal(t, Upright, ReadOrientation(withSegment(plain, bad)))
}

// corners is a 3×2 image with four distinct corner colours.
func corners() *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, 3, 2))
	img.Set(0, 0, color.RGBA{1, 0, 0, 255}) // top left
	img.Set(2, 0, color.RGBA{2, 0, 0, 255}) // top right
	img.Set(0, 1, color.RGBA{3, 0, 0, 255}) // bottom left
	img.Set(2, 1, color.RGBA{4, 0, 0, 255}) // bottom right
	return img
}

func TestOrientTurnsAndMirrors(t *testing.T) {
	const tl, tr, bl, br = 1, 2, 3, 4
	// each case: the stored corner now shown at top left, top right, bottom left and
	// bottom right, and the size shown
	for o, want := range map[Orientation][5]int{
		1: {tl, tr, bl, br, 3},
		2: {tr, tl, br, bl, 3},
		3: {br, bl, tr, tl, 3},
		4: {bl, br, tl, tr, 3},
		5: {tl, bl, tr, br, 2},
		6: {bl, tl, br, tr, 2}, // turned clockwise: the bottom left comes up to the top left
		7: {br, tr, bl, tl, 2},
		8: {tr, br, tl, bl, 2},
	} {
		out := Orient(corners(), o)
		w, h := out.Rect.Dx(), out.Rect.Dy()
		assert.Equal(t, want[4], w, "width for %d", o)
		got := [4]int{int(out.RGBAAt(0, 0).R), int(out.RGBAAt(w-1, 0).R), int(out.RGBAAt(0, h-1).R), int(out.RGBAAt(w-1, h-1).R)}
		assert.Equal(t, [4]int{want[0], want[1], want[2], want[3]}, got, "orientation %d", o)
	}
}

func TestMakeShowsTheImageUpright(t *testing.T) {
	// stored 1500×1000 with red on the left; turned clockwise to show, red is on top
	stored := jpegOf(t, halves(1500, 1000))
	var out bytes.Buffer
	require.Nil(t, Make(bytes.NewReader(withSegment(stored, exifSegment(binary.LittleEndian, 6))), &out, 540, 540))
	img, err := jpeg.Decode(&out)
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 360, 540), img.Bounds(), "fitted as shown: tall")
	r, _, b, _ := img.At(180, 10).RGBA()
	assert.True(t, r > 0xE000 && b < 0x2000, "red on top")
	r, _, b, _ = img.At(180, 530).RGBA()
	assert.True(t, r < 0x2000 && b > 0xE000, "blue at the bottom")
}
