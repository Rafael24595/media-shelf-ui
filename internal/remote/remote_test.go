package remote

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
)

var cfg = config.Sync{
	Dir:      "/data",
	Ready:    []config.Step{{Run: []string{"ready"}}},
	Changes:  []config.Step{{Run: []string{"changes"}}},
	Incoming: []config.Step{{Run: []string{"fetch"}}, {Run: []string{"incoming"}}},
	Publish:  []config.Step{{Run: []string{"add"}}, {Run: []string{"commit", "-m", "{message}"}, MayFail: true}, {Run: []string{"push"}}},
	Pull:     []config.Step{{Run: []string{"pull"}}},
	Recover:  []config.Step{{Run: []string{"undo"}}},
}

// fake answers each command by its name: what it prints, and whether it fails.
type fake struct {
	mu    sync.Mutex
	out   map[string]string
	fail  map[string]bool
	calls [][]string
	dirs  []string
}

func (f *fake) run(_ context.Context, dir string, args []string) (string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, args)
	f.dirs = append(f.dirs, dir)
	if f.fail[args[0]] {
		return "", args[0] + ": something went wrong", errors.New("exit status 1")
	}
	return f.out[args[0]], f.out[args[0]], nil
}

func (f *fake) names() []string {
	var n []string
	for _, c := range f.calls {
		n = append(n, c[0])
	}
	return n
}

var now = time.Date(2026, 11, 16, 10, 0, 0, 0, time.UTC)

func newRemote(f *fake) *Remote {
	r := New(cfg)
	r.run = f.run
	r.now = func() time.Time { return now }
	return r
}

func direct(fn func() error) error { return fn() }

func TestStatusCountsLocalChangesWhenReady(t *testing.T) {
	f := &fake{out: map[string]string{"changes": " M data/movies.csv\n M data/books.csv\n\n"}}
	s := newRemote(f).Status(context.Background())
	assert.True(t, s.Ready)
	assert.Equal(t, 2, s.Changes, "non-empty lines")
	assert.Nil(t, s.CheckedAt, "the remote was not looked at")
	assert.DeepEqual(t, []string{"ready", "changes"}, f.names())
	assert.Equal(t, "/data", f.dirs[0], "commands run in the configured folder")
}

func TestStatusIsNotReadyWhenReadyFails(t *testing.T) {
	f := &fake{fail: map[string]bool{"ready": true}, out: map[string]string{"changes": "x\n"}}
	s := newRemote(f).Status(context.Background())
	assert.False(t, s.Ready)
	assert.Equal(t, 0, s.Changes)
	assert.DeepEqual(t, []string{"ready"}, f.names(), "nothing else runs")
}

func TestCheckCountsIncomingChanges(t *testing.T) {
	f := &fake{out: map[string]string{"incoming": "abc1 one\nabc2 two\nabc3 three\n"}}
	s, err := newRemote(f).Check(context.Background())
	require.Nil(t, err)
	assert.Equal(t, 3, s.Incoming)
	require.NotNil(t, s.CheckedAt)
	assert.Equal(t, now, *s.CheckedAt)
	assert.DeepEqual(t, []string{"fetch", "incoming", "ready", "changes"}, f.names())
}

func TestCheckKeepsTheLastCountWhenItFails(t *testing.T) {
	f := &fake{out: map[string]string{"incoming": "a\n"}}
	r := newRemote(f)
	_, err := r.Check(context.Background())
	require.Nil(t, err)
	f.fail = map[string]bool{"fetch": true}
	s, err := r.Check(context.Background())
	var ae *ActionError
	require.True(t, errors.As(err, &ae))
	assert.Equal(t, "incoming", ae.Action)
	assert.True(t, strings.Contains(ae.Output, "something went wrong"))
	assert.Equal(t, 1, s.Incoming, "last known count")
	assert.True(t, strings.Contains(s.Error, "fetch failed"), s.Error)
}

func TestPublishReplacesTheMessageAndToleratesASkippedStep(t *testing.T) {
	f := &fake{fail: map[string]bool{"commit": true}}
	held := false
	s, err := newRemote(f).Publish(context.Background(), "Update data (2 changes)", func(fn func() error) error {
		held = true
		return fn()
	})
	require.Nil(t, err, "commit may fail (nothing new to commit): the push still runs")
	assert.True(t, held, "writes were held")
	assert.DeepEqual(t, []string{"add", "commit", "push", "fetch", "incoming", "ready", "changes"}, f.names())
	assert.DeepEqual(t, []string{"commit", "-m", "Update data (2 changes)"}, f.calls[1])
	assert.Equal(t, "", s.Error)
}

func TestPublishStopsAtAFailingStep(t *testing.T) {
	f := &fake{fail: map[string]bool{"add": true}}
	s, err := newRemote(f).Publish(context.Background(), "m", direct)
	require.NotNil(t, err)
	assert.DeepEqual(t, []string{"add", "undo", "fetch", "incoming", "ready", "changes"}, f.names(), "push does not run; recover does")
	assert.True(t, strings.Contains(s.Error, "publish: add failed"), s.Error)
}

func TestPullRunsExclusivelyThenLooksAgain(t *testing.T) {
	f := &fake{}
	exclusive := false
	_, err := newRemote(f).Pull(context.Background(), func(fn func() error) error {
		exclusive = true
		return fn()
	})
	require.Nil(t, err)
	assert.True(t, exclusive)
	assert.DeepEqual(t, []string{"pull", "fetch", "incoming", "ready", "changes"}, f.names())
}

func TestOneActionAtATime(t *testing.T) {
	f := &fake{out: map[string]string{"changes": "a\n"}}
	r := newRemote(f)
	r.Status(context.Background())
	inside, release := make(chan struct{}), make(chan struct{})
	go func() {
		_, _ = r.Publish(context.Background(), "m", func(fn func() error) error {
			close(inside)
			<-release
			return fn()
		})
	}()
	<-inside
	_, err := r.Check(context.Background())
	assert.ErrorIs(t, ErrBusy, err)
	_, err = r.Pull(context.Background(), direct)
	assert.ErrorIs(t, ErrBusy, err)
	s := r.Status(context.Background())
	assert.True(t, s.Busy)
	assert.Equal(t, 1, s.Changes, "the last known numbers")
	close(release)
}

func TestAnActionHasATimeLimit(t *testing.T) {
	ok := []config.Step{{Run: helper(t, "ok")}}
	slow := config.Sync{Dir: t.TempDir(), Timeout: 1, Ready: ok, Changes: ok, Publish: ok, Pull: ok,
		Incoming: []config.Step{{Run: helper(t, "sleep")}}}
	start := time.Now()
	_, err := New(slow).Check(context.Background())
	require.NotNil(t, err)
	assert.True(t, strings.Contains(err.Error(), "timed out after 1s"), err.Error())
	assert.True(t, time.Since(start) < 4*time.Second, "stopped at the limit")
}

func TestAFailedPublishIsUndone(t *testing.T) {
	f := &fake{fail: map[string]bool{"push": true}}
	_, err := newRemote(f).Publish(context.Background(), "m", direct)
	var ae *ActionError
	require.True(t, errors.As(err, &ae))
	assert.True(t, ae.Undone)
	assert.DeepEqual(t, []string{"add", "commit", "push", "undo", "fetch", "incoming", "ready", "changes"}, f.names())
}

func TestAFailingRecoverIsReported(t *testing.T) {
	f := &fake{fail: map[string]bool{"pull": true, "undo": true}}
	_, err := newRemote(f).Pull(context.Background(), direct)
	var ae *ActionError
	require.True(t, errors.As(err, &ae))
	assert.False(t, ae.Undone)
	assert.True(t, strings.Contains(err.Error(), "recover: undo failed"), err.Error())
}

func TestNothingToRecoverWithoutRecover(t *testing.T) {
	f := &fake{fail: map[string]bool{"push": true}}
	r := newRemote(f)
	r.cfg.Recover = nil
	_, err := r.Publish(context.Background(), "m", direct)
	var ae *ActionError
	require.True(t, errors.As(err, &ae))
	assert.False(t, ae.Undone)
}

// helperEnv makes the test binary act as a command: see TestHelperProcess.
const helperEnv = "MEDIA_SHELF_REMOTE_HELPER"

// helper is the command that makes the test binary run TestHelperProcess as what says.
func helper(t *testing.T, what string) []string {
	t.Setenv(helperEnv, "1")
	return []string{os.Args[0], "-test.run=^TestHelperProcess$", "--", what}
}

// TestHelperProcess is not a test: run by execute as a command, it does what its last
// argument says, so the tests need no shell or tool of the system. Without helperEnv it does
// nothing.
func TestHelperProcess(t *testing.T) {
	if os.Getenv(helperEnv) != "1" {
		return
	}
	switch os.Args[len(os.Args)-1] {
	case "streams": // prints to stdout and stderr at the same time and fails, as git does
		for range 200 {
			_, _ = fmt.Fprintln(os.Stdout, "out")
			_, _ = fmt.Fprintln(os.Stderr, "err")
		}
		os.Exit(3)
	case "sleep":
		time.Sleep(5 * time.Second)
	}
	os.Exit(0)
}

func TestExecuteKeepsStdoutApartAndCombinesBothStreams(t *testing.T) {
	stdout, output, err := execute(context.Background(), "", helper(t, "streams"))
	var exit *exec.ExitError
	require.True(t, errors.As(err, &exit), "the command failed")
	assert.Equal(t, 3, exit.ExitCode())
	assert.Equal(t, strings.Repeat("out\n", 200), stdout, "stdout alone")
	assert.Equal(t, 200, strings.Count(output, "out\n"), "the output has stdout")
	assert.Equal(t, 200, strings.Count(output, "err\n"), "and stderr, whole lines")
}
