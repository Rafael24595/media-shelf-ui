package qr

import (
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// The fixtures in testdata are codes made by this package and read back by an independent
// decoder (OpenCV's) when they were written: a change that alters them must be checked
// the same way before the fixtures are replaced.
func TestEncodeMatchesCheckedFixtures(t *testing.T) {
	cases := map[string]string{
		"phone-url.txt":  "https://192.168.1.34:8738/#code=K7M2-P9XQ-4DTR",
		"version-10.txt": strings.Repeat("h", 213),
	}
	for file, text := range cases {
		want, err := os.ReadFile("testdata/" + file)
		require.Nil(t, err)
		c, err := Encode(text)
		require.Nil(t, err)
		// a checkout on Windows may turn the fixtures' line endings into CRLF
		assert.Equal(t, strings.ReplaceAll(string(want), "\r\n", "\n"), c.String(), file)
	}
}

func TestReedSolomon(t *testing.T) {
	// "HELLO WORLD" at version 1-M, alphanumeric (the worked example of thonky.com's guide)
	data := []byte{32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17}
	assert.Equal(t, string([]byte{196, 35, 39, 119, 235, 215, 231, 226, 93, 23}), string(reedSolomon(data, 10)))
}

func TestDataCodewords(t *testing.T) {
	// byte mode 0100, length 00000001, 'A' 01000001, terminator 0000, then the pad bytes
	got := dataCodewords(1, []byte("A"))
	assert.Equal(t, string([]byte{0x40, 0x14, 0x10, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC}), string(got))
	// version 10 counts the length in 16 bits
	assert.Equal(t, string([]byte{0x40, 0x00, 0x14, 0x10}), string(dataCodewords(10, []byte("A"))[:4]))
}

func TestFormatBits(t *testing.T) {
	// level M, masks 0 to 7 (ISO/IEC 18004, table C.1)
	want := []string{
		"101010000010010", "101000100100101", "101111001111100", "101101101001011",
		"100010111111001", "100000011001110", "100111110010111", "100101010100000",
	}
	for mask, w := range want {
		assert.Equal(t, w, bits(formatBits(mask), 15), "mask", mask)
	}
}

func TestVersionBits(t *testing.T) {
	// ISO/IEC 18004, table D.1
	for version, want := range map[int]int{7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3} {
		assert.Equal(t, want, versionBits(version), "version", version)
	}
}

func TestSmallestVersionThatHoldsTheText(t *testing.T) {
	// the most bytes each version holds at level M (table 7)
	limits := []int{14, 26, 42, 62, 84, 106, 122, 152, 180, 213}
	for i, limit := range limits {
		version := i + 1
		c, err := Encode(strings.Repeat("x", limit))
		require.Nil(t, err)
		assert.Equal(t, version, c.Version, "bytes", limit)
		assert.Equal(t, 17+4*version, c.Size)
		if version < 10 {
			c, err = Encode(strings.Repeat("x", limit+1))
			require.Nil(t, err)
			assert.Equal(t, version+1, c.Version, "bytes", limit+1)
		}
	}
	_, err := Encode(strings.Repeat("x", MaxBytes+1))
	assert.True(t, errors.Is(err, ErrTooLong))
}

func TestFunctionPatterns(t *testing.T) {
	c, err := Encode(strings.Repeat("x", 150)) // version 8: alignment patterns and version information
	require.Nil(t, err)
	n := c.Size
	finder := []string{"#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"}
	for _, corner := range [][2]int{{0, 0}, {n - 7, 0}, {0, n - 7}} {
		for dy, row := range finder {
			for dx, ch := range row {
				assert.Equal(t, ch == '#', c.Dark(corner[0]+dx, corner[1]+dy), "finder at", corner)
			}
		}
	}
	for i := 8; i < n-8; i++ { // timing patterns
		assert.Equal(t, i%2 == 0, c.Dark(i, 6))
		assert.Equal(t, i%2 == 0, c.Dark(6, i))
	}
	assert.True(t, c.Dark(8, n-8), "the dark module")
	for _, centre := range [][2]int{{24, 24}, {42, 42}, {6, 24}, {24, 6}} {
		assert.True(t, c.Dark(centre[0], centre[1]), "alignment centre", centre)
		assert.False(t, c.Dark(centre[0]+1, centre[1]), "alignment ring", centre)
	}
}

func TestEveryMaskKeepsTheData(t *testing.T) {
	// masking twice gives back the unmasked symbol: data modules only are touched
	cw := interleave(4, dataCodewords(4, []byte("media-shelf")))
	plain := build(4, 0, cw)
	for mask := 0; mask < 8; mask++ {
		s := &symbol{size: plain.Size, modules: grid(plain.Size), function: grid(plain.Size)}
		s.drawFunctionPatterns(4)
		s.drawCodewords(cw, remainderBits(4))
		before := s.String()
		s.applyMask(mask)
		s.applyMask(mask)
		assert.Equal(t, before, s.String(), "mask", mask)
	}
}

func TestSVG(t *testing.T) {
	c, err := Encode("A")
	require.Nil(t, err)
	svg := c.SVG()
	assert.True(t, strings.HasPrefix(svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"`), svg[:80])
	assert.True(t, strings.Contains(svg, "M4 4h7v1h-7z"), "the top row of the first finder, after the quiet zone")
}

func bits(v, n int) string {
	var b strings.Builder
	for i := n - 1; i >= 0; i-- {
		b.WriteByte('0' + byte(v>>i&1))
	}
	return b.String()
}

// String draws a symbol being built, as Code.String does.
func (s *symbol) String() string {
	return (&Code{Size: s.size, modules: s.modules}).String()
}
