package phone

import (
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestCertificateIsMadeKeptAndRenewed(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC)
	home := []net.IP{net.ParseIP("192.168.1.34").To4()}

	first, err := LoadCertificate(dir, home, "desktop", now)
	require.Nil(t, err)
	assert.True(t, first.Renewed)
	leaf := first.TLS.Leaf
	assert.Equal(t, "desktop", leaf.DNSNames[1])
	assert.True(t, leaf.IPAddresses[1].Equal(home[0]), "names the address")
	assert.Equal(t, 95, len(first.Fingerprint), "32 pairs and their colons")

	again, err := LoadCertificate(dir, home, "desktop", now.Add(24*time.Hour))
	require.Nil(t, err)
	assert.False(t, again.Renewed, "kept while it fits")
	assert.Equal(t, first.Fingerprint, again.Fingerprint)

	moved, err := LoadCertificate(dir, []net.IP{net.ParseIP("192.168.1.50").To4()}, "desktop", now)
	require.Nil(t, err)
	assert.True(t, moved.Renewed, "a new address the certificate does not name")
	assert.NotEqual(t, first.Fingerprint, moved.Fingerprint)

	late, err := LoadCertificate(dir, nil, "desktop", moved.NotAfter.Add(-10*24*time.Hour))
	require.Nil(t, err)
	assert.True(t, late.Renewed, "about to expire")

	require.Nil(t, os.WriteFile(filepath.Join(dir, "cert.pem"), []byte("damaged"), 0o644))
	damaged, err := LoadCertificate(dir, nil, "desktop", now)
	require.Nil(t, err)
	assert.True(t, damaged.Renewed, "a damaged pair is replaced")
}
