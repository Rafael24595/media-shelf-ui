package api

import (
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/phone"
	"media-shelf-ui/internal/qr"
)

// PhoneAccess is the phone's listener as the computer's panel shows and changes it
// (ADR-0033, ADR-0034). These routes are the computer's only: the phone never sees its own
// code nor the other phones.
type PhoneAccess interface {
	Addresses() []string          // what to open on the phone: https://<private address>:<port>/
	Code() string                 // the current code, without separators
	Fingerprint() string          // the certificate's SHA-256
	AuthorityFingerprint() string // the local authority's SHA-256 (ADR-0057)
	Renew() error                 // a new code; the phones signed in stay in
	Devices() []phone.Device
	Rename(id, name string) error
	SignOut(id string) error
	SignOutAll() error
	Paused() bool
	SetPaused(paused bool) error
}

// phoneResponse is GET /api/phone.
type phoneResponse struct {
	On          bool             `json:"on"`
	Addresses   []string         `json:"addresses"`
	Code        string           `json:"code,omitempty"`        // in groups: K7M2-P9XQ-4DTR
	Fingerprint string           `json:"fingerprint,omitempty"` // AB:CD:…
	Authority   string           `json:"authority,omitempty"`   // the local authority's fingerprint, AB:CD:…
	Paused      bool             `json:"paused"`
	Devices     []deviceResponse `json:"devices"` // the last seen first
}

// deviceResponse is a phone signed in, without its key's hash.
type deviceResponse struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	SignedIn time.Time `json:"signed_in"`
	LastSeen time.Time `json:"last_seen"`
	Address  string    `json:"address"`
}

// renameBody is PATCH /api/phone/devices/{id}.
type renameBody struct {
	Name string `json:"name"`
}

func (s *server) phoneStatus() phoneResponse {
	if s.phone == nil {
		return phoneResponse{Addresses: []string{}, Devices: []deviceResponse{}}
	}
	devices := []deviceResponse{}
	for _, d := range s.phone.Devices() {
		devices = append(devices, deviceResponse{ID: d.ID, Name: d.Name, SignedIn: d.SignedIn, LastSeen: d.LastSeen, Address: d.Address})
	}
	return phoneResponse{
		On: true, Addresses: s.phone.Addresses(), Code: phone.FormatCode(s.phone.Code()), Fingerprint: s.phone.Fingerprint(),
		Authority: s.phone.AuthorityFingerprint(),
		Paused:    s.phone.Paused(), Devices: devices,
	}
}

// phoneChange runs a change of the panel and answers with the new state.
func (s *server) phoneChange(change func(PhoneAccess) error) result.Result {
	if s.phone == nil {
		return phoneOff()
	}
	err := change(s.phone)
	switch {
	case errors.Is(err, phone.ErrNoDevice):
		return result.JsonErr(http.StatusNotFound, errorResponse{Error: "not found"})
	case errors.Is(err, phone.ErrBadName):
		return result.JsonErr(http.StatusBadRequest, errorResponse{Error: err.Error()})
	case err != nil:
		return failure(err)
	}
	return result.JsonOk(s.phoneStatus())
}

func phoneOff() result.Result {
	return result.JsonErr(http.StatusNotFound, errorResponse{Error: "phone access is off"})
}

func (s *server) phoneGet(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return result.JsonOk(s.phoneStatus())
}

func (s *server) phoneRenew(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return s.phoneChange(PhoneAccess.Renew)
}

func (s *server) phonePause(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return s.phoneChange(func(p PhoneAccess) error { return p.SetPaused(true) })
}

func (s *server) phoneResume(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return s.phoneChange(func(p PhoneAccess) error { return p.SetPaused(false) })
}

func (s *server) phoneRename(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body renameBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	return s.phoneChange(func(p PhoneAccess) error { return p.Rename(r.PathValue("id"), body.Name) })
}

func (s *server) phoneSignOut(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	return s.phoneChange(func(p PhoneAccess) error { return p.SignOut(r.PathValue("id")) })
}

func (s *server) phoneSignOutAll(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return s.phoneChange(PhoneAccess.SignOutAll)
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
