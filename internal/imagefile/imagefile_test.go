package imagefile

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

var gif = []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;")

func TestIsImageLooksAtTheContent(t *testing.T) {
	dir := t.TempDir()
	write := func(name string, b []byte) string {
		p := filepath.Join(dir, name)
		require.Nil(t, os.WriteFile(p, b, 0o644))
		return p
	}
	assert.True(t, IsImage(write("a.gif", gif)))
	assert.True(t, IsImage(write("b.JPG", gif)), "the type is the content's; the extension only has to be an image one")
	assert.False(t, IsImage(write("c.jpg", []byte("<html>"))))
	assert.False(t, IsImage(write("d.jpg", nil)))
	assert.False(t, IsImage(write("e.txt", gif)))
	assert.False(t, IsImage(filepath.Join(dir, "missing.gif")))
}

func TestWriteNeverOverwrites(t *testing.T) {
	dir := t.TempDir()
	used := map[string]bool{}
	taken := func(n string) bool { return used[n] }
	name, size, err := Write(dir, "x", bytes.NewReader(gif), taken)
	require.Nil(t, err)
	assert.Equal(t, "x.gif", name)
	assert.Equal(t, int64(len(gif)), size)
	used[name] = true
	name, _, err = Write(dir, "x", bytes.NewReader(gif), taken)
	require.Nil(t, err)
	assert.Equal(t, "x-2.gif", name)
	_, _, err = Write(dir, "y", strings.NewReader("plain text"), taken)
	assert.ErrorIs(t, ErrNotImage, err)
	entries, _ := os.ReadDir(dir)
	assert.Equal(t, 2, len(entries), "no temporary files left")
}
