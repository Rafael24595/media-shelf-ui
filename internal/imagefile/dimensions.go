package imagefile

import (
	"bufio"
	"encoding/binary"
	"errors"
	"image"
	_ "image/gif" // decoders of the headers
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"

	"media-shelf-ui/internal/thumbnail"
)

// orientationHead is how much of a JPEG is read for its EXIF orientation, which comes before
// the picture in a segment of at most 64 KB.
const orientationHead = 128 << 10

// Dimensions are the width and height of the image at path as it is shown (a JPEG turned by
// its EXIF orientation counts turned), read from its header without decoding the picture
// (ADR-0039). WebP, which the standard library does not decode, is read by webpDimensions.
func Dimensions(path string) (width, height int, err error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0, err
	}
	defer func() { _ = f.Close() }() // read only: closing cannot lose anything
	head := make([]byte, orientationHead)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return 0, 0, err
	}
	head = head[:n]
	if Ext(head) == ".webp" {
		return webpDimensions(head)
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return 0, 0, err
	}
	cfg, _, err := image.DecodeConfig(bufio.NewReader(f))
	if err != nil {
		return 0, 0, err
	}
	if thumbnail.ReadOrientation(head).Swaps() {
		return cfg.Height, cfg.Width, nil
	}
	return cfg.Width, cfg.Height, nil
}

// errWebP is returned for a WebP header that cannot be read.
var errWebP = errors.New("unreadable WebP header")

// webpDimensions reads the canvas size of a WebP from its RIFF header: the first chunk is
// VP8X (extended: the canvas size, 24 bits each, minus one), VP8L (lossless: 14 bits each,
// minus one, after the signature 0x2F) or VP8 (lossy: 14 bits each, after the start code
// 9D 01 2A).
func webpDimensions(h []byte) (int, int, error) {
	if len(h) < 30 || string(h[0:4]) != "RIFF" || string(h[8:12]) != "WEBP" {
		return 0, 0, errWebP
	}
	le24 := func(b []byte) int { return int(b[0]) | int(b[1])<<8 | int(b[2])<<16 }
	switch string(h[12:16]) {
	case "VP8X":
		return le24(h[24:27]) + 1, le24(h[27:30]) + 1, nil
	case "VP8L":
		if h[20] != 0x2F {
			return 0, 0, errWebP
		}
		bits := binary.LittleEndian.Uint32(h[21:25])
		return int(bits&0x3FFF) + 1, int(bits>>14&0x3FFF) + 1, nil
	case "VP8 ":
		if h[23] != 0x9D || h[24] != 0x01 || h[25] != 0x2A {
			return 0, 0, errWebP
		}
		return int(binary.LittleEndian.Uint16(h[26:28]) & 0x3FFF), int(binary.LittleEndian.Uint16(h[28:30]) & 0x3FFF), nil
	}
	return 0, 0, errWebP
}
