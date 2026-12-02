package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/remote"
	"media-shelf-ui/internal/store"
)

// scripted runs no command: it answers each one by its name with what it prints, or fails.
// The sync with git itself is tested in sync_git_test.go (integration).
type scripted struct {
	mu    sync.Mutex
	out   map[string]string
	fail  map[string]bool
	calls [][]string
}

func (f *scripted) run(_ context.Context, _ string, args []string) (string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, args)
	if f.fail[args[0]] {
		return "", args[0] + ": something went wrong", errors.New("exit status 1")
	}
	return f.out[args[0]], f.out[args[0]], nil
}

// ran is the last call of the command name (nil: never called).
func (f *scripted) ran(name string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := len(f.calls) - 1; i >= 0; i-- {
		if f.calls[i][0] == name {
			return f.calls[i]
		}
	}
	return nil
}

// syncServer serves a copy of the test project with a sync answered by f.
func syncServer(t *testing.T, f *scripted) (h http.Handler, dataDir string) {
	t.Helper()
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	step := func(args ...string) config.Step { return config.Step{Run: args} }
	syncer := remote.NewWith(config.Sync{
		Dir:      filepath.Dir(dataDir),
		Ready:    []config.Step{step("ready")},
		Changes:  []config.Step{step("changes")},
		Incoming: []config.Step{step("incoming")},
		Publish:  []config.Step{step("commit", "-m", config.MessagePlaceholder), step("push")},
		Pull:     []config.Step{step("pull")},
		Recover:  []config.Step{step("undo")},
	}, f.run)
	h = New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Sync: syncer}).Handler()
	return h, dataDir
}

func TestNoSyncConfiguredNoSync(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	code, out := call(t, h, "GET", "/api/sync", nil, false)
	assert.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, false, out["configured"])
	code, _ = call(t, h, "POST", "/api/sync/publish", nil, true)
	assert.Equal(t, http.StatusNotFound, code)
}

func TestSyncPublishesWithTheSummaryAsMessage(t *testing.T) {
	f := &scripted{out: map[string]string{"changes": " M data/movies.csv\n M data/books.csv\n"}}
	h, _ := syncServer(t, f)

	code, out := call(t, h, "GET", "/api/sync", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, true, out["configured"])
	assert.DeepEqual(t, true, out["ready"])
	assert.DeepEqual(t, float64(2), out["changes"])

	code, _ = call(t, h, "POST", "/api/sync/publish", nil, false)
	assert.Equal(t, http.StatusForbidden, code, "publishing needs the header")
	assert.Nil(t, f.ran("commit"))

	code, _ = call(t, h, "POST", "/api/sync/publish", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, []string{"commit", "-m", "Update data from media-shelf-ui (2 changes)"}, f.ran("commit"))
	assert.NotNil(t, f.ran("push"))
}

func TestSyncNothingToPublish(t *testing.T) {
	f := &scripted{}
	h, _ := syncServer(t, f)
	code, out := call(t, h, "POST", "/api/sync/publish", nil, true)
	assert.Equal(t, http.StatusConflict, code)
	assert.DeepEqual(t, "nothing to publish", out["error"])
	assert.Nil(t, f.ran("commit"), "nothing was run")
}

func TestSyncDoesNotPublishInvalidData(t *testing.T) {
	f := &scripted{out: map[string]string{"changes": " M data/movies.csv\n"}}
	h, dataDir := syncServer(t, f)
	// a row written by hand with a duplicated id
	path := filepath.Join(dataDir, "movies.csv")
	b, err := os.ReadFile(path)
	require.Nil(t, err)
	lines := strings.SplitAfter(string(b), "\n")
	require.True(t, len(lines) > 2)
	require.Nil(t, os.WriteFile(path, append(b, []byte(lines[1])...), 0o644))

	code, out := call(t, h, "POST", "/api/sync/publish", nil, true)
	assert.Equal(t, http.StatusUnprocessableEntity, code)
	assert.DeepEqual(t, "validation", out["error"])
	assert.Nil(t, f.ran("commit"), "nothing was published")
}

func TestSyncPullOnlyWithoutLocalChanges(t *testing.T) {
	f := &scripted{out: map[string]string{"changes": " M data/movies.csv\n", "incoming": "abc1234 elsewhere\n"}}
	h, _ := syncServer(t, f)
	code, out := call(t, h, "POST", "/api/sync/check", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, float64(1), out["incoming"])

	code, out = call(t, h, "POST", "/api/sync/pull", nil, true)
	assert.Equal(t, http.StatusConflict, code)
	assert.DeepEqual(t, "local changes", out["error"])
	assert.Nil(t, f.ran("pull"))

	f.mu.Lock()
	f.out["changes"] = ""
	f.mu.Unlock()
	code, _ = call(t, h, "POST", "/api/sync/pull", nil, true)
	assert.Equal(t, http.StatusOK, code)
	assert.NotNil(t, f.ran("pull"))
}

func TestSyncNotReady(t *testing.T) {
	f := &scripted{fail: map[string]bool{"ready": true}}
	h, _ := syncServer(t, f)
	_, out := call(t, h, "GET", "/api/sync", nil, false)
	assert.DeepEqual(t, true, out["configured"])
	assert.DeepEqual(t, false, out["ready"], "configured, but the folder cannot be synced: the UI shows nothing")
	code, out := call(t, h, "POST", "/api/sync/pull", nil, true)
	assert.Equal(t, http.StatusConflict, code)
	assert.DeepEqual(t, "the data folder cannot be synced", out["error"])
}

func TestSyncAFailedActionIsReportedAndUndone(t *testing.T) {
	f := &scripted{out: map[string]string{"changes": " M data/movies.csv\n"}, fail: map[string]bool{"push": true}}
	h, _ := syncServer(t, f)
	code, out := call(t, h, "POST", "/api/sync/publish", nil, true)
	assert.Equal(t, http.StatusBadGateway, code)
	assert.DeepEqual(t, "sync failed", out["error"])
	assert.DeepEqual(t, true, out["undone"], "the recover action ran")
	assert.NotNil(t, f.ran("undo"))
}
