package phone

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

const pixelUA = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

func newTestGuard(t *testing.T) (*Guard, Access, *[]*http.Request) {
	t.Helper()
	dir := t.TempDir()
	codes, err := LoadCodes(filepath.Join(dir, "code"))
	require.Nil(t, err)
	devices, err := LoadDevices(filepath.Join(dir, "devices.json"))
	require.Nil(t, err)
	pause, err := LoadPause(filepath.Join(dir, "paused"))
	require.Nil(t, err)
	access := Access{Codes: codes, Devices: devices, Pause: pause}
	var served []*http.Request
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { served = append(served, r) })
	allows := func(r *http.Request) bool { return r.Method == http.MethodGet && r.URL.Path == "/api/items/movie" }
	g := NewGuard(next, allows, access, []string{"192.168.1.34", "desktop"}, "/phone.html")
	g.Wait = 0
	return g, access, &served
}

func send(g *Guard, method, target, cookie string, form url.Values) *httptest.ResponseRecorder {
	var body *strings.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	} else {
		body = strings.NewReader("")
	}
	req := httptest.NewRequest(method, target, body)
	req.Host = "192.168.1.34:8738"
	req.RemoteAddr = "192.168.1.50:51000"
	req.Header.Set("User-Agent", pixelUA)
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: CookieName, Value: cookie})
	}
	rec := httptest.NewRecorder()
	g.ServeHTTP(rec, req)
	return rec
}

// signIn gives the code as a phone does and returns the key of its cookie.
func signIn(t *testing.T, g *Guard, codes *Codes) string {
	t.Helper()
	rec := send(g, http.MethodPost, codePath, "", url.Values{"code": {codes.Current()}})
	require.Equal(t, http.StatusNoContent, rec.Code)
	cookies := rec.Result().Cookies()
	require.Equal(t, 1, len(cookies))
	return cookies[0].Value
}

func TestGuardWithoutTheCode(t *testing.T) {
	g, access, served := newTestGuard(t)
	page := send(g, http.MethodGet, "/", "", nil)
	assert.Equal(t, http.StatusOK, page.Code)
	assert.Inside(t, "Scan the code", page.Body.String(), "the page that asks for the code")
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", "", nil).Code)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, "/api/photos", "", nil).Code)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", "AAAAAAAAAAAA", nil).Code, "a wrong cookie")
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", access.Codes.Current(), nil).Code,
		"the code itself, as ADR-0033's cookies held it, is no key")
	assert.Equal(t, 0, len(*served), "nothing reaches the server")
}

func TestGuardChecksTheHost(t *testing.T) {
	g, access, served := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	req := httptest.NewRequest(http.MethodGet, "/api/items/movie", nil)
	req.Host = "evil.example.com:8738"
	req.AddCookie(&http.Cookie{Name: CookieName, Value: key})
	rec := httptest.NewRecorder()
	g.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Equal(t, 0, len(*served))
}

func TestGivingTheCode(t *testing.T) {
	g, access, _ := newTestGuard(t)
	codes := access.Codes
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, codePath, "", url.Values{"code": {"AAAA-AAAA-AAAA"}}).Code)
	assert.Equal(t, http.StatusMethodNotAllowed, send(g, http.MethodGet, codePath, "", nil).Code)
	assert.Equal(t, 0, len(access.Devices.List()), "a wrong code signs nothing in")

	rec := send(g, http.MethodPost, codePath, "", url.Values{"code": {strings.ToLower(FormatCode(codes.Current()))}})
	assert.Equal(t, http.StatusNoContent, rec.Code)
	cookies := rec.Result().Cookies()
	require.Equal(t, 1, len(cookies))
	c := cookies[0]
	assert.Equal(t, CookieName, c.Name)
	assert.Equal(t, 64, len(c.Value), "a key of 256 bits, in hex")
	assert.NotEqual(t, codes.Current(), c.Value, "the cookie holds a key, not the code")
	assert.True(t, c.Secure && c.HttpOnly, "Secure and HttpOnly")
	assert.Equal(t, http.SameSiteLaxMode, c.SameSite, "sent when the app is opened from the launcher (ADR-0062)")
	assert.Equal(t, 365*24*60*60, c.MaxAge)

	list := access.Devices.List()
	require.Equal(t, 1, len(list))
	assert.Equal(t, "DEV-0001", list[0].ID)
	assert.Equal(t, "Android · Chrome", list[0].Name)
	assert.Equal(t, "192.168.1.50", list[0].Address)

	other := signIn(t, g, codes)
	assert.NotEqual(t, c.Value, other, "each phone its own key")
	assert.Equal(t, 2, len(access.Devices.List()))
}

func TestGuardWithAKey(t *testing.T) {
	g, access, served := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/api/items/movie", key, nil).Code)
	assert.True(t, FromPhone((*served)[0]), "marked as the phone's")
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/item/movie/MOV-0001", key, nil).Code, "the page")
	assert.Equal(t, "/phone.html", (*served)[1].URL.Path, "every address of the page is the phone's page")
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/css/phone.css", key, nil).Code, "its files")
	assert.Equal(t, "/css/phone.css", (*served)[2].URL.Path)
	assert.Equal(t, http.StatusForbidden, send(g, http.MethodGet, "/api/info", key, nil).Code, "a route not open to the phone")
	assert.Equal(t, http.StatusForbidden, send(g, http.MethodPost, "/movies", key, nil).Code, "writing outside the API")
	assert.Equal(t, http.StatusNotFound, send(g, http.MethodGet, "/swagger/index.html", key, nil).Code, "no API documentation")
	assert.Equal(t, 3, len(*served))
}

func TestANewCodeKeepsThePhonesIn(t *testing.T) {
	g, access, _ := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	old := access.Codes.Current()
	_, err := access.Codes.Renew()
	require.Nil(t, err)
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/api/items/movie", key, nil).Code, "signed in still")
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, codePath, "", url.Values{"code": {old}}).Code,
		"the old code lets no new phone in")
}

func TestSigningAPhoneOut(t *testing.T) {
	g, access, _ := newTestGuard(t)
	first := signIn(t, g, access.Codes)
	second := signIn(t, g, access.Codes)
	require.Nil(t, access.Devices.SignOut("DEV-0001"))
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", first, nil).Code, "signed out")
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/api/items/movie", second, nil).Code, "the other stays in")
	require.Nil(t, access.Devices.SignOutAll())
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", second, nil).Code)
}

// The code page says why it is asked for (ADR-0062): a phone signed out on the panel loses its
// copy offline; one that only sent no cookie keeps it.
func TestTheCodePageSaysWhy(t *testing.T) {
	g, access, _ := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	assert.Equal(t, "code", send(g, http.MethodGet, "/", "", nil).Header().Get(PageHeader), "no cookie sent")
	assert.Equal(t, "", send(g, http.MethodGet, "/", key, nil).Header().Get(PageHeader), "signed in: the page")
	require.Nil(t, access.Devices.SignOut("DEV-0001"))
	refused := send(g, http.MethodGet, "/", key, nil)
	assert.Equal(t, "signed-out", refused.Header().Get(PageHeader), "a key the computer no longer knows")
	assert.Inside(t, "Scan the code", refused.Body.String())
}

// A signed-in phone's cookie is given again with each answer, for a year from then: it never
// runs out while the phone is used, and one kept as Strict becomes Lax (ADR-0062).
func TestTheCookieIsRenewedWhileUsed(t *testing.T) {
	g, access, _ := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	for _, p := range []string{"/", "/api/items/movie"} {
		cookies := send(g, http.MethodGet, p, key, nil).Result().Cookies()
		require.Equal(t, 1, len(cookies), p)
		assert.Equal(t, key, cookies[0].Value, p+": the same key")
		assert.Equal(t, http.SameSiteLaxMode, cookies[0].SameSite)
		assert.Equal(t, 365*24*60*60, cookies[0].MaxAge)
	}
	assert.Equal(t, 0, len(send(g, http.MethodGet, "/", "", nil).Result().Cookies()), "none given to a phone not signed in")
	assert.Equal(t, 0, len(send(g, http.MethodGet, "/", "deadbeef", nil).Result().Cookies()), "nor for a key not known")
}

func TestPausedAccess(t *testing.T) {
	g, access, served := newTestGuard(t)
	key := signIn(t, g, access.Codes)
	require.Nil(t, access.Pause.Set(true))

	page := send(g, http.MethodGet, "/", key, nil)
	assert.Equal(t, http.StatusServiceUnavailable, page.Code)
	assert.Inside(t, "paused on the computer", page.Body.String())
	assert.Equal(t, http.StatusServiceUnavailable, send(g, http.MethodGet, "/", "", nil).Code, "the code page too")
	assert.Equal(t, http.StatusServiceUnavailable, send(g, http.MethodGet, "/api/items/movie", key, nil).Code)
	assert.Equal(t, http.StatusServiceUnavailable, send(g, http.MethodPost, codePath, "", url.Values{"code": {access.Codes.Current()}}).Code,
		"no phone signs in while paused")
	assert.Equal(t, 0, len(*served))
	assert.Equal(t, 1, len(access.Devices.List()))

	require.Nil(t, access.Pause.Set(false))
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/api/items/movie", key, nil).Code, "resumed, with no new sign-in")
}

// The local authority is served to any phone, signed in or not (ADR-0057); the pages that are
// not the phone's own are marked, so its offline copy never keeps them (ADR-0058).
func TestGuardServesTheAuthorityAndMarksItsOwnPages(t *testing.T) {
	g, access, served := newTestGuard(t)
	none := send(g, http.MethodGet, AuthorityPath, "", nil)
	assert.NotEqual(t, "application/x-x509-ca-cert", none.Header().Get("Content-Type"), "nothing served while it has none")
	g.Authority = []byte{0x30, 0x82}
	ca := send(g, http.MethodGet, AuthorityPath, "", nil)
	assert.Equal(t, http.StatusOK, ca.Code)
	assert.Equal(t, "application/x-x509-ca-cert", ca.Header().Get("Content-Type"))
	assert.Equal(t, "\x30\x82", ca.Body.String())
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, AuthorityPath, "", nil).Code, "only read")
	assert.Equal(t, 0, len(*served), "never reaches the server")

	// the scripts, which the worker fetches without the cookie, are served signed in or not
	before := len(*served)
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/js/phone/sw.js", "", nil).Code)
	require.Equal(t, before+1, len(*served))
	assert.True(t, FromPhone((*served)[before]), "marked as the phone's, or the server refuses its Host")
	assert.Equal(t, "code", send(g, http.MethodGet, "/js/phone/look-up.html", "", nil).Header().Get(PageHeader), "not the templates")
	assert.Equal(t, "code", send(g, http.MethodGet, "/js/core/api.js", "", nil).Header().Get(PageHeader), "nor other scripts")

	// and what the browser fetches to install the page as an app (ADR-0060)
	for _, p := range []string{"/phone.webmanifest", "/icons/icon-192.png", "/icons/icon-maskable-512.png", "/icons/icon-512.png?v=2"} {
		before := len(*served)
		assert.Equal(t, http.StatusOK, send(g, http.MethodGet, p, "", nil).Code, p)
		assert.Equal(t, before+1, len(*served), p)
	}
	for _, p := range []string{"/icons/icon.svg", "/icons/../api/schema", "/phone.webmanifest/x"} {
		assert.Equal(t, "code", send(g, http.MethodGet, p, "", nil).Header().Get(PageHeader), "not "+p)
	}
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, "/phone.webmanifest", "", nil).Code, "only read")

	code := send(g, http.MethodGet, "/", "", nil)
	assert.Equal(t, "code", code.Header().Get(PageHeader))
	require.Nil(t, access.Pause.Set(true))
	paused := send(g, http.MethodGet, "/", "", nil)
	assert.Equal(t, "paused", paused.Header().Get(PageHeader))
	require.Nil(t, access.Pause.Set(false))
	key := signIn(t, g, access.Codes)
	own := send(g, http.MethodGet, "/", key, nil)
	assert.Equal(t, "", own.Header().Get(PageHeader), "the phone's own page is not marked")
}
