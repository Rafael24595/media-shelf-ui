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

func newTestGuard(t *testing.T) (*Guard, *Codes, *[]*http.Request) {
	t.Helper()
	codes, err := LoadCodes(filepath.Join(t.TempDir(), "code"))
	require.Nil(t, err)
	var served []*http.Request
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { served = append(served, r) })
	allows := func(r *http.Request) bool { return r.Method == http.MethodGet && r.URL.Path == "/api/items/movie" }
	g := NewGuard(next, allows, codes, []string{"192.168.1.34", "desktop"}, "/phone.html")
	g.Wait = 0
	return g, codes, &served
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

func TestGuardWithoutTheCode(t *testing.T) {
	g, _, served := newTestGuard(t)
	page := send(g, http.MethodGet, "/", "", nil)
	assert.Equal(t, http.StatusOK, page.Code)
	assert.Inside(t, "Scan the code", page.Body.String(), "the page that asks for the code")
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", "", nil).Code)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, "/api/photos", "", nil).Code)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", "AAAAAAAAAAAA", nil).Code, "a wrong cookie")
	assert.Equal(t, 0, len(*served), "nothing reaches the server")
}

func TestGuardChecksTheHost(t *testing.T) {
	g, codes, served := newTestGuard(t)
	req := httptest.NewRequest(http.MethodGet, "/api/items/movie", nil)
	req.Host = "evil.example.com:8738"
	req.AddCookie(&http.Cookie{Name: CookieName, Value: codes.Current()})
	rec := httptest.NewRecorder()
	g.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Equal(t, 0, len(*served))
}

func TestGivingTheCode(t *testing.T) {
	g, codes, _ := newTestGuard(t)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodPost, codePath, "", url.Values{"code": {"AAAA-AAAA-AAAA"}}).Code)
	assert.Equal(t, http.StatusMethodNotAllowed, send(g, http.MethodGet, codePath, "", nil).Code)

	rec := send(g, http.MethodPost, codePath, "", url.Values{"code": {strings.ToLower(FormatCode(codes.Current()))}})
	assert.Equal(t, http.StatusNoContent, rec.Code)
	cookies := rec.Result().Cookies()
	require.Equal(t, 1, len(cookies))
	c := cookies[0]
	assert.Equal(t, CookieName, c.Name)
	assert.Equal(t, codes.Current(), c.Value)
	assert.True(t, c.Secure && c.HttpOnly, "Secure and HttpOnly")
	assert.Equal(t, http.SameSiteStrictMode, c.SameSite)
	assert.Equal(t, 365*24*60*60, c.MaxAge)
}

func TestGuardWithTheCode(t *testing.T) {
	g, codes, served := newTestGuard(t)
	code := codes.Current()
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/api/items/movie", code, nil).Code)
	assert.True(t, FromPhone((*served)[0]), "marked as the phone's")
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/item/movie/MOV-0001", code, nil).Code, "the page")
	assert.Equal(t, "/phone.html", (*served)[1].URL.Path, "every address of the page is the phone's page")
	assert.Equal(t, http.StatusOK, send(g, http.MethodGet, "/css/phone.css", code, nil).Code, "its files")
	assert.Equal(t, "/css/phone.css", (*served)[2].URL.Path)
	assert.Equal(t, http.StatusForbidden, send(g, http.MethodGet, "/api/info", code, nil).Code, "a route not open to the phone")
	assert.Equal(t, http.StatusForbidden, send(g, http.MethodPost, "/movies", code, nil).Code, "writing outside the API")
	assert.Equal(t, http.StatusNotFound, send(g, http.MethodGet, "/swagger/index.html", code, nil).Code, "no API documentation")
	assert.Equal(t, 3, len(*served))

	_, err := codes.Renew()
	require.Nil(t, err)
	assert.Equal(t, http.StatusUnauthorized, send(g, http.MethodGet, "/api/items/movie", code, nil).Code, "a new code signs the phone out")
}
