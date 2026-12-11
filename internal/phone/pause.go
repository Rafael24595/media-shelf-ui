package phone

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// Pause is whether the phone's access is paused from the computer (ADR-0034). It is kept
// as a file that exists while paused, so the pause lasts across restarts.
type Pause struct {
	path   string
	mu     sync.RWMutex
	paused bool
}

// LoadPause reads whether the access was left paused.
func LoadPause(path string) (*Pause, error) {
	_, err := os.Stat(path)
	switch {
	case err == nil:
		return &Pause{path: path, paused: true}, nil
	case errors.Is(err, os.ErrNotExist):
		return &Pause{path: path}, nil
	default:
		return nil, err
	}
}

// Paused tells whether the access is paused.
func (p *Pause) Paused() bool {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.paused
}

// Set pauses or resumes the access, and keeps it.
func (p *Pause) Set(paused bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if paused {
		if err := os.MkdirAll(filepath.Dir(p.path), 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(p.path, nil, 0o600); err != nil {
			return err
		}
	} else if err := os.Remove(p.path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	p.paused = paused
	return nil
}
