package phone

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	authorityLifetime = 10 * 365 * 24 * time.Hour
	certLifetime      = 365 * 24 * time.Hour
	renewBefore       = 30 * 24 * time.Hour
)

// privateRanges are the networks the authority may vouch for (ADR-0057): the private IPv4
// ranges and the computer itself.
var privateRanges = []string{"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8"}

// Certificate is the listener's certificate and the local authority that signed it
// (ADR-0057).
type Certificate struct {
	TLS         tls.Certificate
	Fingerprint string // SHA-256 of the certificate, in hexadecimal pairs: AB:CD:…
	NotAfter    time.Time
	Renewed     bool // made now, not read from the folder

	Authority            []byte // the authority's certificate, DER: what the phone installs
	AuthorityFingerprint string
	NewAuthority         bool // made now: phones must install it again
}

// LoadCertificate reads the authority and the certificate kept in dir, or makes and keeps
// new ones: a new authority when there is none, when it is about to expire or when it cannot
// vouch for host (the computer's name, which is in its constraints); a new certificate when
// there is none, when it is about to expire, when it does not name every address in ips or
// when another authority signed it.
func LoadCertificate(dir string, ips []net.IP, host string, now time.Time) (*Certificate, error) {
	caPath, caKeyPath := filepath.Join(dir, "ca.pem"), filepath.Join(dir, "ca-key.pem")
	ca, caKey, err := readAuthority(caPath, caKeyPath)
	newAuthority := false
	if err != nil || !authorityFits(ca, host, now) {
		if ca, caKey, err = makeAuthority(caPath, caKeyPath, host, now); err != nil {
			return nil, err
		}
		newAuthority = true
	}
	certPath, keyPath := filepath.Join(dir, "cert.pem"), filepath.Join(dir, "key.pem")
	c, err := readCertificate(certPath, keyPath)
	if err != nil || !fits(c, ips, now) || !signedBy(c, ca) {
		// none, damaged, about to expire, not naming an address or of another authority
		if c, err = makeCertificate(certPath, keyPath, ca, caKey, ips, host, now); err != nil {
			return nil, err
		}
		c.Renewed = true
	}
	c.Authority = ca.Raw
	c.AuthorityFingerprint = fingerprint(ca.Raw)
	c.NewAuthority = newAuthority
	return c, nil
}

func readAuthority(certPath, keyPath string) (*x509.Certificate, *ecdsa.PrivateKey, error) {
	certPEM, err := os.ReadFile(certPath)
	if err != nil {
		return nil, nil, err
	}
	keyPEM, err := os.ReadFile(keyPath)
	if err != nil {
		return nil, nil, err
	}
	cb, _ := pem.Decode(certPEM)
	kb, _ := pem.Decode(keyPEM)
	if cb == nil || kb == nil {
		return nil, nil, errors.New("damaged authority")
	}
	ca, err := x509.ParseCertificate(cb.Bytes)
	if err != nil {
		return nil, nil, err
	}
	key, err := x509.ParseECPrivateKey(kb.Bytes)
	if err != nil {
		return nil, nil, err
	}
	if !key.PublicKey.Equal(ca.PublicKey) {
		return nil, nil, errors.New("the authority's key is not its own")
	}
	return ca, key, nil
}

// authorityFits tells whether the authority can still sign the listener's certificate: not
// about to expire, and vouching for the computer's name.
func authorityFits(ca *x509.Certificate, host string, now time.Time) bool {
	if !ca.IsCA || now.Add(renewBefore).After(ca.NotAfter) {
		return false
	}
	for _, n := range dnsNames(host) {
		permitted := false
		for _, p := range ca.PermittedDNSDomains {
			permitted = permitted || strings.EqualFold(p, n)
		}
		if !permitted {
			return false
		}
	}
	return true
}

// dnsNames are the names the listener answers to: localhost and the computer's name.
func dnsNames(host string) []string {
	names := []string{"localhost"}
	if host != "" && !strings.EqualFold(host, "localhost") {
		names = append(names, host)
	}
	return names
}

func makeAuthority(certPath, keyPath, host string, now time.Time) (*x509.Certificate, *ecdsa.PrivateKey, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	serial, err := newSerial()
	if err != nil {
		return nil, nil, err
	}
	var ranges []*net.IPNet
	for _, r := range privateRanges {
		_, n, err := net.ParseCIDR(r)
		if err != nil {
			return nil, nil, err
		}
		ranges = append(ranges, n)
	}
	template := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "media-shelf-ui home network authority", Organization: []string{"media-shelf"}},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              now.Add(authorityLifetime),
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign,
		BasicConstraintsValid: true,
		IsCA:                  true,
		MaxPathLenZero:        true,
		// it can vouch for the home network only (ADR-0057)
		PermittedDNSDomainsCritical: true,
		PermittedDNSDomains:         dnsNames(host),
		PermittedIPRanges:           ranges,
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return nil, nil, err
	}
	if err := keep(certPath, keyPath, der, key); err != nil {
		return nil, nil, fmt.Errorf("keeping the phone access authority: %w", err)
	}
	ca, err := x509.ParseCertificate(der)
	return ca, key, err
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

// signedBy tells whether the authority signed the certificate.
func signedBy(c *Certificate, ca *x509.Certificate) bool {
	return bytes.Equal(c.TLS.Leaf.RawIssuer, ca.RawSubject) && c.TLS.Leaf.CheckSignatureFrom(ca) == nil
}

func makeCertificate(certPath, keyPath string, ca *x509.Certificate, caKey *ecdsa.PrivateKey, ips []net.IP, host string, now time.Time) (*Certificate, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	serial, err := newSerial()
	if err != nil {
		return nil, err
	}
	notAfter := now.Add(certLifetime)
	if notAfter.After(ca.NotAfter) {
		notAfter = ca.NotAfter
	}
	template := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "media-shelf-ui phone access", Organization: []string{"media-shelf"}},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              notAfter,
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		DNSNames:              dnsNames(host),
		IPAddresses:           append([]net.IP{net.IPv4(127, 0, 0, 1)}, ips...),
	}
	der, err := x509.CreateCertificate(rand.Reader, template, ca, &key.PublicKey, caKey)
	if err != nil {
		return nil, err
	}
	if err := keep(certPath, keyPath, der, key); err != nil {
		return nil, fmt.Errorf("keeping the phone certificate: %w", err)
	}
	return readCertificate(certPath, keyPath)
}

// keep writes a certificate and its key, the key readable by the owner only.
func keep(certPath, keyPath string, der []byte, key *ecdsa.PrivateKey) error {
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(certPath), 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return err
	}
	return os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644)
}

func newSerial() (*big.Int, error) {
	return rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 127))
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
