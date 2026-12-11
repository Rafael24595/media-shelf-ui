package phone

import (
	"testing"

	"github.com/Rafael24595/go-assert/assert"
)

func TestServerLogSaysAHandshakeErrorOncePerAddress(t *testing.T) {
	var out []string
	l := NewServerLog(func(s string) { out = append(out, s) })
	write := func(s string) { _, _ = l.Write([]byte(s)) }
	write("http: TLS handshake error from 192.168.0.20:59366: remote error: tls: unknown certificate\n")
	write("http: TLS handshake error from 192.168.0.20:59380: remote error: tls: unknown certificate\n")
	write("http: TLS handshake error from 192.168.0.21:41162: EOF\nhttp: TLS handshake error from 192.168.0.21:41164: EOF\n")
	write("http: panic serving 192.168.0.20:1: boom\n")
	assert.Equal(t, 3, len(out))
	assert.Inside(t, "192.168.0.20 ended a secure connection (remote error: tls: unknown certificate)", out[0])
	assert.Inside(t, "192.168.0.21 ended a secure connection (EOF)", out[1])
	assert.Equal(t, "http: panic serving 192.168.0.20:1: boom", out[2], "every other line is passed on")
}
