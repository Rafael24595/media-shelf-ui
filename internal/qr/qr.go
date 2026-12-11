// Package qr encodes text as a QR code (ISO/IEC 18004), only as far as media-shelf needs
// it (ADR-0033): byte mode, error correction level M and versions 1 to 10, up to 213 bytes.
// The result is a square of modules, drawn as SVG by the caller or by SVG.
package qr

import (
	"errors"
	"fmt"
)

// MaxBytes is the most text a code can hold: version 10 at level M.
const MaxBytes = 213

// ErrTooLong is returned for text longer than MaxBytes.
var ErrTooLong = errors.New("qr: text too long")

// Code is an encoded QR code: Size×Size modules, true for dark.
type Code struct {
	Version int
	Size    int
	Mask    int
	modules [][]bool
}

// Dark tells whether the module in column x and row y is dark.
func (c *Code) Dark(x, y int) bool { return c.modules[y][x] }

// blockSpec is how a version splits its codewords at level M: the error correction
// codewords of each block and the blocks of each group with their data codewords.
type blockSpec struct {
	ecPerBlock int
	groups     [][2]int // {blocks, data codewords per block}
}

// levelM holds versions 1 to 10 at level M (ISO/IEC 18004, table 9).
var levelM = [11]blockSpec{
	1:  {10, [][2]int{{1, 16}}},
	2:  {16, [][2]int{{1, 28}}},
	3:  {26, [][2]int{{1, 44}}},
	4:  {18, [][2]int{{2, 32}}},
	5:  {24, [][2]int{{2, 43}}},
	6:  {16, [][2]int{{4, 27}}},
	7:  {18, [][2]int{{4, 31}}},
	8:  {22, [][2]int{{2, 38}, {2, 39}}},
	9:  {22, [][2]int{{3, 36}, {2, 37}}},
	10: {26, [][2]int{{4, 43}, {1, 44}}},
}

// alignment holds the centres of the alignment patterns of each version (table E.1).
var alignment = [11][]int{
	2: {6, 18}, 3: {6, 22}, 4: {6, 26}, 5: {6, 30}, 6: {6, 34},
	7: {6, 22, 38}, 8: {6, 24, 42}, 9: {6, 26, 46}, 10: {6, 28, 50},
}

// remainderBits are the bits left over after the codewords (versions 2 to 6 have 7).
func remainderBits(version int) int {
	if version >= 2 && version <= 6 {
		return 7
	}
	return 0
}

func (b blockSpec) dataCodewords() int {
	n := 0
	for _, g := range b.groups {
		n += g[0] * g[1]
	}
	return n
}

// capacity is how many bytes of text a version holds: its data codewords less the mode
// indicator and the length (8 bits up to version 9, 16 from version 10).
func capacity(version int) int {
	return (levelM[version].dataCodewords()*8 - 4 - countBits(version)) / 8
}

func countBits(version int) int {
	if version <= 9 {
		return 8
	}
	return 16
}

// Encode encodes text in the smallest version that holds it, with the mask the penalty
// rules score lowest.
func Encode(text string) (*Code, error) {
	data := []byte(text)
	version := 0
	for v := 1; v <= 10; v++ {
		if len(data) <= capacity(v) {
			version = v
			break
		}
	}
	if version == 0 {
		return nil, fmt.Errorf("%w: %d bytes, at most %d", ErrTooLong, len(data), MaxBytes)
	}
	codewords := interleave(version, dataCodewords(version, data))
	best, bestScore := (*Code)(nil), -1
	for mask := 0; mask < 8; mask++ {
		c := build(version, mask, codewords)
		if s := penalty(c); best == nil || s < bestScore {
			best, bestScore = c, s
		}
	}
	return best, nil
}

// bitWriter appends bits most significant first.
type bitWriter struct{ bits []bool }

func (w *bitWriter) put(value, n int) {
	for i := n - 1; i >= 0; i-- {
		w.bits = append(w.bits, value>>i&1 == 1)
	}
}

// dataCodewords are the mode, length, text, terminator and padding as codewords.
func dataCodewords(version int, data []byte) []byte {
	total := levelM[version].dataCodewords()
	w := &bitWriter{}
	w.put(0b0100, 4) // byte mode
	w.put(len(data), countBits(version))
	for _, b := range data {
		w.put(int(b), 8)
	}
	w.put(0, min(4, total*8-len(w.bits))) // terminator
	for len(w.bits)%8 != 0 {
		w.bits = append(w.bits, false)
	}
	out := make([]byte, 0, total)
	for i := 0; i < len(w.bits); i += 8 {
		var b byte
		for j := 0; j < 8; j++ {
			if w.bits[i+j] {
				b |= 1 << (7 - j)
			}
		}
		out = append(out, b)
	}
	for pad := byte(0xEC); len(out) < total; pad ^= 0xEC ^ 0x11 {
		out = append(out, pad)
	}
	return out
}

// interleave splits the data codewords in blocks, adds the error correction of each and
// interleaves them as the symbol carries them: data first, then error correction.
func interleave(version int, data []byte) []byte {
	spec := levelM[version]
	var blocks, ecs [][]byte
	at := 0
	for _, g := range spec.groups {
		for i := 0; i < g[0]; i++ {
			block := data[at : at+g[1]]
			at += g[1]
			blocks = append(blocks, block)
			ecs = append(ecs, reedSolomon(block, spec.ecPerBlock))
		}
	}
	var out []byte
	longest := spec.groups[len(spec.groups)-1][1]
	for i := 0; i < longest; i++ {
		for _, b := range blocks {
			if i < len(b) {
				out = append(out, b[i])
			}
		}
	}
	for i := 0; i < spec.ecPerBlock; i++ {
		for _, e := range ecs {
			out = append(out, e[i])
		}
	}
	return out
}

// symbol is a code being built: its modules and which of them are function patterns.
type symbol struct {
	size     int
	modules  [][]bool
	function [][]bool
}

func (s *symbol) set(x, y int, dark bool) {
	s.modules[y][x] = dark
	s.function[y][x] = true
}

// build draws a code with the given mask.
func build(version, mask int, codewords []byte) *Code {
	size := 17 + 4*version
	s := &symbol{size: size, modules: grid(size), function: grid(size)}
	s.drawFunctionPatterns(version)
	s.drawCodewords(codewords, remainderBits(version))
	s.applyMask(mask)
	s.drawFormat(mask)
	return &Code{Version: version, Size: size, Mask: mask, modules: s.modules}
}

func grid(size int) [][]bool {
	g := make([][]bool, size)
	for i := range g {
		g[i] = make([]bool, size)
	}
	return g
}

func (s *symbol) drawFunctionPatterns(version int) {
	for i := 0; i < s.size; i++ { // timing patterns
		s.set(6, i, i%2 == 0)
		s.set(i, 6, i%2 == 0)
	}
	s.drawFinder(3, 3)
	s.drawFinder(s.size-4, 3)
	s.drawFinder(3, s.size-4)
	centres := alignment[version]
	last := len(centres) - 1
	for i, cx := range centres {
		for j, cy := range centres {
			corner := (i == 0 && j == 0) || (i == 0 && j == last) || (i == last && j == 0)
			if !corner {
				s.drawAlignment(cx, cy)
			}
		}
	}
	s.drawFormat(0) // reserves the format areas; drawn again with the mask chosen
	s.drawVersion(version)
}

// drawFinder draws a finder pattern centred on (cx, cy) with its light separator.
func (s *symbol) drawFinder(cx, cy int) {
	for dy := -4; dy <= 4; dy++ {
		for dx := -4; dx <= 4; dx++ {
			x, y := cx+dx, cy+dy
			if x < 0 || y < 0 || x >= s.size || y >= s.size {
				continue
			}
			d := max(abs(dx), abs(dy))
			s.set(x, y, d != 2 && d != 4)
		}
	}
}

func (s *symbol) drawAlignment(cx, cy int) {
	for dy := -2; dy <= 2; dy++ {
		for dx := -2; dx <= 2; dx++ {
			s.set(cx+dx, cy+dy, max(abs(dx), abs(dy)) != 1)
		}
	}
}

// formatBits are the 15 bits of format information for level M and a mask.
func formatBits(mask int) int {
	data := 0b00<<3 | mask // level M is 00
	rem := data
	for i := 0; i < 10; i++ {
		rem = rem<<1 ^ (rem>>9)*0x537
	}
	return (data<<10 | rem) ^ 0x5412
}

func (s *symbol) drawFormat(mask int) {
	bits := formatBits(mask)
	bit := func(i int) bool { return bits>>i&1 == 1 }
	for i := 0; i <= 5; i++ {
		s.set(8, i, bit(i))
	}
	s.set(8, 7, bit(6))
	s.set(8, 8, bit(7))
	s.set(7, 8, bit(8))
	for i := 9; i < 15; i++ {
		s.set(14-i, 8, bit(i))
	}
	for i := 0; i < 8; i++ {
		s.set(s.size-1-i, 8, bit(i))
	}
	for i := 8; i < 15; i++ {
		s.set(8, s.size-15+i, bit(i))
	}
	s.set(8, s.size-8, true) // the dark module
}

// versionBits are the 18 bits of version information (versions 7 and up).
func versionBits(version int) int {
	rem := version
	for i := 0; i < 12; i++ {
		rem = rem<<1 ^ (rem>>11)*0x1F25
	}
	return version<<12 | rem
}

func (s *symbol) drawVersion(version int) {
	if version < 7 {
		return
	}
	bits := versionBits(version)
	for i := 0; i < 18; i++ {
		dark := bits>>i&1 == 1
		a, b := s.size-11+i%3, i/3
		s.set(a, b, dark)
		s.set(b, a, dark)
	}
}

// drawCodewords places the codewords in the zigzag of two-module columns, from the
// bottom right, skipping the function patterns and the vertical timing pattern.
func (s *symbol) drawCodewords(codewords []byte, remainder int) {
	total := len(codewords)*8 + remainder
	i := 0
	for right := s.size - 1; right >= 1; right -= 2 {
		if right == 6 {
			right = 5
		}
		for vert := 0; vert < s.size; vert++ {
			for j := 0; j < 2; j++ {
				x := right - j
				y := vert
				if (right+1)&2 == 0 {
					y = s.size - 1 - vert // upwards
				}
				if s.function[y][x] || i >= total {
					continue
				}
				if i < len(codewords)*8 {
					s.modules[y][x] = codewords[i/8]>>(7-i%8)&1 == 1
				}
				i++
			}
		}
	}
}

// maskAt tells whether a mask flips the module in column x and row y (table 10).
func maskAt(mask, x, y int) bool {
	switch mask {
	case 0:
		return (x+y)%2 == 0
	case 1:
		return y%2 == 0
	case 2:
		return x%3 == 0
	case 3:
		return (x+y)%3 == 0
	case 4:
		return (x/3+y/2)%2 == 0
	case 5:
		return x*y%2+x*y%3 == 0
	case 6:
		return (x*y%2+x*y%3)%2 == 0
	default:
		return ((x+y)%2+x*y%3)%2 == 0
	}
}

func (s *symbol) applyMask(mask int) {
	for y := 0; y < s.size; y++ {
		for x := 0; x < s.size; x++ {
			if !s.function[y][x] && maskAt(mask, x, y) {
				s.modules[y][x] = !s.modules[y][x]
			}
		}
	}
}

// penalty scores a code by the four rules of the standard (7.8.3); the lowest wins.
func penalty(c *Code) int {
	n, m := c.Size, c.modules
	score := 0
	line := func(at func(i int) bool) {
		run := 1
		for i := 1; i <= n; i++ {
			if i < n && at(i) == at(i-1) {
				run++
				continue
			}
			if run >= 5 {
				score += 3 + run - 5 // rule 1: five or more in a row
			}
			run = 1
		}
		for i := 0; i+11 <= n; i++ { // rule 3: 1:1:3:1:1 with four light on a side
			if matches(at, i, finderLike) || matches(at, i, finderLikeReversed) {
				score += 40
			}
		}
	}
	for y := 0; y < n; y++ {
		line(func(i int) bool { return m[y][i] })
	}
	for x := 0; x < n; x++ {
		line(func(i int) bool { return m[i][x] })
	}
	dark := 0
	for y := 0; y < n; y++ {
		for x := 0; x < n; x++ {
			if m[y][x] {
				dark++
			}
			if x+1 < n && y+1 < n && m[y][x] == m[y][x+1] && m[y][x] == m[y+1][x] && m[y][x] == m[y+1][x+1] {
				score += 3 // rule 2: 2×2 blocks of one colour
			}
		}
	}
	percent := dark * 100 / (n * n) // rule 4: away from half dark, in steps of 5 %
	score += abs(percent-50) / 5 * 10
	return score
}

var (
	finderLike         = []bool{true, false, true, true, true, false, true, false, false, false, false}
	finderLikeReversed = []bool{false, false, false, false, true, false, true, true, true, false, true}
)

func matches(at func(i int) bool, from int, pattern []bool) bool {
	for k, p := range pattern {
		if at(from+k) != p {
			return false
		}
	}
	return true
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
