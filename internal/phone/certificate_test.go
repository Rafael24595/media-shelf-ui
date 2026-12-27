package phone

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"math/big"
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

// The local authority (ADR-0057): kept, signing the certificate, renewed apart from it, and
// vouching for the home network only.
func TestTheAuthoritySignsTheCertificateForTheHomeNetworkOnly(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	home := []net.IP{net.ParseIP("192.168.1.34").To4()}

	c, err := LoadCertificate(dir, home, "desktop", now)
	require.Nil(t, err)
	assert.True(t, c.NewAuthority)
	ca, err := x509.ParseCertificate(c.Authority)
	require.Nil(t, err)
	assert.True(t, ca.IsCA)
	assert.True(t, ca.MaxPathLenZero)
	assert.DeepEqual(t, []string{"localhost", "desktop"}, ca.PermittedDNSDomains)
	assert.True(t, ca.PermittedDNSDomainsCritical)
	assert.Equal(t, 95, len(c.AuthorityFingerprint))

	roots := x509.NewCertPool()
	roots.AddCert(ca)
	for _, name := range []string{"192.168.1.34", "127.0.0.1", "localhost", "desktop"} {
		_, err := c.TLS.Leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: name, CurrentTime: now})
		assert.Nil(t, err, "trusted for "+name)
	}

	// a certificate it signed for anything else, as with a stolen key, is refused
	caKey, err := tls.LoadX509KeyPair(filepath.Join(dir, "ca.pem"), filepath.Join(dir, "ca-key.pem"))
	require.Nil(t, err)
	for _, outside := range []struct {
		dns string
		ip  net.IP
	}{{"bank.example", nil}, {"", net.ParseIP("8.8.8.8")}} {
		key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		tpl := &x509.Certificate{SerialNumber: big.NewInt(7), NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour),
			ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
		name := outside.dns
		if outside.ip != nil {
			tpl.IPAddresses = []net.IP{outside.ip}
			name = outside.ip.String()
		} else {
			tpl.DNSNames = []string{outside.dns}
		}
		der, err := x509.CreateCertificate(rand.Reader, tpl, ca, &key.PublicKey, caKey.PrivateKey)
		require.Nil(t, err)
		forged, _ := x509.ParseCertificate(der)
		_, err = forged.Verify(x509.VerifyOptions{Roots: roots, DNSName: name, CurrentTime: now})
		assert.NotNil(t, err, "refused for "+name)
	}

	// a new address: a new certificate, the same authority
	moved, err := LoadCertificate(dir, []net.IP{net.ParseIP("10.0.0.8").To4()}, "desktop", now)
	require.Nil(t, err)
	assert.True(t, moved.Renewed)
	assert.False(t, moved.NewAuthority, "installed once on the phone, it stays good")
	assert.Equal(t, c.AuthorityFingerprint, moved.AuthorityFingerprint)

	// another name for the computer: a new authority, its name being in the constraints
	renamed, err := LoadCertificate(dir, home, "laptop", now)
	require.Nil(t, err)
	assert.True(t, renamed.NewAuthority)
	assert.True(t, renamed.Renewed, "signed by the new one")

	// a certificate of the old self-signed kind (ADR-0033) is replaced by one the authority signs
	old := t.TempDir()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(9), NotBefore: now.Add(-time.Hour), NotAfter: now.Add(700 * 24 * time.Hour),
		IPAddresses: home, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	require.Nil(t, err)
	require.Nil(t, keep(filepath.Join(old, "cert.pem"), filepath.Join(old, "key.pem"), der, key))
	upgraded, err := LoadCertificate(old, home, "desktop", now)
	require.Nil(t, err)
	assert.True(t, upgraded.Renewed)
	assert.True(t, upgraded.NewAuthority)
	upCA, _ := x509.ParseCertificate(upgraded.Authority)
	assert.Nil(t, upgraded.TLS.Leaf.CheckSignatureFrom(upCA))
}
