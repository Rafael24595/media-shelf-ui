// Package phone is the phone's access to the server on the home network (ADR-0033): the
// code a phone gives once, the self-signed certificate of its encrypted listener, the
// addresses to open and the guard in front of the API, which lets a phone in with the code
// and only to the routes the API opens to it.
//
// What the server keeps for it lives in one folder next to the configuration file
// (phone-access/): the code, the certificate and its key.
package phone

import (
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// alphabet are the characters of a code: digits and capitals without 0, 1, I and O, which
// read alike. 32 of them: 5 bits each, 60 bits for a code of 12.
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

const codeLength = 12

// NewCode returns a random code, without separators.
func NewCode() (string, error) {
	raw := make([]byte, codeLength)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	out := make([]byte, codeLength)
	for i, b := range raw {
		out[i] = alphabet[int(b)%len(alphabet)] // 256 is a multiple of 32: no bias
	}
	return string(out), nil
}

// FormatCode shows a code in groups of four: K7M2-P9XQ-4DTR.
func FormatCode(code string) string {
	var parts []string
	for i := 0; i < len(code); i += 4 {
		parts = append(parts, code[i:min(i+4, len(code))])
	}
	return strings.Join(parts, "-")
}

// NormalizeCode reads a code as typed: any case, with or without separators or spaces.
func NormalizeCode(typed string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(typed) {
		if r != '-' && r != ' ' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// Codes keeps the current code in a file, made when there is none.
type Codes struct {
	path string
	mu   sync.RWMutex
	code string
}

// LoadCodes reads the code kept in path, or makes one and keeps it there.
func LoadCodes(path string) (*Codes, error) {
	c := &Codes{path: path}
	raw, err := os.ReadFile(path)
	switch {
	case err == nil && validCode(strings.TrimSpace(string(raw))):
		c.code = strings.TrimSpace(string(raw))
		return c, nil
	case err != nil && !errors.Is(err, os.ErrNotExist):
		return nil, err
	}
	if _, err := c.Renew(); err != nil {
		return nil, err
	}
	return c, nil
}

func validCode(code string) bool {
	if len(code) != codeLength {
		return false
	}
	for _, r := range code {
		if !strings.ContainsRune(alphabet, r) {
			return false
		}
	}
	return true
}

// Current is the code in use.
func (c *Codes) Current() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.code
}

// Matches tells, in constant time, whether a code (as typed) is the current one.
func (c *Codes) Matches(typed string) bool {
	given := NormalizeCode(typed)
	current := c.Current()
	return len(given) == len(current) && subtle.ConstantTimeCompare([]byte(given), []byte(current)) == 1
}

// Renew makes a new code and keeps it, which signs out every phone.
func (c *Codes) Renew() (string, error) {
	code, err := NewCode()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
		return "", err
	}
	if err := os.WriteFile(c.path, []byte(code+"\n"), 0o600); err != nil {
		return "", fmt.Errorf("keeping the phone code: %w", err)
	}
	c.mu.Lock()
	c.code = code
	c.mu.Unlock()
	return code, nil
}
