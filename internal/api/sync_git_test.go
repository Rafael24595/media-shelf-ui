//go:build integration

// Integration tests: the sync endpoints with the configuration ADR-0014 recommends, against
// real git repositories. They start many git processes, slow on Windows, so they are not
// part of go test ./...: run them with go test -tags integration ./...

package api

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/remote"
	"media-shelf-ui/internal/store"
)

func runGit(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	require.Nil(t, err, "git "+strings.Join(args, " ")+": "+string(out))
	return strings.TrimSpace(string(out))
}

// gitProject makes the test project a git repository with a remote, plus another clone of
// that remote standing for another machine.
func gitProject(t *testing.T) (dataDir, schemaFile, other string) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	dataDir, schemaFile = copyTestProject(t)
	repo := filepath.Dir(dataDir)
	remoteDir := filepath.Join(t.TempDir(), "remote.git")
	runGit(t, repo, "init", "--quiet", "--bare", "--initial-branch=main", remoteDir)
	runGit(t, repo, "init", "--quiet", "--initial-branch=main")
	runGit(t, repo, "config", "user.email", "me@example.org")
	runGit(t, repo, "config", "user.name", "me")
	// the tests compare bytes: the global core.autocrlf of Windows would turn LF into CRLF
	runGit(t, repo, "config", "core.autocrlf", "false")
	runGit(t, repo, "add", ".")
	runGit(t, repo, "commit", "--quiet", "-m", "start")
	runGit(t, repo, "remote", "add", "origin", remoteDir)
	runGit(t, repo, "push", "--quiet", "-u", "origin", "main")
	other = filepath.Join(t.TempDir(), "other")
	// set before the checkout of the clone, or its files would be written with CRLF
	runGit(t, repo, "clone", "--quiet", "--config", "core.autocrlf=false", remoteDir, other)
	runGit(t, other, "config", "user.email", "other@example.org")
	runGit(t, other, "config", "user.name", "other")
	return dataDir, schemaFile, other
}

// gitSync is the sync ADR-0014 recommends for the repository in dir.
func gitSync(dir string) *remote.Remote {
	step := func(args ...string) config.Step { return config.Step{Run: args} }
	return remote.New(config.Sync{
		Dir:      dir,
		Ready:    []config.Step{step("git", "rev-parse", "--abbrev-ref", "@{u}")},
		Changes:  []config.Step{step("git", "status", "--porcelain", "--untracked-files=all", "--", "data"), step("git", "log", "--oneline", "@{u}..HEAD")},
		Incoming: []config.Step{step("git", "fetch", "--quiet"), step("git", "log", "--oneline", "HEAD..@{u}")},
		Publish: []config.Step{step("git", "add", "--", "data"),
			{Run: []string{"git", "commit", "--quiet", "-m", config.MessagePlaceholder}, MayFail: true},
			step("git", "pull", "--rebase", "--autostash", "--quiet"), step("git", "push", "--quiet")},
		Pull:    []config.Step{step("git", "pull", "--ff-only", "--autostash", "--quiet")},
		Recover: []config.Step{{Run: []string{"git", "rebase", "--abort"}, MayFail: true}},
	})
}

func TestSyncGitPublishAndPull(t *testing.T) {
	dataDir, schemaFile, other := gitProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Sync: gitSync(filepath.Dir(dataDir))}).Handler()

	code, out := call(t, h, "GET", "/api/sync", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, true, out["configured"])
	assert.DeepEqual(t, true, out["ready"])
	assert.DeepEqual(t, float64(0), out["changes"])

	// nothing to publish yet
	code, _ = call(t, h, "POST", "/api/sync/publish", nil, true)
	assert.Equal(t, http.StatusConflict, code)

	// a change through the API is a local change
	q, err := st.Queue()
	require.Nil(t, err)
	_, _, err = st.CreateQueue(q.Version, map[string]string{"reason": "needs_check", "description": "d", "question": "q"})
	require.Nil(t, err)
	_, out = call(t, h, "GET", "/api/sync", nil, false)
	assert.DeepEqual(t, float64(1), out["changes"])

	// downloading is refused while there are local changes
	code, out = call(t, h, "POST", "/api/sync/pull", nil, true)
	assert.Equal(t, http.StatusConflict, code)
	assert.DeepEqual(t, "local changes", out["error"])

	// publishing needs the header, then publishes with the summary as message
	code, _ = call(t, h, "POST", "/api/sync/publish", nil, false)
	assert.Equal(t, http.StatusForbidden, code)
	code, out = call(t, h, "POST", "/api/sync/publish", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, float64(0), out["changes"])
	runGit(t, other, "pull", "--quiet")
	assert.Equal(t, "Update data from media-shelf-ui (1 change)", runGit(t, other, "log", "-1", "--format=%s"))

	// another machine changes the data: seen after a check, then downloaded
	movies := filepath.Join(other, "data", "movies.csv")
	b, err := os.ReadFile(movies)
	require.Nil(t, err)
	require.Nil(t, os.WriteFile(movies, []byte(strings.Replace(string(b), "\n", "\n", 1)+"\n"), 0o644))
	runGit(t, other, "commit", "--quiet", "--allow-empty", "-am", "elsewhere")
	runGit(t, other, "push", "--quiet")
	code, out = call(t, h, "POST", "/api/sync/check", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, float64(1), out["incoming"])
	code, out = call(t, h, "POST", "/api/sync/pull", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, float64(0), out["incoming"])
	assert.Equal(t, "elsewhere", runGit(t, filepath.Dir(dataDir), "log", "-1", "--format=%s"))
}

func TestSyncGitDoesNotPublishInvalidData(t *testing.T) {
	dataDir, schemaFile, _ := gitProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Sync: gitSync(filepath.Dir(dataDir))}).Handler()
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
	assert.Equal(t, "", runGit(t, filepath.Dir(dataDir), "log", "--oneline", "@{u}..HEAD"), "nothing was committed")
}

func TestSyncGitNotReadyWithoutARepository(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Sync: gitSync(filepath.Dir(dataDir))}).Handler()
	_, out := call(t, h, "GET", "/api/sync", nil, false)
	assert.DeepEqual(t, true, out["configured"])
	assert.DeepEqual(t, false, out["ready"], "configured, but the folder is not a repository: the UI shows nothing")
	code, _ := call(t, h, "POST", "/api/sync/pull", nil, true)
	assert.Equal(t, http.StatusConflict, code)
}
