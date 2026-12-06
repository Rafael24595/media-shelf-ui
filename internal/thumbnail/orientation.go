package thumbnail

import (
	"encoding/binary"
	"image"
)

// The EXIF orientation of a JPEG (ADR-0019). Cameras and phones may store the pixels as the
// sensor read them and say in the EXIF data how to turn them; browsers apply it when they
// show the original, but Go's decoder ignores it, so a thumbnail must apply it itself or it
// would show turned compared with its original. The values are those of the EXIF standard:
//
//	1 as stored            5 mirrored along the main diagonal (transposed)
//	2 mirrored left-right  6 turned 90° clockwise to show
//	3 turned 180°          7 mirrored along the other diagonal (transversed)
//	4 mirrored top-bottom  8 turned 90° anticlockwise to show

// Orientation is an EXIF orientation, 1 to 8.
type Orientation int

// Upright is the orientation of an image to show as stored, and of anything that says
// nothing (or nothing valid) about it.
const Upright Orientation = 1

// Swaps tells whether the orientation turns the image a quarter, so its width becomes its
// height.
func (o Orientation) Swaps() bool { return o >= 5 && o <= 8 }

const (
	exifTag     = 0x0112 // Orientation, in IFD0
	markerStart = 0xD8   // SOI
	markerScan  = 0xDA   // SOS: the image data follows, no more metadata
	markerApp1  = 0xE1   // where EXIF lives
)

// ReadOrientation returns the EXIF orientation of JPEG data: Upright for anything else, and
// for data without EXIF, damaged or out of range. It reads only the headers.
func ReadOrientation(data []byte) Orientation {
	if len(data) < 4 || data[0] != 0xFF || data[1] != markerStart {
		return Upright
	}
	for i := 2; i+4 <= len(data); {
		if data[i] != 0xFF {
			return Upright
		}
		marker := data[i+1]
		if marker == 0xFF { // fill byte
			i++
			continue
		}
		if marker == markerScan {
			return Upright
		}
		size := int(binary.BigEndian.Uint16(data[i+2:])) // includes its own two bytes
		end := i + 2 + size
		if size < 2 || end > len(data) {
			return Upright
		}
		if marker == markerApp1 {
			if o, ok := exifOrientation(data[i+4 : end]); ok {
				return o
			}
		}
		i = end
	}
	return Upright
}

// exifOrientation reads the orientation from an APP1 segment's content ("Exif\0\0" and a
// TIFF structure); false when it is not EXIF or does not say.
func exifOrientation(seg []byte) (Orientation, bool) {
	const header = "Exif\x00\x00"
	if len(seg) < len(header)+8 || string(seg[:len(header)]) != header {
		return 0, false
	}
	tiff := seg[len(header):]
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 0, false
	}
	if order.Uint16(tiff[2:]) != 42 {
		return 0, false
	}
	ifd := int(order.Uint32(tiff[4:]))
	if ifd < 8 || ifd+2 > len(tiff) {
		return 0, false
	}
	count := int(order.Uint16(tiff[ifd:]))
	for k := 0; k < count; k++ {
		e := ifd + 2 + 12*k
		if e+12 > len(tiff) {
			return 0, false
		}
		if order.Uint16(tiff[e:]) != exifTag {
			continue
		}
		const typeShort = 3
		if order.Uint16(tiff[e+2:]) != typeShort {
			return 0, false
		}
		o := Orientation(order.Uint16(tiff[e+8:]))
		if o < 1 || o > 8 {
			return 0, false
		}
		return o, true
	}
	return 0, false
}

// Orient returns src turned and mirrored as its orientation says, so it shows upright. For
// Upright it returns src itself.
func Orient(src *image.RGBA, o Orientation) *image.RGBA {
	if o <= Upright || o > 8 {
		return src
	}
	sw, sh := src.Rect.Dx(), src.Rect.Dy()
	w, h := sw, sh
	if o.Swaps() {
		w, h = sh, sw
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			sx, sy := source(o, x, y, w, h)
			s := src.PixOffset(src.Rect.Min.X+sx, src.Rect.Min.Y+sy)
			copy(dst.Pix[dst.PixOffset(x, y):][:4], src.Pix[s:s+4])
		}
	}
	return dst
}

// source is the pixel of the stored image shown at x, y of the upright w×h one.
func source(o Orientation, x, y, w, h int) (int, int) {
	switch o {
	case 2:
		return w - 1 - x, y
	case 3:
		return w - 1 - x, h - 1 - y
	case 4:
		return x, h - 1 - y
	case 5:
		return y, x
	case 6:
		return y, w - 1 - x
	case 7:
		return h - 1 - y, w - 1 - x
	case 8:
		return h - 1 - y, x
	default:
		return x, y
	}
}
