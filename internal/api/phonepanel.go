package api

import (
	"net/http"
	"slices"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/phone"
	"media-shelf-ui/internal/qr"
)

// PhoneAccess is the phone's listener as the computer's panel shows it (ADR-0033). These
// routes are the computer's only: the phone never sees its own code.
type PhoneAccess interface {
	Addresses() []string // what to open on the phone: https://<private address>:<port>/
	Code() string        // the current code, without separators
	Fingerprint() string // the certificate's SHA-256
	Renew() error        // a new code, which signs out every phone
}

// phoneResponse is GET /api/phone.
type phoneResponse struct {
	On          bool     `json:"on"`
	Addresses   []string `json:"addresses"`
	Code        string   `json:"code,omitempty"`        // in groups: K7M2-P9XQ-4DTR
	Fingerprint string   `json:"fingerprint,omitempty"` // AB:CD:…
}

func (s *server) phoneStatus() phoneResponse {
	if s.phone == nil {
		return phoneResponse{Addresses: []string{}}
	}
	return phoneResponse{On: true, Addresses: s.phone.Addresses(), Code: phone.FormatCode(s.phone.Code()), Fingerprint: s.phone.Fingerprint()}
}

func (s *server) phoneGet(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return result.JsonOk(s.phoneStatus())
}

func (s *server) phoneRenew(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	if s.phone == nil {
		return result.JsonErr(http.StatusNotFound, errorResponse{Error: "phone access is off"})
	}
	if err := s.phone.Renew(); err != nil {
		return failure(err)
	}
	return result.JsonOk(s.phoneStatus())
}

// phoneQR is the QR code of an address with the code: https://…/#code=… The code goes in
// the fragment, which the phone's browser does not send; its page gives it once.
func (s *server) phoneQR(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	address := r.URL.Query().Get("address")
	if s.phone == nil || !slices.Contains(s.phone.Addresses(), address) {
		return result.JsonErr(http.StatusNotFound, errorResponse{Error: "not an address of the phone access"})
	}
	code, err := qr.Encode(address + "#code=" + phone.FormatCode(s.phone.Code()))
	if err != nil {
		return failure(err)
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	_, _ = w.Write([]byte(code.SVG()))
	return result.Continue()
}
