// Package notify tells a configured reviewer about a review request (ADR-0008). It knows no
// reviewer: what runs, or which URL is called, comes only from the configuration file.
package notify

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"strings"
	"time"

	"media-shelf-ui/internal/config"
)

// Placeholder in a command argument, replaced by the request file's path.
const Placeholder = "{request}"

// Send runs the notifier for a request and reports whether it succeeded, with a short
// message (the end of the command's output, or the HTTP status).
func Send(ctx context.Context, n config.Notifier, requestPath string, body []byte) (bool, string) {
	ctx, cancel := context.WithTimeout(ctx, n.TimeoutDuration())
	defer cancel()
	if len(n.Command) > 0 {
		args := make([]string, len(n.Command))
		for i, a := range n.Command {
			args[i] = strings.ReplaceAll(a, Placeholder, requestPath)
		}
		cmd := exec.CommandContext(ctx, args[0], args[1:]...)
		cmd.Stdin = bytes.NewReader(body)
		// after a timeout, do not wait for children that keep the output open
		cmd.WaitDelay = 2 * time.Second
		out, err := cmd.CombinedOutput()
		msg := tail(strings.TrimSpace(string(out)), 500)
		if ctx.Err() == context.DeadlineExceeded {
			return false, fmt.Sprintf("timed out after %s. %s", n.TimeoutDuration(), msg)
		}
		if err != nil {
			return false, strings.TrimSpace(err.Error() + ". " + msg)
		}
		return true, msg
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, n.URL, bytes.NewReader(body))
	if err != nil {
		return false, err.Error()
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return false, err.Error()
	}
	defer func() { _ = resp.Body.Close() }() // a response body: nothing to lose
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	msg := strings.TrimSpace(resp.Status + " " + tail(strings.TrimSpace(string(b)), 300))
	return resp.StatusCode >= 200 && resp.StatusCode < 300, msg
}

func tail(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return "…" + s[len(s)-n:]
}
