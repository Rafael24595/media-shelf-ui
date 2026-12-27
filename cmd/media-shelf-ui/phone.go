package main

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	stdlog "log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/Rafael24595/go-log/log"

	"media-shelf-ui/internal/api"
	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/phone"
)

// phoneAccess is the phone's listener (ADR-0033, ADR-0034): what the computer's panel shows
// and changes (it is api.PhoneAccess) and what servePhone needs.
type phoneAccess struct {
	addr   string
	access phone.Access
	cert   *phone.Certificate
	hosts  []string // the Host values a phone may use
	urls   []string // what to open on the phone, one per private address
}

func (p *phoneAccess) Addresses() []string          { return p.urls }
func (p *phoneAccess) Code() string                 { return p.access.Codes.Current() }
func (p *phoneAccess) Fingerprint() string          { return p.cert.Fingerprint }
func (p *phoneAccess) AuthorityFingerprint() string { return p.cert.AuthorityFingerprint }
func (p *phoneAccess) Devices() []phone.Device      { return p.access.Devices.List() }
func (p *phoneAccess) Rename(id, name string) error { return p.access.Devices.Rename(id, name) }
func (p *phoneAccess) SignOut(id string) error      { return p.access.Devices.SignOut(id) }
func (p *phoneAccess) SignOutAll() error            { return p.access.Devices.SignOutAll() }
func (p *phoneAccess) Paused() bool                 { return p.access.Pause.Paused() }
func (p *phoneAccess) SetPaused(paused bool) error  { return p.access.Pause.Set(paused) }
func (p *phoneAccess) Renew() error {
	_, err := p.access.Codes.Renew()
	return err
}

// preparePhone reads or makes the phone listener's code and certificate, and reads the
// phones signed in and the pause, when it is configured; nil when it is off. They live in
// the folder phone-access next to the configuration file.
func preparePhone(c *config.Config) (*phoneAccess, error) {
	if !c.PhoneAccessOn() {
		return nil, nil
	}
	if c.Source == "" {
		return nil, errors.New("phone access needs a configuration file, to keep its code and certificate next to it")
	}
	_, port, err := net.SplitHostPort(c.PhoneAccess.Addr)
	if err != nil {
		return nil, fmt.Errorf("phone_access.addr: %w", err)
	}
	dir := filepath.Join(filepath.Dir(c.Source), "phone-access")
	codes, err := phone.LoadCodes(filepath.Join(dir, "code"))
	if err != nil {
		return nil, err
	}
	devices, err := phone.LoadDevices(filepath.Join(dir, "devices.json"))
	if err != nil {
		return nil, err
	}
	pause, err := phone.LoadPause(filepath.Join(dir, "paused"))
	if err != nil {
		return nil, err
	}
	ips := phone.PrivateIPv4s()
	host, _ := os.Hostname()
	cert, err := phone.LoadCertificate(dir, ips, host, time.Now())
	if err != nil {
		return nil, err
	}
	access := phone.Access{Codes: codes, Devices: devices, Pause: pause}
	p := &phoneAccess{addr: c.PhoneAccess.Addr, access: access, cert: cert, hosts: []string{"127.0.0.1", host}, urls: []string{}}
	for _, ip := range ips {
		p.hosts = append(p.hosts, ip.String())
		p.urls = append(p.urls, "https://"+net.JoinHostPort(ip.String(), port)+"/")
	}
	return p, nil
}

// servePhone starts the phone's encrypted listener in front of handler and stops it when
// ctx ends.
func servePhone(ctx context.Context, p *phoneAccess, handler http.Handler) error {
	guard := phone.NewGuard(handler, api.PhoneAllows, p.access, p.hosts, "/phone.html")
	guard.Authority = p.cert.Authority
	server := &http.Server{
		Addr:              p.addr,
		Handler:           guard,
		TLSConfig:         &tls.Config{Certificates: []tls.Certificate{p.cert.TLS}, MinVersion: tls.VersionTLS12},
		ReadHeaderTimeout: 10 * time.Second,
		ErrorLog:          stdlog.New(phone.NewServerLog(func(line string) { log.Warningf("phone access: %s", line) }), "", 0),
	}
	listener, err := net.Listen("tcp", p.addr)
	if err != nil {
		return fmt.Errorf("phone access: %w", err)
	}
	go func() {
		if err := server.ServeTLS(listener, "", ""); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Errorf("phone access stopped: %v", err)
		}
	}()
	go func() {
		<-ctx.Done()
		stop, cancel := context.WithTimeout(context.Background(), shutdownGrace)
		defer cancel()
		_ = server.Shutdown(stop)
		if err := p.access.Devices.Flush(); err != nil {
			log.Warningf("phone access: keeping when the phones were last seen: %v", err)
		}
	}()
	switch {
	case p.cert.NewAuthority:
		log.Messagef("phone access: new home network authority; install it on the phone from %s (ADR-0057)", phone.AuthorityPath)
	case p.cert.Renewed:
		log.Messagef("phone access: new certificate, signed by the home network authority")
	}
	if len(p.urls) == 0 {
		log.Warningf("phone access: no private address found; is the computer on the home network?")
	}
	for _, u := range p.urls {
		log.Messagef("phone access: %s", u)
	}
	log.Messagef("phone access: certificate %s", p.cert.Fingerprint)
	log.Messagef("phone access: authority %s", p.cert.AuthorityFingerprint)
	log.Messagef("phone access: the code and its QR are in Phone access, on the computer")
	if p.access.Pause.Paused() {
		log.Warningf("phone access: paused; resume it in Phone access, on the computer")
	}
	return nil
}
