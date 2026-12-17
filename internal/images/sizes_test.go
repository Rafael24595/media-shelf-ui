package images

import (
	"image/color"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// Every cover is listed with its size, WebP included, and a cover changed by hand is read
// again (ADR-0039).
func TestCoverSizes(t *testing.T) {
	root := t.TempDir()
	put := func(id, name string, b []byte) string {
		dir := filepath.Join(root, id)
		require.Nil(t, os.MkdirAll(dir, 0o755))
		p := filepath.Join(dir, name)
		require.Nil(t, os.WriteFile(p, b, 0o644))
		return p
	}
	webp, err := os.ReadFile(filepath.Join("..", "imagefile", "testdata", "lossy.webp"))
	require.Nil(t, err)
	cover := put("MOV-0001", "cover.png", poster(t, 300, 450, color.RGBA{A: 255}))
	put("MOV-0002", "cover.webp", webp)
	put("MOV-0003", "other.png", poster(t, 10, 10, color.RGBA{A: 255}))
	g := New(root)

	got, err := g.CoverSizes()
	require.Nil(t, err)
	assert.Equal(t, 2, len(got), "only items with a cover")
	assert.Equal(t, Cover{Name: "cover.png", Width: 300, Height: 450}, got["MOV-0001"])
	assert.Equal(t, Cover{Name: "cover.webp", Width: 37, Height: 23}, got["MOV-0002"])

	require.Nil(t, os.WriteFile(cover, poster(t, 1200, 1800, color.RGBA{A: 255}), 0o644))
	later := time.Now().Add(time.Minute)
	require.Nil(t, os.Chtimes(cover, later, later))
	got, err = g.CoverSizes()
	require.Nil(t, err)
	assert.Equal(t, 1200, got["MOV-0001"].Width, "a cover replaced by hand is read again")

	assert.Equal(t, 0, len(must(New("").CoverSizes())), "no images folder: no covers")
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}
