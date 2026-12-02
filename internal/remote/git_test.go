//go:build integration

// Integration tests: the configuration ADR-0014 recommends, run against real git
// repositories. They start many git processes, slow on Windows, so they are not part of
// go test ./...: run them with go test -tags integration ./... after changing that
// configuration or updating git.

package remote

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
)

// gitSync is the configuration ADR-0014 recommends for a git repository whose data lives in
// data/.
func gitSync(dir string) config.Sync {
	step := func(args ...string) config.Step { return config.Step{Run: args} }
	return config.Sync{
		Dir:      dir,
		Ready:    []config.Step{step("git", "rev-parse", "--abbrev-ref", "@{u}")},
		Changes:  []config.Step{step("git", "status", "--porcelain", "--untracked-files=all", "--", "data"), step("git", "log", "--oneline", "@{u}..HEAD")},
		Incoming: []config.Step{step("git", "fetch", "--quiet"), step("git", "log", "--oneline", "HEAD..@{u}")},
		Publish: []config.Step{
			step("git", "add", "--", "data"),
			{Run: []string{"git", "commit", "--quiet", "-m", config.MessagePlaceholder}, MayFail: true},
			step("git", "pull", "--rebase", "--autostash", "--quiet"),
			step("git", "push", "--quiet"),
		},
		Pull:    []config.Step{step("git", "pull", "--ff-only", "--autostash", "--quiet")},
		Recover: []config.Step{{Run: []string{"git", "rebase", "--abort"}, MayFail: true}},
	}
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	require.Nil(t, err, "git "+strings.Join(args, " ")+": "+string(out))
	return strings.TrimSpace(string(out))
}

// repos makes a remote with one commit and two clones of it: the app's and another one.
func repos(t *testing.T) (mine, other string) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	root := t.TempDir()
	remote := filepath.Join(root, "remote.git")
	git(t, root, "init", "--quiet", "--bare", "--initial-branch=main", remote)
	for _, name := range []string{"mine", "other"} {
		dir := filepath.Join(root, name)
		git(t, root, "clone", "--quiet", remote, dir)
		git(t, dir, "config", "user.email", name+"@example.org")
		git(t, dir, "config", "user.name", name)
		// the tests compare bytes: the global core.autocrlf of Windows would turn LF into CRLF
		git(t, dir, "config", "core.autocrlf", "false")
	}
	mine, other = filepath.Join(root, "mine"), filepath.Join(root, "other")
	write(t, mine, "data/movies.csv", "id\nMOV-0001\n")
	git(t, mine, "add", ".")
	git(t, mine, "commit", "--quiet", "-m", "first")
	git(t, mine, "push", "--quiet", "-u", "origin", "main")
	git(t, other, "pull", "--quiet", "origin", "main")
	git(t, other, "branch", "--quiet", "--set-upstream-to=origin/main")
	return mine, other
}

func write(t *testing.T, dir, name, body string) {
	t.Helper()
	require.Nil(t, os.MkdirAll(filepath.Dir(filepath.Join(dir, name)), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644))
}

func TestGitPublishAndPull(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))

	s := r.Status(ctx)
	assert.True(t, s.Ready)
	assert.Equal(t, 0, s.Changes)

	// a change in the app is counted and published
	write(t, mine, "data/movies.csv", "id\nMOV-0001\nMOV-0002\n")
	write(t, mine, "notes.txt", "not data: not published")
	s = r.Status(ctx)
	assert.Equal(t, 1, s.Changes, "only files under data/")
	s, err := r.Publish(ctx, "Update data from media-shelf-ui (1 change)", direct)
	require.Nil(t, err)
	assert.Equal(t, 0, s.Changes)
	assert.Equal(t, 0, s.Incoming)
	git(t, other, "pull", "--quiet")
	assert.Equal(t, "Update data from media-shelf-ui (1 change)", git(t, other, "log", "-1", "--format=%s"))

	// another machine publishes: seen as incoming, then downloaded
	write(t, other, "data/books.csv", "id\nBOO-0001\n")
	git(t, other, "add", ".")
	git(t, other, "commit", "--quiet", "-m", "from elsewhere")
	git(t, other, "push", "--quiet")
	s, err = r.Check(ctx)
	require.Nil(t, err)
	assert.Equal(t, 1, s.Incoming)
	s, err = r.Pull(ctx, direct)
	require.Nil(t, err)
	assert.Equal(t, 0, s.Incoming)
	_, err = os.Stat(filepath.Join(mine, "data", "books.csv"))
	assert.Nil(t, err, "the remote change is in the folder")
}

func TestGitPublishMergesChangesFromBothSides(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	write(t, other, "data/books.csv", "id\nBOO-0001\n")
	git(t, other, "add", ".")
	git(t, other, "commit", "--quiet", "-m", "from elsewhere")
	git(t, other, "push", "--quiet")
	write(t, mine, "data/series.csv", "id\nSER-0001\n")
	_, err := r.Publish(ctx, "mine", direct)
	require.Nil(t, err, "different files: the rebase is clean")
	git(t, other, "pull", "--quiet")
	_, err = os.Stat(filepath.Join(other, "data", "series.csv"))
	assert.Nil(t, err)
}

func TestGitAnUnpushedCommitIsAChangeAndIsPublishedLater(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	// a commit made before, whose push did not happen
	write(t, mine, "data/movies.csv", "id\nMOV-0001\nMOV-0009\n")
	git(t, mine, "commit", "--quiet", "-am", "earlier")
	s := r.Status(ctx)
	assert.Equal(t, 1, s.Changes, "a commit not pushed counts")
	_, err := r.Publish(ctx, "now", direct)
	require.Nil(t, err, "nothing new to commit: the commit step may fail, the push runs")
	git(t, other, "pull", "--quiet")
	assert.Equal(t, "earlier", git(t, other, "log", "-1", "--format=%s"))
}

func TestGitAFolderThatIsNotARepositoryIsNotReady(t *testing.T) {
	t.Parallel()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	s := New(gitSync(t.TempDir())).Status(context.Background())
	assert.False(t, s.Ready)
	// a repository without a remote branch is not ready either
	dir := t.TempDir()
	git(t, dir, "init", "--quiet")
	assert.False(t, New(gitSync(dir)).Status(context.Background()).Ready)
}

func TestGitAConflictIsUndone(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	// the same row changed on both sides
	write(t, other, "data/movies.csv", "id\nMOV-0001 elsewhere\n")
	git(t, other, "commit", "--quiet", "-am", "from elsewhere")
	git(t, other, "push", "--quiet")
	write(t, mine, "data/movies.csv", "id\nMOV-0001 here\n")

	s, err := r.Publish(ctx, "mine", direct)
	var ae *ActionError
	require.True(t, errors.As(err, &ae), "publishing fails")
	assert.True(t, ae.Undone, "the rebase was aborted")
	b, rerr := os.ReadFile(filepath.Join(mine, "data", "movies.csv"))
	require.Nil(t, rerr)
	assert.Equal(t, "id\nMOV-0001 here\n", string(b), "the local version, without conflict markers")
	assert.True(t, s.Ready, "the folder can still be synced")
	assert.Equal(t, 1, s.Changes, "the local change is still there (committed, not pushed)")
	assert.Equal(t, 1, s.Incoming, "and the remote one, not downloaded")
}

func TestGitEveryNewFileIsAChange(t *testing.T) {
	t.Parallel()
	mine, _ := repos(t)
	write(t, mine, "data/new/a.csv", "x\n")
	write(t, mine, "data/new/b.csv", "y\n")
	assert.Equal(t, 2, New(gitSync(mine)).Status(context.Background()).Changes, "a new folder counts its files")
}

// tracked adds a file outside data/ to both clones, as a repository's own files are.
func tracked(t *testing.T, mine, other, name, body string) {
	t.Helper()
	write(t, mine, name, body)
	git(t, mine, "add", name)
	git(t, mine, "commit", "--quiet", "-m", "add "+name)
	git(t, mine, "push", "--quiet")
	git(t, other, "pull", "--quiet")
}

// fromElsewhere publishes a change from the other clone.
func fromElsewhere(t *testing.T, other, name, body string) {
	t.Helper()
	write(t, other, name, body)
	git(t, other, "add", name)
	git(t, other, "commit", "--quiet", "-m", "from elsewhere")
	git(t, other, "push", "--quiet")
}

func TestGitPublishKeepsLocalChangesOutsideData(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	tracked(t, mine, other, ".gitignore", ".source/\n")
	fromElsewhere(t, other, "data/books.csv", "id\nBOO-0001\n")
	// the owner's own change, not committed: it must not block nor be published
	write(t, mine, ".gitignore", ".source/\n.remote-scripts/\n")
	write(t, mine, "data/series.csv", "id\nSER-0001\n")

	_, err := r.Publish(ctx, "mine", direct)
	require.Nil(t, err, "a change outside data/ does not block publishing")
	assert.Equal(t, "M .gitignore", git(t, mine, "status", "--porcelain", "--", ".gitignore"), "still changed locally")
	git(t, other, "pull", "--quiet")
	_, err = os.Stat(filepath.Join(other, "data", "series.csv"))
	assert.Nil(t, err, "the data was published")
	b, rerr := os.ReadFile(filepath.Join(other, ".gitignore"))
	require.Nil(t, rerr)
	assert.Equal(t, ".source/\n", string(b), "the change outside data/ was not")
}

func TestGitPullKeepsLocalChangesOutsideData(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	tracked(t, mine, other, "notes.txt", "a\nb\nc\nd\ne\n")
	// the remote changes the same file the owner has changed, in another line
	fromElsewhere(t, other, "notes.txt", "A\nb\nc\nd\ne\n")
	write(t, mine, "notes.txt", "a\nb\nc\nd\nE\n")

	_, err := r.Pull(ctx, direct)
	require.Nil(t, err, "a change outside data/ does not block downloading")
	b, rerr := os.ReadFile(filepath.Join(mine, "notes.txt"))
	require.Nil(t, rerr)
	assert.Equal(t, "A\nb\nc\nd\nE\n", string(b), "both changes, the local one still not committed")
}

func TestGitAConflictingLocalChangeOutsideDataIsLeftToTheOwner(t *testing.T) {
	t.Parallel()
	mine, other := repos(t)
	ctx := context.Background()
	r := New(gitSync(mine))
	tracked(t, mine, other, ".gitignore", ".source/\n")
	// both sides change the same line of a file outside data/
	fromElsewhere(t, other, ".gitignore", ".source/ elsewhere\n")
	write(t, mine, ".gitignore", ".source/ here\n")
	write(t, mine, "data/series.csv", "id\nSER-0001\n")

	_, err := r.Publish(ctx, "mine", direct)
	require.Nil(t, err, "the data is published anyway")
	git(t, other, "pull", "--quiet")
	_, err = os.Stat(filepath.Join(other, "data", "series.csv"))
	assert.Nil(t, err, "the data reached the remote")
	assert.Equal(t, "UU .gitignore", git(t, mine, "status", "--porcelain", "--", ".gitignore"), "git leaves the file in conflict, for the owner to resolve")
	assert.Equal(t, "stash@{0}: autostash", git(t, mine, "stash", "list"), "and keeps the local change in the stash")

	// until it is resolved, the next sync fails instead of going on
	write(t, mine, "data/books.csv", "id\nBOO-0001\n")
	_, err = r.Publish(ctx, "mine again", direct)
	var ae *ActionError
	assert.True(t, errors.As(err, &ae), "publishing fails while the conflict is there")
}
