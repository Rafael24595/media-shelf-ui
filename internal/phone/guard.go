package phone

import (
	"context"
	"net"
	"net/http"
	pathpkg "path"
	"strings"
	"sync"
	"time"
)

// CookieName holds a phone's key once it gave the code (ADR-0034).
const CookieName = "media_shelf_phone"

// codePath is where a phone gives the code.
const codePath = "/phone/code"

// AuthorityPath is where a phone downloads the local authority to install (ADR-0057).
const AuthorityPath = "/ca.crt"

// scriptsPath holds the phone page's scripts. They are code, not data, and the browser
// fetches its service worker and what it imports without the cookie (ADR-0058): they are
// served signed in or not.
const scriptsPath = "/js/phone/"

// The app's manifest and its icons, which the browser fetches without the cookie too to
// install the page as an app (ADR-0060): served signed in or not, as the scripts.
const (
	manifestPath = "/phone.webmanifest"
	iconsPath    = "/icons/"
)

// public tells whether a read of path is served signed in or not: code and the app's
// description, never the data.
func public(path string) bool {
	switch {
	case path == manifestPath:
		return true
	case strings.HasPrefix(path, scriptsPath):
		return pathpkg.Ext(path) == ".js"
	case strings.HasPrefix(path, iconsPath):
		return pathpkg.Ext(path) == ".png"
	}
	return false
}

// PageHeader marks the pages that are not the phone's own (the code, the pause), so its
// offline copy never keeps them in its place (ADR-0058). The code page says why it is asked
// for: "code" when the phone sent no key, as when its cookie was not sent, which keeps the
// copy; "signed-out" when it sent one the computer no longer knows, signed out on the panel,
// which takes the copy away with it (ADR-0062).
const PageHeader = "X-Media-Shelf-Page"

// Access is what the guard checks a phone against: the code that lets a new phone in, the
// phones signed in and whether the access is paused (ADR-0034).
type Access struct {
	Codes   *Codes
	Devices *Devices
	Pause   *Pause
}

// Guard stands in front of the server on the phone's listener: it lets in requests from a
// phone signed in, and of those only the API routes allows opens to the phone, and GETs of
// the page and its files. Every address of the page (a path without a file extension) is
// served the phone's own page. A phone not signed in gets the page that asks for the code;
// while the access is paused every request gets the page that says so.
type Guard struct {
	next   http.Handler
	allows func(*http.Request) bool
	access Access
	hosts  map[string]bool
	page   string
	// Wait is how long a wrong code waits before its answer; wrong codes wait one after
	// another, so guessing in parallel is not faster.
	Wait time.Duration
	// Authority is the local authority's certificate (DER), served at AuthorityPath to any
	// phone, signed in or not: it is public (ADR-0057). Nil serves nothing there.
	Authority []byte
	failures  sync.Mutex
}

// NewGuard returns a guard for next. hosts are the names and addresses the phone may use
// to reach the server (the Host header), as a guard against DNS rebinding; page is the path
// of the phone's page among the server's files (/phone.html).
func NewGuard(next http.Handler, allows func(*http.Request) bool, access Access, hosts []string, page string) *Guard {
	g := &Guard{next: next, allows: allows, access: access, hosts: map[string]bool{}, page: page, Wait: time.Second}
	for _, h := range hosts {
		g.hosts[strings.ToLower(h)] = true
	}
	return g
}

type phoneKey struct{}

// FromPhone tells whether a request came through the guard, from the phone's listener.
func FromPhone(r *http.Request) bool {
	v, _ := r.Context().Value(phoneKey{}).(bool)
	return v
}

func (g *Guard) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if !g.hosts[strings.ToLower(host)] {
		http.Error(w, "forbidden host", http.StatusForbidden)
		return
	}
	path := r.URL.Path
	api := strings.HasPrefix(path, "/api/")
	read := r.Method == http.MethodGet || r.Method == http.MethodHead
	if g.access.Pause.Paused() {
		if api || !read {
			jsonError(w, http.StatusServiceUnavailable, "the phone access is paused on the computer")
		} else {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set(PageHeader, "paused")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(pausedPage))
		}
		return
	}
	if path == codePath {
		g.giveCode(w, r)
		return
	}
	if path == AuthorityPath && read && g.Authority != nil {
		w.Header().Set("Content-Type", "application/x-x509-ca-cert")
		w.Header().Set("Content-Disposition", `attachment; filename="media-shelf-ca.crt"`)
		_, _ = w.Write(g.Authority)
		return
	}
	if read && public(path) {
		g.serve(w, r) // marked as the phone's, as every request the guard lets through
		return
	}
	key, sent := g.key(r)
	if !sent || !g.access.Devices.Seen(key, remoteHost(r)) {
		switch {
		case api || !read:
			jsonError(w, http.StatusUnauthorized, "the phone code is needed")
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			if sent {
				w.Header().Set(PageHeader, "signed-out")
			} else {
				w.Header().Set(PageHeader, "code")
			}
			_, _ = w.Write([]byte(codePage))
		}
		return
	}
	// the cookie again, for a year from now: it never runs out while the phone is used, and
	// one kept as SameSite=Strict becomes Lax (ADR-0062)
	setKey(w, key)
	switch {
	case api && !g.allows(r):
		jsonError(w, http.StatusForbidden, "not open to the phone")
		return
	case !api && (path == "/swagger" || strings.HasPrefix(path, "/swagger/")):
		http.NotFound(w, r)
		return
	case !api && !read:
		jsonError(w, http.StatusForbidden, "not open to the phone")
		return
	}
	if !api && pathpkg.Ext(path) == "" {
		r.URL.Path = g.page // the page's own addresses: /, /item/movie/MOV-0001, /photos…
	}
	g.serve(w, r)
}

// serve hands a request to the server, marked as coming from the phone: the server's own
// checks (localOnly's Host) then leave it to the guard, which has checked it.
func (g *Guard) serve(w http.ResponseWriter, r *http.Request) {
	g.next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), phoneKey{}, true)))
}

// key is the key the phone sent in its cookie, if it sent one.
func (g *Guard) key(r *http.Request) (string, bool) {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" {
		return "", false
	}
	return c.Value, true
}

// setKey answers with the cookie that holds a phone's key, for a year. SameSite=Lax, not
// Strict: an app opened from the launcher, a link or the QR reaches the page as a navigation
// from outside, which a Strict cookie is not sent with, and the phone was asked for the code
// again (ADR-0062). Lax is still not sent with another site's writes: only GET navigations.
func setKey(w http.ResponseWriter, key string) {
	http.SetCookie(w, &http.Cookie{
		Name: CookieName, Value: key, Path: "/",
		MaxAge: 365 * 24 * 60 * 60, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode,
	})
}

func remoteHost(r *http.Request) string {
	if h, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return h
	}
	return r.RemoteAddr
}

// giveCode takes the code from the form field code; when it is right it signs the phone in
// and answers with the cookie that holds its key, for a year.
func (g *Guard) giveCode(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		jsonError(w, http.StatusMethodNotAllowed, "POST the code")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if err := r.ParseForm(); err != nil || !g.access.Codes.Matches(r.PostForm.Get("code")) {
		g.failures.Lock()
		time.Sleep(g.Wait)
		g.failures.Unlock()
		jsonError(w, http.StatusUnauthorized, "wrong code")
		return
	}
	key, _, err := g.access.Devices.Add(r.UserAgent(), remoteHost(r))
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "the phone could not be signed in")
		return
	}
	setKey(w, key)
	w.WriteHeader(http.StatusNoContent)
}

func jsonError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"error":"` + msg + `"}`))
}

// pausedPage is every page while the access is paused.
const pausedPage = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>media-shelf · paused</title>
<style>
  body { font: 16px system-ui, sans-serif; margin: 0; display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; }
  main { width: min(90vw, 340px); display: grid; gap: 12px; }
  h1 { font-size: 20px; margin: 0; }
  p { margin: 0; opacity: .75; font-size: 14px; }
  button { font-size: 17px; padding: 12px; }
</style></head>
<body><main>
  <h1>media-shelf</h1>
  <p>The phone's access is paused on the computer. Resume it there (Phone access), then try again.</p>
  <button onclick="location.reload()">Try again</button>
</main></body></html>
`

// codePage asks for the code, or gives the one in the address (#code=…, which the browser
// does not send) as soon as it opens, then removes it from the address and opens the app.
const codePage = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>media-shelf · phone access</title>
<style>
  body { font: 16px system-ui, sans-serif; margin: 0; display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; }
  form { width: min(90vw, 340px); display: grid; gap: 12px; }
  h1 { font-size: 20px; margin: 0; }
  p { margin: 0; opacity: .75; font-size: 14px; }
  input { font: 600 22px ui-monospace, monospace; letter-spacing: .08em; padding: 10px; text-transform: uppercase; }
  button { font-size: 17px; padding: 12px; }
  .err { color: #c33; opacity: 1; }
</style></head>
<body><form id="f">
  <h1>media-shelf</h1>
  <p>Scan the code shown on the computer (Phone access), or type it.</p>
  <input id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX">
  <button>Open</button>
  <p id="msg"></p>
</form>
<script>
  const f = document.getElementById('f'), input = document.getElementById('code'), msg = document.getElementById('msg');
  async function give(code) {
    msg.textContent = ''; msg.className = '';
    const res = await fetch('/phone/code', { method: 'POST', body: new URLSearchParams({ code }) });
    if (res.ok) { location.replace('/'); return; }
    msg.textContent = 'That code is not right: check it on the computer.'; msg.className = 'err';
  }
  f.addEventListener('submit', (e) => { e.preventDefault(); give(input.value); });
  const fromQR = new URLSearchParams(location.hash.slice(1)).get('code');
  if (fromQR) { history.replaceState(null, '', location.pathname); input.value = fromQR; give(fromQR); }
</script>
</body></html>
`
