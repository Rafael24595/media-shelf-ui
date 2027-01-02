package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/phone"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

// TestRoutesOpenToThePhone fixes which routes the phone may use (ADR-0033): reading, the
// requests too (ADR-0035), and sending photos. A route added to the API is closed to it until this list says otherwise.
func TestRoutesOpenToThePhone(t *testing.T) {
	want := []string{
		"GET /api/items/{%s}",
		"GET /api/items/{%s}/{%s}/images",
		"GET /api/items/{%s}/{%s}/images/{%s}",
		"GET /api/items/{%s}/{%s}/images/{%s}/thumb",
		"GET /api/manifest",
		"GET /api/photos",
		"GET /api/photos/{%s}",
		"GET /api/photos/{%s}/thumb",
		"GET /api/profile",
		"GET /api/queue",
		"GET /api/requests",
		"GET /api/schema",
		"GET /api/thumbs",
		"GET /api/thumbs/{%s}",
		"GET /api/thumbs/{%s}/small",
		"GET /api/wishlist",
		"POST /api/photos",
	}
	var got []string
	for _, rt := range (&server{}).routes() {
		if rt.phone != nil {
			got = append(got, rt.method+" "+rt.pattern)
		}
		if rt.method != http.MethodGet && rt.method != http.MethodHead && rt.phone != nil {
			assert.Equal(t, "POST /api/photos", rt.method+" "+rt.pattern, "the only write open to the phone")
		}
	}
	sort.Strings(got)
	assert.Equal(t, len(want), len(got))
	for i := range want {
		assert.Equal(t, want[i], got[i])
	}
}

func TestPhoneAllows(t *testing.T) {
	cases := []struct {
		method, target string
		allowed        bool
	}{
		{http.MethodGet, "/api/items/movie", true},
		{http.MethodGet, "/api/items/movie/MOV-0001/images/cover.jpg/thumb", true},
		{http.MethodGet, "/api/queue", true},
		{http.MethodPost, "/api/photos?folder=pending", true},
		{http.MethodPost, "/api/photos?folder=review&entry=REV-0001", true},
		{http.MethodPost, "/api/photos?folder=wishlist", false},
		{http.MethodPost, "/api/photos", false},
		{http.MethodPatch, "/api/items/movie/MOV-0001", false},
		{http.MethodPost, "/api/items/movie", false},
		{http.MethodGet, "/api/info", false},
		{http.MethodGet, "/api/requests", true},
		{http.MethodGet, "/api/requests/REQ-20261211-0001", false}, // the list holds the proposals; the check is for deciding
		{http.MethodPost, "/api/requests", false},
		{http.MethodPost, "/api/requests/REQ-20261211-0001/apply", false},
		{http.MethodPost, "/api/requests/REQ-20261211-0001/reject", false},
		{http.MethodDelete, "/api/requests/REQ-20261211-0001", false},
		{http.MethodPost, "/api/sync/pull", false},
		{http.MethodGet, "/api/covers/preview", false},
		{http.MethodGet, "/api/nothing", false},
	}
	for _, c := range cases {
		assert.Equal(t, c.allowed, PhoneAllows(httptest.NewRequest(c.method, c.target, nil)), "%s %s", c.method, c.target)
	}
}

func TestMuxPattern(t *testing.T) {
	assert.Equal(t, "/api/items/{p0}/{p1}/images/{p2}", muxPattern("/api/items/{%s}/{%s}/images/{%s}"))
	assert.Equal(t, "/api/queue", muxPattern("/api/queue"))
}

// TestThePhoneThroughItsGuard runs the API behind the phone's guard, as the phone's
// listener does: a foreign Host the computer's listener refuses is served once the guard
// has checked it and the phone has the code; closed routes stay closed.
func TestThePhoneThroughItsGuard(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	static := fstest.MapFS{"index.html": {Data: []byte("shell")}, "phone.html": {Data: []byte("phone page")}}
	h := New(st, photos.New(""), static, Info{Version: "test"}, Options{}).Handler()
	dir := t.TempDir()
	codes, err := phone.LoadCodes(filepath.Join(dir, "code"))
	require.Nil(t, err)
	devices, err := phone.LoadDevices(filepath.Join(dir, "devices.json"))
	require.Nil(t, err)
	pause, err := phone.LoadPause(filepath.Join(dir, "paused"))
	require.Nil(t, err)
	key, _, err := devices.Add("", "192.168.1.50")
	require.Nil(t, err)
	access := phone.Access{Codes: codes, Devices: devices, Pause: pause}
	guard := phone.NewGuard(h, PhoneAllows, access, []string{"192.168.1.34"}, "/phone.html")
	request := func(method, target string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, nil)
		req.Host = "192.168.1.34:8738"
		req.AddCookie(&http.Cookie{Name: phone.CookieName, Value: key})
		rec := httptest.NewRecorder()
		guard.ServeHTTP(rec, req)
		return rec
	}
	assert.Equal(t, http.StatusOK, request(http.MethodGet, "/api/items/movie").Code)
	page := request(http.MethodGet, "/item/movie/MOV-0001")
	assert.Equal(t, http.StatusOK, page.Code)
	assert.Inside(t, "phone page", page.Body.String(), "the phone's page, not the computer's")
	assert.Equal(t, http.StatusForbidden, request(http.MethodGet, "/api/info").Code)
	assert.Equal(t, http.StatusForbidden, request(http.MethodPatch, "/api/items/movie/MOV-0001").Code)
}

// fakePhone is a phone access for the panel's routes.
type fakePhone struct {
	code    string
	renewed int
	devices []phone.Device
	paused  bool
}

func (f *fakePhone) Addresses() []string          { return []string{"https://192.168.1.34:8738/"} }
func (f *fakePhone) Code() string                 { return f.code }
func (f *fakePhone) Fingerprint() string          { return "AB:CD" }
func (f *fakePhone) AuthorityFingerprint() string { return "EF:01" }
func (f *fakePhone) Devices() []phone.Device      { return f.devices }
func (f *fakePhone) Paused() bool                 { return f.paused }
func (f *fakePhone) SetPaused(p bool) error {
	f.paused = p
	return nil
}
func (f *fakePhone) Renew() error {
	f.renewed++
	f.code = "ZZZZYYYYXXXX"
	return nil
}
func (f *fakePhone) find(id string) int {
	for i, d := range f.devices {
		if d.ID == id {
			return i
		}
	}
	return -1
}
func (f *fakePhone) Rename(id, name string) error {
	i := f.find(id)
	switch {
	case i < 0:
		return phone.ErrNoDevice
	case name == "":
		return phone.ErrBadName
	}
	f.devices[i].Name = name
	return nil
}
func (f *fakePhone) SignOut(id string) error {
	i := f.find(id)
	if i < 0 {
		return phone.ErrNoDevice
	}
	f.devices = append(f.devices[:i], f.devices[i+1:]...)
	return nil
}
func (f *fakePhone) SignOutAll() error {
	f.devices = nil
	return nil
}

func TestThePhonePanel(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	local := func(h http.Handler, method, target string, header bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, nil)
		req.Host = "127.0.0.1:8737"
		if header {
			req.Header.Set(UploadHeader, "1")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	read := func(rec *httptest.ResponseRecorder) phoneResponse {
		var out phoneResponse
		require.Nil(t, json.Unmarshal(rec.Body.Bytes(), &out))
		return out
	}

	off := New(st, photos.New(""), fstest.MapFS{}, Info{}, Options{}).Handler()
	assert.False(t, read(local(off, http.MethodGet, "/api/phone", false)).On)
	assert.Equal(t, http.StatusNotFound, local(off, http.MethodPost, "/api/phone/code", true).Code)
	assert.Equal(t, http.StatusNotFound, local(off, http.MethodPost, "/api/phone/pause", true).Code)
	assert.Equal(t, 0, len(read(local(off, http.MethodGet, "/api/phone", false)).Devices))

	fake := &fakePhone{code: "K7M2P9XQ4DTR"}
	on := New(st, photos.New(""), fstest.MapFS{}, Info{}, Options{Phone: fake}).Handler()
	status := read(local(on, http.MethodGet, "/api/phone", false))
	assert.True(t, status.On)
	assert.Equal(t, "K7M2-P9XQ-4DTR", status.Code)
	assert.Equal(t, "https://192.168.1.34:8738/", status.Addresses[0])
	assert.Equal(t, "AB:CD", status.Fingerprint)

	assert.Equal(t, http.StatusForbidden, local(on, http.MethodPost, "/api/phone/code", false).Code, "needs the header")
	renewed := local(on, http.MethodPost, "/api/phone/code", true)
	assert.Equal(t, http.StatusOK, renewed.Code)
	assert.Equal(t, 1, fake.renewed)
	assert.Equal(t, "ZZZZ-YYYY-XXXX", read(renewed).Code)

	svg := local(on, http.MethodGet, "/api/phone/qr?address="+url.QueryEscape("https://192.168.1.34:8738/"), false)
	assert.Equal(t, http.StatusOK, svg.Code)
	assert.Equal(t, "image/svg+xml", svg.Header().Get("Content-Type"))
	assert.Inside(t, "<svg", svg.Body.String())
	assert.Equal(t, http.StatusNotFound, local(on, http.MethodGet, "/api/phone/qr?address=https://evil/", false).Code)
}

func TestThePhonePanelDevicesAndPause(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	seen := time.Date(2026, 12, 11, 20, 0, 0, 0, time.UTC)
	fake := &fakePhone{code: "K7M2P9XQ4DTR", devices: []phone.Device{
		{ID: "DEV-0002", KeyHash: "secret", Name: "iPhone · Safari", LastSeen: seen, Address: "192.168.1.51"},
		{ID: "DEV-0001", KeyHash: "secret", Name: "Android · Chrome", LastSeen: seen.Add(-time.Hour), Address: "192.168.1.50"},
	}}
	h := New(st, photos.New(""), fstest.MapFS{}, Info{}, Options{Phone: fake}).Handler()
	call := func(method, target, body string, header bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Host = "127.0.0.1:8737"
		if header {
			req.Header.Set(UploadHeader, "1")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	read := func(rec *httptest.ResponseRecorder) phoneResponse {
		var out phoneResponse
		require.Nil(t, json.Unmarshal(rec.Body.Bytes(), &out))
		return out
	}

	got := call(http.MethodGet, "/api/phone", "", false)
	assert.NotInside(t, "secret", got.Body.String(), "no key hash leaves the server")
	status := read(got)
	require.Equal(t, 2, len(status.Devices))
	assert.Equal(t, "DEV-0002", status.Devices[0].ID)
	assert.Equal(t, "192.168.1.51", status.Devices[0].Address)
	assert.False(t, status.Paused)

	for _, c := range []struct{ method, target, body string }{
		{http.MethodPost, "/api/phone/pause", ""},
		{http.MethodPost, "/api/phone/resume", ""},
		{http.MethodPatch, "/api/phone/devices/DEV-0001", `{"name":"x"}`},
		{http.MethodDelete, "/api/phone/devices/DEV-0001", ""},
		{http.MethodDelete, "/api/phone/devices", ""},
	} {
		assert.Equal(t, http.StatusForbidden, call(c.method, c.target, c.body, false).Code, "%s %s needs the header", c.method, c.target)
	}

	assert.True(t, read(call(http.MethodPost, "/api/phone/pause", "", true)).Paused)
	assert.True(t, fake.paused)
	assert.False(t, read(call(http.MethodPost, "/api/phone/resume", "", true)).Paused)

	renamed := read(call(http.MethodPatch, "/api/phone/devices/DEV-0001", `{"name":"Rafa's phone"}`, true))
	assert.Equal(t, "Rafa's phone", renamed.Devices[1].Name)
	assert.Equal(t, http.StatusBadRequest, call(http.MethodPatch, "/api/phone/devices/DEV-0001", `{"name":""}`, true).Code)
	assert.Equal(t, http.StatusBadRequest, call(http.MethodPatch, "/api/phone/devices/DEV-0001", `not json`, true).Code)
	assert.Equal(t, http.StatusNotFound, call(http.MethodPatch, "/api/phone/devices/DEV-0009", `{"name":"x"}`, true).Code)

	out := read(call(http.MethodDelete, "/api/phone/devices/DEV-0002", "", true))
	require.Equal(t, 1, len(out.Devices))
	assert.Equal(t, "DEV-0001", out.Devices[0].ID)
	assert.Equal(t, http.StatusNotFound, call(http.MethodDelete, "/api/phone/devices/DEV-0002", "", true).Code)

	assert.Equal(t, 0, len(read(call(http.MethodDelete, "/api/phone/devices", "", true)).Devices))
}
