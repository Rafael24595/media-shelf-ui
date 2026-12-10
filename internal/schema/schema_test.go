package schema

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestMediaTypeKeysOrder(t *testing.T) {
	s, err := Load(filepath.Join("..", "..", "testdata", "project", "schema", "schema.json"))
	require.Nil(t, err)
	assert.DeepEqual(t, []string{"movie", "video_game", "book", "technical_book", "series"}, s.MediaTypeKeys(),
		"technical books right after books (ADR-0018 in media-shelf)")

	s.MediaTypes["comic"] = s.MediaTypes["book"]
	s.MediaTypes["album"] = s.MediaTypes["book"]
	assert.DeepEqual(t, []string{"movie", "video_game", "book", "technical_book", "series", "album", "comic"}, s.MediaTypeKeys(),
		"unknown types go last, by key")
}

func TestFormatsCannotHoldCopySeparators(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "testdata", "project", "schema", "schema.json"))
	require.Nil(t, err)
	for _, bad := range []string{"Blu-ray+DVD", "DVD:old", "DVD|old"} {
		path := filepath.Join(t.TempDir(), "schema.json")
		require.Nil(t, os.WriteFile(path, []byte(strings.Replace(string(src), `"VHS"`, `"`+bad+`"`, 1)), 0o644))
		_, err := Load(path)
		assert.NotNil(t, err, "%q must be refused (media-shelf ADR-0022)", bad)
	}
}
