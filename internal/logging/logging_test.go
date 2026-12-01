package logging

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// The tests build loggers through Provider and never call Start: go-log keeps a
// single global logger per process, so installing it here would leak into other tests.

func TestProviderWritesOneFilePerRun(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "logs") // missing folders are created
	l, err := Provider(dir).Build(context.Background())
	require.Nil(t, err)
	l.Messagef("listening on %s", "127.0.0.1:8737")
	l.Errorf("notifier %s: %s", "Claude", "exit status 1")
	require.Nil(t, l.Close())

	files, err := filepath.Glob(filepath.Join(dir, "log-"+Session+"-*.log"))
	require.Nil(t, err)
	require.Size(t, 1, files, "one log file per run")
	body, err := os.ReadFile(files[0])
	require.Nil(t, err)
	assert.Inside(t, "[MESSAGE]: listening on 127.0.0.1:8737", string(body))
	assert.Inside(t, "[ERROR]: notifier Claude: exit status 1", string(body))
}

func TestProviderWithoutFolderUsesOnlyTheConsole(t *testing.T) {
	l, err := Provider("").Build(context.Background())
	require.Nil(t, err)
	assert.Equal(t, "Console", string(l.Name()))
	require.Nil(t, l.Close())
}

func TestProviderFailsOnAnUnusableFolder(t *testing.T) {
	blocker := filepath.Join(t.TempDir(), "file")
	require.Nil(t, os.WriteFile(blocker, []byte("x"), 0o644))
	_, err := Provider(filepath.Join(blocker, "logs")).Build(context.Background())
	assert.NotNil(t, err, "a folder below a regular file cannot be created")
}
