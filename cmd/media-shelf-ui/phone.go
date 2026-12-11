package main

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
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

// phoneAccess is the phone's listener as started (ADR-0033).
type phoneAccess struct {
	codes *phone.Codes
	cert  *phone.Certificate
	urls  []string // what to open on the phone, one per private address
}

// startPhone starts the phone's encrypted listener in front of handler, when it is
// configured, and stops it when ctx ends. Its code, certificate and key live in the folder
// phone-access next to the configuration file.
func startPhone(ctx context.Context, c *config.Config, handler http.Handler) (*phoneAccess, error) {
	if !c.PhoneAccessOn() {
		return nil, nil
	}
	if c.Source == "" {
		return nil, errors.New("phone access needs a configuration file, to keep its code and certificate next to it")
	}
	dir := filepath.Join(filepath.Dir(c.Source), "phone-access")
	codes, err := phone.LoadCodes(filepath.Join(dir, "code"))
	if err != nil {
		return nil, err
	}
	ips := phone.PrivateIPv4s()
	host, _ := os.Hostname()
	cert, err := phone.LoadCertificate(dir, ips, host, time.Now())
	if err != nil {
		return nil, err
	}
	_, port, err := net.SplitHostPort(c.PhoneAccess.Addr)
	if err != nil {
		return nil, fmt.Errorf("phone_access.addr: %w", err)
	}
	hosts := []string{"127.0.0.1", host}
	p := &phoneAccess{codes: codes, cert: cert}
	for _, ip := range ips {
		hosts = append(hosts, ip.String())
		p.urls = append(p.urls, "https://"+net.JoinHostPort(ip.String(), port)+"/")
	}
	server := &http.Server{
		Addr:              c.PhoneAccess.Addr,
		Handler:           phone.NewGuard(handler, api.PhoneAllows, codes, hosts, "/phone.html"),
		TLSConfig:         &tls.Config{Certificates: []tls.Certificate{cert.TLS}, MinVersion: tls.VersionTLS12},
		ReadHeaderTimeout: 10 * time.Second,
	}
	listener, err := net.Listen("tcp", c.PhoneAccess.Addr)
	if err != nil {
		return nil, fmt.Errorf("phone access: %w", err)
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
	}()
	if cert.Renewed {
		log.Messagef("phone access: new certificate; phones will warn once more about it")
	}
	if len(p.urls) == 0 {
		log.Warningf("phone access: no private address found; is the computer on the home network?")
	}
	for _, u := range p.urls {
		log.Messagef("phone access: %s", u)
	}
	log.Messagef("phone access: certificate %s", cert.Fingerprint)
	return p, nil
}
