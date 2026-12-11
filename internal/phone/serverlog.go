package phone

import (
	"net"
	"regexp"
	"strings"
	"sync"
)

// handshakeError is how net/http logs a failed TLS handshake.
var handshakeError = regexp.MustCompile(`^http: TLS handshake error from (\S+): (.*)$`)

// ServerLog is the phone listener's error log. A browser that has not trusted the
// self-signed certificate ends many handshakes, every few seconds and on every new
// connection (ADR-0033): ServerLog says it once per address, and passes every other line on.
type ServerLog struct {
	emit func(string)

	mu   sync.Mutex
	told map[string]bool
}

// NewServerLog writes, through emit, what is worth reading of the listener's log.
func NewServerLog(emit func(string)) *ServerLog {
	return &ServerLog{emit: emit, told: map[string]bool{}}
}

func (l *ServerLog) Write(p []byte) (int, error) {
	for _, line := range strings.Split(strings.TrimRight(string(p), "\n"), "\n") {
		l.line(line)
	}
	return len(p), nil
}

func (l *ServerLog) line(line string) {
	m := handshakeError.FindStringSubmatch(line)
	if m == nil {
		l.emit(line)
		return
	}
	host := m[1]
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	l.mu.Lock()
	told := l.told[host]
	l.told[host] = true
	l.mu.Unlock()
	if !told {
		l.emit("a browser at " + host + " ended a secure connection (" + m[2] + "); " +
			"browsers that have not trusted the certificate do so often, so this is said once per address")
	}
}
