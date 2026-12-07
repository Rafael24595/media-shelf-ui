package schema

import (
	"path/filepath"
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
