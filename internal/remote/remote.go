// Package remote runs the configured sync actions of the data folder (ADR-0014): whether it
// can be synced, how many local and remote changes there are, publishing and downloading. It
// knows no tool (git, a script…): every command comes from the configuration.
package remote

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/config"
)

// ErrBusy is returned while another action runs: one at a time.
var ErrBusy = errors.New("another sync action is running")

// ActionError is a command of an action that failed; Output is the end of what it wrote.
// Undone tells whether recover ran after it and left the folder as it was.
type ActionError struct {
	Action string
	Step   []string
	Err    error
	Output string
	Undone bool
}

func (e *ActionError) Error() string {
	return strings.TrimSpace(fmt.Sprintf("%s: %s failed: %v. %s", e.Action, strings.Join(e.Step, " "), e.Err, e.Output))
}

// Runner runs one command in dir; stdout is what it printed, output everything (stdout and
// stderr) for error messages.
type Runner func(ctx context.Context, dir string, args []string) (stdout, output string, err error)

// Status is what the interface shows.
type Status struct {
	Ready     bool       `json:"ready"`      // the folder can be synced
	Changes   int        `json:"changes"`    // local changes not published
	Incoming  int        `json:"incoming"`   // remote changes not downloaded, at CheckedAt
	CheckedAt *time.Time `json:"checked_at"` // last look at the remote (nil: never)
	Busy      bool       `json:"busy"`       // an action is running; the numbers are the last known
	Error     string     `json:"error,omitempty"`
}

// Remote runs the actions of one sync configuration, one at a time.
type Remote struct {
	cfg config.Sync
	run Runner
	now func() time.Time

	busy sync.Mutex // held while an action runs

	mu   sync.Mutex // guards last
	last Status
}

// New returns the runner of a sync configuration, which runs its commands without a shell.
func New(cfg config.Sync) *Remote {
	return NewWith(cfg, execute)
}

// NewWith returns the runner of a sync configuration that runs its commands with run; tests
// pass one that runs nothing.
func NewWith(cfg config.Sync, run Runner) *Remote {
	return &Remote{cfg: cfg, run: run, now: time.Now}
}

// Status looks at the local side (ready, changes), which is quick, and returns it with the
// last known remote side. While another action runs it returns the last known status.
func (r *Remote) Status(ctx context.Context) Status {
	if !r.busy.TryLock() {
		s := r.snapshot()
		s.Busy = true
		return s
	}
	defer r.busy.Unlock()
	r.refreshLocal(ctx)
	return r.snapshot()
}

// Check fetches the remote side (incoming changes); it may use the network.
func (r *Remote) Check(ctx context.Context) (Status, error) {
	if !r.busy.TryLock() {
		return r.snapshot(), ErrBusy
	}
	defer r.busy.Unlock()
	err := r.check(ctx)
	r.refreshLocal(ctx)
	return r.snapshot(), err
}

// Publish publishes the local changes with message, then looks at both sides again. hold
// runs it with the data's writes held (the store's HoldWrites).
func (r *Remote) Publish(ctx context.Context, message string, hold func(func() error) error) (Status, error) {
	if !r.busy.TryLock() {
		return r.snapshot(), ErrBusy
	}
	defer r.busy.Unlock()
	err := hold(func() error {
		_, err := r.action(ctx, "publish", r.cfg.Publish, message)
		return r.recover(ctx, err)
	})
	// look at the remote again even after a failure: it may have moved (a conflict)
	if cerr := r.check(ctx); err == nil {
		err = cerr
	}
	r.record(err)
	r.refreshLocal(ctx)
	return r.snapshot(), err
}

// Pull downloads the remote changes, then looks at both sides again. exclusive runs it with
// the data's reads and writes waiting (the store's Exclusive).
func (r *Remote) Pull(ctx context.Context, exclusive func(func() error) error) (Status, error) {
	if !r.busy.TryLock() {
		return r.snapshot(), ErrBusy
	}
	defer r.busy.Unlock()
	err := exclusive(func() error {
		_, err := r.action(ctx, "pull", r.cfg.Pull, "")
		return r.recover(ctx, err)
	})
	// look at the remote again even after a failure: it may have moved (a conflict)
	if cerr := r.check(ctx); err == nil {
		err = cerr
	}
	r.record(err)
	r.refreshLocal(ctx)
	return r.snapshot(), err
}

// recover runs the recover action after a failed publish or pull, and marks the error as
// undone when it succeeds. A failing recover is reported with the error it followed.
func (r *Remote) recover(ctx context.Context, err error) error {
	var ae *ActionError
	if err == nil || len(r.cfg.Recover) == 0 || !errors.As(err, &ae) {
		return err
	}
	if _, rerr := r.action(ctx, "recover", r.cfg.Recover, ""); rerr != nil {
		ae.Output += " | " + rerr.Error()
		return ae
	}
	ae.Undone = true
	return ae
}

// refreshLocal runs ready and, when ready, changes. Called with busy held.
func (r *Remote) refreshLocal(ctx context.Context) {
	_, err := r.action(ctx, "ready", r.cfg.Ready, "")
	ready := err == nil
	changes := 0
	if ready {
		if n, err := r.action(ctx, "changes", r.cfg.Changes, ""); err == nil {
			changes = n
		} else {
			r.record(err)
		}
	}
	r.mu.Lock()
	r.last.Ready, r.last.Changes = ready, changes
	r.mu.Unlock()
}

// check runs incoming and keeps its count. Called with busy held.
func (r *Remote) check(ctx context.Context) error {
	n, err := r.action(ctx, "incoming", r.cfg.Incoming, "")
	r.record(err)
	if err != nil {
		return err
	}
	now := r.now()
	r.mu.Lock()
	r.last.Incoming, r.last.CheckedAt = n, &now
	r.mu.Unlock()
	return nil
}

// record keeps the last error to show it, or clears it after a success.
func (r *Remote) record(err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.last.Error = ""
	if err != nil {
		r.last.Error = err.Error()
	}
}

func (r *Remote) snapshot() Status {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.last
}

// action runs the steps of an action in order, within the configured time, and counts the
// non-empty lines they print. A step that may fail does not stop it.
func (r *Remote) action(ctx context.Context, name string, steps []config.Step, message string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, r.cfg.TimeoutDuration())
	defer cancel()
	lines := 0
	for _, st := range steps {
		args := make([]string, len(st.Run))
		for i, a := range st.Run {
			args[i] = strings.ReplaceAll(a, config.MessagePlaceholder, message)
		}
		stdout, output, err := r.run(ctx, r.cfg.Dir, args)
		if ctx.Err() == context.DeadlineExceeded {
			return 0, &ActionError{Action: name, Step: args, Err: fmt.Errorf("timed out after %s", r.cfg.TimeoutDuration()), Output: tail(output, outputLimit)}
		}
		if err != nil {
			if st.MayFail {
				continue
			}
			return 0, &ActionError{Action: name, Step: args, Err: err, Output: tail(output, outputLimit)}
		}
		lines += countLines(stdout)
	}
	return lines, nil
}

// outputLimit is how much of a failed command's output is kept: the end, where tools write
// what went wrong, with room for hints written after it.
const outputLimit = 1500

func countLines(s string) int {
	n := 0
	for _, line := range strings.Split(s, "\n") {
		if strings.TrimSpace(line) != "" {
			n++
		}
	}
	return n
}

func tail(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return "…" + s[len(s)-n:]
}

// execute runs a command without a shell and without input: it cannot wait for a password.
func execute(ctx context.Context, dir string, args []string) (string, string, error) {
	cmd := exec.CommandContext(ctx, args[0], args[1:]...)
	cmd.Dir = dir
	var stdout, combined bytes.Buffer
	// stdout and stderr are copied by two goroutines: both write to combined, one at a time
	all := &lockedWriter{w: &combined}
	cmd.Stdout = io.MultiWriter(&stdout, all)
	cmd.Stderr = all
	// after a timeout, do not wait for children that keep the output open
	cmd.WaitDelay = 2 * time.Second
	err := cmd.Run()
	return stdout.String(), combined.String(), err
}

// lockedWriter lets two goroutines write to the same writer.
type lockedWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func (l *lockedWriter) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.w.Write(p)
}
