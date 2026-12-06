// Package thumbnail makes the small JPEG version of an image (ADR-0017, ADR-0019) with the
// standard library only. The standard library decodes JPEG, PNG and GIF but cannot resize,
// so the image is reduced by averaging the source pixels that fall in each pixel of the
// result (area averaging), which is what reducing needs. It never enlarges, and turns the
// result as the JPEG's EXIF orientation says (orientation.go). WebP cannot be decoded
// without another library: such images get no thumbnail.
package thumbnail

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	_ "image/gif" // decoders
	"image/jpeg"
	_ "image/png"
	"io"
)

// Quality is the JPEG quality of the thumbnails: small files, no visible artefacts at
// thumbnail size.
const Quality = 80

// MaxPixels refuses images whose decoding would take too much memory (about 4 bytes each).
const MaxPixels = 60_000_000

// ErrUnsupported is returned for an image that cannot be decoded (WebP, damaged or too big).
var ErrUnsupported = errors.New("no thumbnail for this image")

// Make writes to w a JPEG of the image read from r, upright, reduced to fit in maxW×maxH
// while keeping its proportions. Transparent parts become white.
func Make(r io.Reader, w io.Writer, maxW, maxH int) error {
	raw, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnsupported, err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > MaxPixels {
		return fmt.Errorf("%w: %d×%d", ErrUnsupported, cfg.Width, cfg.Height)
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnsupported, err)
	}
	// on white, as RGBA: the averaging reads the pixels directly
	b := src.Bounds()
	flat := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(flat, flat.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), src, b.Min, draw.Over)
	// fit the image as shown, but reduce it as stored: turning the small one is cheaper
	o := ReadOrientation(raw)
	sw, sh := b.Dx(), b.Dy()
	if o.Swaps() {
		sw, sh = sh, sw
	}
	tw, th := Fit(sw, sh, maxW, maxH)
	if o.Swaps() {
		tw, th = th, tw
	}
	return jpeg.Encode(w, Orient(Shrink(flat, tw, th), o), &jpeg.Options{Quality: Quality})
}

// Fit returns the size of a w×h image reduced to fit in maxW×maxH with the same
// proportions (at least 1×1); an image that already fits keeps its size.
func Fit(w, h, maxW, maxH int) (int, int) {
	if w <= maxW && h <= maxH {
		return w, h
	}
	// the side that limits most decides; integer arithmetic avoids rounding drift
	if w*maxH >= h*maxW {
		return maxW, max(1, (h*maxW+w/2)/w)
	}
	return max(1, (w*maxH+h/2)/h), maxH
}

// Shrink reduces src to w×h (not larger than src) by area averaging: each pixel of the
// result is the mean of the source pixels whose positions fall in it.
func Shrink(src *image.RGBA, w, h int) *image.RGBA {
	sw, sh := src.Rect.Dx(), src.Rect.Dy()
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	for dy := 0; dy < h; dy++ {
		y0, y1 := span(dy, h, sh)
		for dx := 0; dx < w; dx++ {
			x0, x1 := span(dx, w, sw)
			var r, g, b, a, n uint64
			for y := y0; y < y1; y++ {
				row := src.Pix[y*src.Stride:]
				for x := x0; x < x1; x++ {
					p := row[x*4 : x*4+4]
					r, g, b, a = r+uint64(p[0]), g+uint64(p[1]), b+uint64(p[2]), a+uint64(p[3])
					n++
				}
			}
			o := dst.PixOffset(dx, dy)
			dst.Pix[o], dst.Pix[o+1], dst.Pix[o+2], dst.Pix[o+3] = avg(r, n), avg(g, n), avg(b, n), avg(a, n)
		}
	}
	return dst
}

// span is the range of source positions [from, to) that fall in position i of n, out of
// size; never empty.
func span(i, n, size int) (int, int) {
	from, to := i*size/n, (i+1)*size/n
	if to <= from {
		to = from + 1
	}
	return from, to
}

func avg(sum, n uint64) uint8 { return uint8((sum + n/2) / n) }
