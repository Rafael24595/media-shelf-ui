package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func setup(t *testing.T) (dir, data, schemaFile string) {
	t.Helper()
	dir = t.TempDir()
	data = filepath.Join(dir, "inventory", "data")
	schemaFile = filepath.Join(dir, "inventory", "schema.json")
	require.Nil(t, os.MkdirAll(data, 0o755))
	require.Nil(t, os.WriteFile(schemaFile, []byte("{}"), 0o644))
	t.Setenv(EnvVar, "")
	return
}

func TestRelativePathsAreResolvedAgainstTheConfigFile(t *testing.T) {
	dir, data, schemaFile := setup(t)
	cfg := filepath.Join(dir, "conf", "config.json")
	require.Nil(t, os.MkdirAll(filepath.Dir(cfg), 0o755))
	require.Nil(t, os.WriteFile(cfg, []byte(`{"data_dir":"../inventory/data","schema_file":"../inventory/schema.json","log_dir":"logs"}`), 0o644))

	c, err := Load(Overrides{ConfigFile: cfg})
	require.Nil(t, err)
	assert.Equal(t, data, c.DataDir)
	assert.Equal(t, schemaFile, c.SchemaFile)
	assert.Equal(t, filepath.Join(dir, "conf", "logs"), c.LogDir)
	assert.Equal(t, DefaultAddr, c.Addr)
	assert.True(t, c.ShouldOpenBrowser(), "the browser opens by default")
}

func TestFlagsOverrideTheFile(t *testing.T) {
	dir, data, schemaFile := setup(t)
	cfg := filepath.Join(dir, "config.json")
	require.Nil(t, os.WriteFile(cfg, []byte(`{"data_dir":"nowhere","schema_file":"nowhere.json","addr":"127.0.0.1:9000"}`), 0o644))

	c, err := Load(Overrides{ConfigFile: cfg, DataDir: data, SchemaFile: schemaFile})
	require.Nil(t, err)
	assert.Equal(t, data, c.DataDir)
	assert.Equal(t, "127.0.0.1:9000", c.Addr)
}

func TestEnvironmentVariableAndErrors(t *testing.T) {
	dir, _, _ := setup(t)
	t.Setenv(EnvVar, filepath.Join(dir, "missing.json"))
	_, err := Load(Overrides{})
	assert.NotNil(t, err, "a missing explicitly named file must be an error")

	t.Setenv(EnvVar, "")
	_, err = Load(Overrides{ConfigFile: filepath.Join(dir, "missing.json")})
	assert.NotNil(t, err, "a missing -config file must be an error")

	assert.ErrorIs(t, ErrNotConfigured, (&Config{}).Check())
}

func TestWriteRefusesToOverwrite(t *testing.T) {
	dir, data, schemaFile := setup(t)
	p := filepath.Join(dir, "out", "config.json")
	c := &Config{DataDir: data, SchemaFile: schemaFile}

	require.Nil(t, Write(p, c, false))
	assert.NotNil(t, Write(p, c, false), "overwrite without force must fail")
	require.Nil(t, Write(p, c, true))

	back, err := Read(p)
	require.Nil(t, err)
	assert.Equal(t, data, back.DataDir)
}

func TestNotifiers(t *testing.T) {
	dir, _, _ := setup(t)
	cfg := filepath.Join(dir, "config.json")
	write := func(notifiers string) error {
		body := `{"data_dir":"inventory/data","schema_file":"inventory/schema.json","notifiers":` + notifiers + `}`
		require.Nil(t, os.WriteFile(cfg, []byte(body), 0o644))
		_, err := Load(Overrides{ConfigFile: cfg})
		return err
	}

	err := write(`[{"name":"Script","command":["review.cmd","{request}"]},{"name":"Hook","url":"http://127.0.0.1:9000/r"}]`)
	assert.Nil(t, err, "valid notifiers: %v", err)

	for _, bad := range []string{
		`[{"command":["x"]}]`,
		`[{"name":"A","command":["x"]},{"name":"A","url":"http://x"}]`,
		`[{"name":"A"}]`,
		`[{"name":"A","command":["x"],"url":"http://x"}]`,
		`[{"name":"A","url":"file:///etc/passwd"}]`,
	} {
		assert.NotNil(t, write(bad), "%s: expected an error", bad)
	}

	assert.Equal(t, 10*time.Minute, Notifier{Name: "x", Command: []string{"a"}}.TimeoutDuration(), "default command timeout")
	assert.Equal(t, 15*time.Second, Notifier{URL: "http://x"}.TimeoutDuration(), "default URL timeout")
}

func TestPrepareImages(t *testing.T) {
	dir := t.TempDir()
	c := &Config{ImagesDir: filepath.Join(dir, ".images")}
	require.Nil(t, c.PrepareImages())
	st, err := os.Stat(c.ImagesDir)
	require.Nil(t, err)
	assert.True(t, st.IsDir(), "created inside an existing folder")
	require.Nil(t, c.PrepareImages(), "already there")

	c = &Config{ImagesDir: filepath.Join(dir, "typo", ".images")}
	assert.NotNil(t, c.PrepareImages(), "a missing parent is not created")
	_, err = os.Stat(filepath.Join(dir, "typo"))
	assert.NotNil(t, err)

	assert.Nil(t, (&Config{}).PrepareImages(), "not configured")
}

func TestCovers(t *testing.T) {
	dir, _, _ := setup(t)
	cfg := filepath.Join(dir, "config.json")
	require.Nil(t, os.WriteFile(cfg, []byte(`{"data_dir":"inventory/data","schema_file":"inventory/schema.json",
	  "covers":{"order":{"movie":["tmdb","wikipedia"],"video_game":[]},"sources":{"tmdb":{"api_key_env":"TMDB_API_KEY"}}}}`), 0o644))
	c, err := Load(Overrides{ConfigFile: cfg})
	require.Nil(t, err)
	require.NotNil(t, c.Covers)
	assert.DeepEqual(t, []string{"tmdb", "wikipedia"}, c.Covers.Order["movie"])
	games, listed := c.Covers.Order["video_game"]
	assert.True(t, listed && len(games) == 0, "an empty list is kept: it turns the lookup off")
	assert.Equal(t, `{"api_key_env":"TMDB_API_KEY"}`, string(c.Covers.Sources["tmdb"]), "the settings are left to the source")

	require.Nil(t, os.WriteFile(cfg, []byte(`{"data_dir":"inventory/data","schema_file":"inventory/schema.json"}`), 0o644))
	c, err = Load(Overrides{ConfigFile: cfg})
	require.Nil(t, err)
	assert.True(t, c.Covers == nil, "none configured: the defaults")
}

func TestLowCoverPixels(t *testing.T) {
	dir, _, _ := setup(t)
	cfg := filepath.Join(dir, "config.json")
	load := func(extra string) (*Config, error) {
		body := `{"data_dir":"inventory/data","schema_file":"inventory/schema.json"` + extra + `}`
		require.Nil(t, os.WriteFile(cfg, []byte(body), 0o644))
		return Load(Overrides{ConfigFile: cfg})
	}
	c, err := load("")
	require.Nil(t, err)
	assert.Equal(t, DefaultLowCoverPixels, c.LowCover(), "absent: the default")
	c, err = load(`,"low_cover_pixels":1500`)
	require.Nil(t, err)
	assert.Equal(t, 1500, c.LowCover())
	_, err = load(`,"low_cover_pixels":-1`)
	assert.NotNil(t, err)
}

func TestCoverSearch(t *testing.T) {
	dir, _, _ := setup(t)
	cfg := filepath.Join(dir, "config.json")
	load := func(covers string) (*Config, error) {
		body := `{"data_dir":"inventory/data","schema_file":"inventory/schema.json","covers":` + covers + `}`
		require.Nil(t, os.WriteFile(cfg, []byte(body), 0o644))
		return Load(Overrides{ConfigFile: cfg})
	}

	c, err := load(`{"search":{"name":"Google Images","url":"https://www.google.com/search?tbm=isch&q={query}"}}`)
	require.Nil(t, err)
	assert.Equal(t, "Google Images", c.Covers.Search.Name)
	c, err = load(`{"search":{"name":"G","url":"https://x/?q={query}","open":"window","width":800,"height":"100%"}}`)
	require.Nil(t, err)
	assert.Equal(t, CoverSearch{Name: "G", URL: "https://x/?q={query}", Open: "window", Width: WindowSize{Pixels: 800}, Height: WindowSize{Percent: 100}}, *c.Covers.Search)
	out, err := json.Marshal(c.Covers.Search)
	require.Nil(t, err)
	assert.Equal(t, `{"name":"G","url":"https://x/?q={query}","open":"window","width":800,"height":"100%"}`, string(out), "written as read")
	out, err = json.Marshal(CoverSearch{Name: "G", URL: "u"})
	require.Nil(t, err)
	assert.Equal(t, `{"name":"G","url":"u"}`, string(out), "no size: the default, left out")
	c, err = load(`{}`)
	require.Nil(t, err)
	assert.Nil(t, c.Covers.Search, "no search: no link")

	for _, bad := range []string{
		`{"search":{"url":"https://x/?q={query}"}}`,
		`{"search":{"name":"X","url":"javascript:alert(1)//{query}"}}`,
		`{"search":{"name":"X","url":"https://x/?q="}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"popup"}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","width":-1}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","width":0}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","width":"0%"}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","height":"150%"}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","height":"40"}}`,
		`{"search":{"name":"X","url":"https://x/?q={query}","open":"window","height":"wide"}}`,
	} {
		_, err := load(bad)
		assert.NotNil(t, err, "%s: expected an error", bad)
	}
}
