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

func TestCopiesBy(t *testing.T) {
	path := filepath.Join("..", "..", "testdata", "project", "schema", "schema.json")
	s, err := Load(path)
	require.Nil(t, err)
	assert.False(t, s.MediaTypes["video_game"].CopiesByFormats(), "video games' copies are their platforms (media-shelf ADR-0024)")
	assert.True(t, s.MediaTypes["movie"].CopiesByFormats())
	assert.DeepEqual(t, s.Vocabularies.Platforms, s.CopyValues(s.MediaTypes["video_game"]))
	assert.DeepEqual(t, s.MediaTypes["movie"].Formats, s.CopyValues(s.MediaTypes["movie"]))

	src, err := os.ReadFile(path)
	require.Nil(t, err)
	load := func(body string) error {
		p := filepath.Join(t.TempDir(), "schema.json")
		require.Nil(t, os.WriteFile(p, []byte(body), 0o644))
		_, err := Load(p)
		return err
	}
	older := strings.ReplaceAll(string(src), `"copies_by": "formats",`, "")
	older = strings.Replace(older, `"copies_by": "platform",`, "", 1)
	require.Nil(t, load(older), "a schema before ADR-0024")
	assert.NotNil(t, load(strings.Replace(string(src), `"copies_by": "platform"`, `"copies_by": "actors"`, 1)), "a column without a vocabulary")
	assert.NotNil(t, load(strings.Replace(string(src), `"copies_by": "platform"`, `"copies_by": "nothing"`, 1)), "no such column")
	assert.NotNil(t, load(strings.Replace(string(src), `"Xbox 360"`, `"Xbox:360"`, 1)), "a platform holding ':'")
	assert.NotNil(t, load(strings.Replace(string(src), `"Xbox 360"`, `"Xbox#360"`, 1)), "a platform holding '#' (ADR-0025)")
}
