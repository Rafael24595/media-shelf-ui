package phone

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	certLifetime = 2 * 365 * 24 * time.Hour
	renewBefore  = 30 * 24 * time.Hour
)

// Certificate is the listener's self-signed certificate.
type Certificate struct {
	TLS         tls.Certificate
	Fingerprint string // SHA-256 of the certificate, in hexadecimal pairs: AB:CD:…
	NotAfter    time.Time
	Renewed     bool // made now, not read from the folder
}

// LoadCertificate reads the certificate and key kept in dir, or makes and keeps new ones
// when there are none, when they expire within 30 days or when they do not name every
// address in ips. host is the computer's name, named too.
func LoadCertificate(dir string, ips []net.IP, host string, now time.Time) (*Certificate, error) {
	certPath, keyPath := filepath.Join(dir, "cert.pem"), filepath.Join(dir, "key.pem")
	if c, err := readCertificate(certPath, keyPath); err == nil && fits(c, ips, now) {
		return c, nil
	}
	// none, damaged, about to expire or not naming an address: a new one
	return makeCertificate(certPath, keyPath, ips, host, now)
}

func readCertificate(certPath, keyPath string) (*Certificate, error) {
	pair, err := tls.LoadX509KeyPair(certPath, keyPath)
	if err != nil {
		return nil, err
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, err
	}
	pair.Leaf = leaf
	return &Certificate{TLS: pair, Fingerprint: fingerprint(leaf.Raw), NotAfter: leaf.NotAfter}, nil
}

// fits tells whether a certificate is still good for these addresses.
func fits(c *Certificate, ips []net.IP, now time.Time) bool {
	if now.Add(renewBefore).After(c.NotAfter) {
		return false
	}
	for _, ip := range ips {
		named := false
		for _, have := range c.TLS.Leaf.IPAddresses {
			named = named || have.Equal(ip)
		}
		if !named {
			return false
		}
	}
	return true
}

func makeCertificate(certPath, keyPath string, ips []net.IP, host string, now time.Time) (*Certificate, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))
	if err != nil {
		return nil, err
	}
	names := []string{"localhost"}
	if host != "" && host != "localhost" {
		names = append(names, host)
	}
	template := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "media-shelf-ui phone access", Organization: []string{"media-shelf"}},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              now.Add(certLifetime),
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		DNSNames:              names,
		IPAddresses:           append([]net.IP{net.IPv4(127, 0, 0, 1)}, ips...),
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(certPath), 0o700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return nil, fmt.Errorf("keeping the phone certificate's key: %w", err)
	}
	if err := os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644); err != nil {
		return nil, fmt.Errorf("keeping the phone certificate: %w", err)
	}
	c, err := readCertificate(certPath, keyPath)
	if err != nil {
		return nil, err
	}
	c.Renewed = true
	return c, nil
}

func fingerprint(der []byte) string {
	sum := sha256.Sum256(der)
	h := strings.ToUpper(hex.EncodeToString(sum[:]))
	pairs := make([]string, 0, len(sum))
	for i := 0; i < len(h); i += 2 {
		pairs = append(pairs, h[i:i+2])
	}
	return strings.Join(pairs, ":")
}
