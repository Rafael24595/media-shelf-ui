package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// Sync publishes the data to a remote copy and fetches its changes (ADR-0014). Like the
// notifiers it knows no tool: each action is a list of commands run in Dir without a shell,
// in order, stopping at the first that fails (unless it may fail).
//
//   - ready: exits with 0 when the folder can be synced (otherwise the UI offers nothing);
//   - changes: every non-empty line it prints is a local change not published yet;
//   - incoming: every non-empty line it prints is a remote change not downloaded yet
//     (it may fetch first: it runs every few minutes, not on each page);
//   - publish: publishes the local changes ("{message}" in an argument is replaced by a
//     summary written by the UI);
//   - pull: downloads the remote changes; only offered when there are no local ones;
//   - recover (optional): runs when publish or pull fails, to leave the folder as it was
//     before (a git rebase stopped by a conflict must be aborted, or the data files keep
//     the conflict markers).
type Sync struct {
	Dir      string `json:"dir"`
	Ready    []Step `json:"ready"`
	Changes  []Step `json:"changes"`
	Incoming []Step `json:"incoming"`
	Publish  []Step `json:"publish"`
	Pull     []Step `json:"pull"`
	Recover  []Step `json:"recover,omitempty"`
	Timeout  int    `json:"timeout_seconds,omitempty"` // per action; default 120
}

// MessagePlaceholder in a publish argument is replaced by the summary of the changes.
const MessagePlaceholder = "{message}"

// Step is one command: written as its arguments (["git", "push"]), or as an object when it
// may fail without stopping the action ({"run": ["git", "commit", …], "may_fail": true}).
type Step struct {
	Run     []string `json:"run"`
	MayFail bool     `json:"may_fail,omitempty"`
}

// UnmarshalJSON reads both forms of a step.
func (s *Step) UnmarshalJSON(data []byte) error {
	var args []string
	if json.Unmarshal(data, &args) == nil {
		*s = Step{Run: args}
		return nil
	}
	type plain Step
	var p plain
	if err := json.Unmarshal(data, &p); err != nil {
		return errors.New("a step is a list of arguments or {\"run\": [...], \"may_fail\": true}")
	}
	*s = Step(p)
	return nil
}

// MarshalJSON writes a step in its short form when it can.
func (s Step) MarshalJSON() ([]byte, error) {
	if !s.MayFail {
		return json.Marshal(s.Run)
	}
	type plain Step
	return json.Marshal(plain(s))
}

// TimeoutDuration is the time limit of one action.
func (s Sync) TimeoutDuration() time.Duration {
	if s.Timeout > 0 {
		return time.Duration(s.Timeout) * time.Second
	}
	return 2 * time.Minute
}

func checkSync(s *Sync) error {
	if s == nil {
		return nil
	}
	if s.Dir == "" {
		return errors.New("sync: dir is required")
	}
	if s.Timeout < 0 {
		return errors.New("sync: timeout_seconds must be positive")
	}
	actions := []struct {
		name  string
		steps []Step
	}{{"ready", s.Ready}, {"changes", s.Changes}, {"incoming", s.Incoming}, {"publish", s.Publish}, {"pull", s.Pull}, {"recover", s.Recover}}
	for _, a := range actions {
		if len(a.steps) == 0 && a.name != "recover" {
			return fmt.Errorf("sync: %s needs at least one command", a.name)
		}
		for i, st := range a.steps {
			if len(st.Run) == 0 || st.Run[0] == "" {
				return fmt.Errorf("sync: %s[%d] has no command", a.name, i)
			}
		}
	}
	return nil
}
