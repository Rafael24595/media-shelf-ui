// Package logging sets up the application logger on top of go-log (ADR-0010).
//
// The rest of the code logs through the go-log package functions
// (log.Messagef, log.Warningf, log.Errorf, ...). Records written before Start
// are buffered by go-log and flushed into the configured logger, so nothing
// logged during start-up is lost.
package logging

import (
	"context"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-log/log/provider/console"
	"github.com/Rafael24595/go-log/log/provider/file"
	"github.com/Rafael24595/go-log/log/provider/multi"
)

// Session names the log files: log-<Session>-<timestamp>.log.
const Session = "media-shelf-ui"

// Provider returns the go-log provider for a log folder: the console always,
// plus one text file per run inside dir when dir is not empty.
func Provider(dir string) log.Provider {
	if dir == "" {
		return console.New()
	}
	return multi.New(
		console.New(),
		file.FileProvider{Path: dir, Session: Session},
	)
}

// Start installs the global logger and returns the folder the log files go to
// ("" for console only). When the folder cannot be used it falls back to the
// console and says so, instead of failing the start-up.
// Call Stop before the process exits so buffered records are written.
func Start(dir string) (string, error) {
	// The logger is closed explicitly by Stop, so it gets a context that is never cancelled.
	err := log.DefaultFromProvider(context.Background(), Provider(dir))
	if err == nil || dir == "" {
		return dir, err
	}
	if fallback := log.DefaultFromProvider(context.Background(), console.New()); fallback != nil {
		return "", fallback
	}
	log.Warningf("log folder not usable, logging to the console only: %v", err)
	return "", nil
}

// Stop writes the pending records and closes the logger. It is safe to call more than once.
func Stop() {
	_ = log.OnClose() // go-log already reports the error on stderr
}
