package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/phone"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

func TestAppShell(t *testing.T) {
	static := fstest.MapFS{
		"index.html":        {Data: []byte("<!doctype html>shell")},
		"app.js":            {Data: []byte("// js")},
		"js/phone/sw.js":    {Data: []byte("// worker")},
		"phone.webmanifest": {Data: []byte("{}")},
	}
	h := appShell(static, "")
	cases := []struct {
		path   string
		status int
		body   string
	}{
		{"/", 200, "shell"},
		{"/movies", 200, "shell"},
		{"/movies/MOV-0012?formats=DVD&page=2", 200, "shell"},
		{"/queue?status=all", 200, "shell"},
		{"/app.js", 200, "// js"},
		{"/missing.js", 404, ""},
		{"/api/nope", 404, ""},
		{"/api", 404, ""},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, c.path, nil))
		assert.Equal(t, c.status, rec.Code, "%s: status", c.path)
		if c.body != "" {
			assert.Inside(t, c.body, rec.Body.String(), "%s: body", c.path)
		}
	}

	// the phone's worker answers for the whole page (ADR-0058); no other file says so
	worker := httptest.NewRecorder()
	h.ServeHTTP(worker, httptest.NewRequest(http.MethodGet, ServiceWorker, nil))
	assert.Equal(t, "/", worker.Header().Get("Service-Worker-Allowed"))
	other := httptest.NewRecorder()
	h.ServeHTTP(other, httptest.NewRequest(http.MethodGet, "/app.js", nil))
	assert.Equal(t, "", other.Header().Get("Service-Worker-Allowed"))

	// the phone's app manifest, with its type (ADR-0060)
	manifest := httptest.NewRecorder()
	h.ServeHTTP(manifest, httptest.NewRequest(http.MethodGet, "/phone.webmanifest", nil))
	assert.Equal(t, http.StatusOK, manifest.Code)
	assert.Equal(t, "application/manifest+json", manifest.Header().Get("Content-Type"))
}

// TestRouterPreservesTheContract checks what the go-web router and its middlewares must keep:
// the Host check, no-cache responses, ETags on reads, JSON errors and the shell fallback.
func TestRouterPreservesTheContract(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("shell")}}, Info{Version: "test"}, Options{}).Handler()

	t.Run("a foreign Host is rejected", func(t *testing.T) {
		for _, host := range []string{"evil.example.com", "evil.example.com:8737", "192.168.1.10:8737"} {
			req := httptest.NewRequest(http.MethodGet, "/api/info", nil)
			req.Host = host
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusForbidden, rec.Code, "%s", host)
		}
	})

	t.Run("local hosts are served without cache", func(t *testing.T) {
		for _, host := range []string{"127.0.0.1:8737", "localhost:8737", "[::1]:8737", "localhost"} {
			req := httptest.NewRequest(http.MethodGet, "/api/info", nil)
			req.Host = host
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusOK, rec.Code, "%s", host)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), "%s", host)
		}
	})

	t.Run("reads carry the file version as ETag", func(t *testing.T) {
		rec := do(t, h, http.MethodGet, "/api/items/movie", "", nil)
		require.Equal(t, http.StatusOK, rec.Code)
		var out struct {
			Version string `json:"version"`
		}
		decodeJSON(t, rec, &out)
		assert.NotEmpty(t, out.Version)
		assert.Equal(t, `"`+out.Version+`"`, rec.Header().Get("ETag"))
		assert.Inside(t, "application/json", rec.Header().Get("Content-Type"))
	})

	t.Run("the schema is served as it is on disk", func(t *testing.T) {
		rec := do(t, h, http.MethodGet, "/api/schema", "", nil)
		require.Equal(t, http.StatusOK, rec.Code)
		var got, want any
		decodeJSON(t, rec, &got)
		raw, err := os.ReadFile(schemaFile)
		require.Nil(t, err)
		require.Nil(t, json.Unmarshal(raw, &want))
		assert.DeepEqual(t, want, got)
	})

	t.Run("errors are JSON", func(t *testing.T) {
		rec := do(t, h, http.MethodGet, "/api/items/nope", "", nil)
		assert.Equal(t, http.StatusNotFound, rec.Code)
		var out map[string]any
		decodeJSON(t, rec, &out)
		assert.Equal(t, "not found", out["error"])
	})

	t.Run("request endpoints need the X-Media-Shelf header", func(t *testing.T) {
		code, out := call(t, h, http.MethodPost, "/api/requests", map[string]any{}, false)
		assert.Equal(t, http.StatusForbidden, code)
		assert.Equal(t, "missing "+UploadHeader+" header", out["error"])
	})

	t.Run("unknown API paths are 404 and UI paths get the shell", func(t *testing.T) {
		assert.Equal(t, http.StatusNotFound, do(t, h, http.MethodGet, "/api/nope", "", nil).Code)
		rec := do(t, h, http.MethodGet, "/movies/MOV-0001", "", nil)
		assert.Equal(t, http.StatusOK, rec.Code)
		assert.Inside(t, "shell", rec.Body.String())
	})

	t.Run("a wrong method is 405", func(t *testing.T) {
		assert.Equal(t, http.StatusMethodNotAllowed, do(t, h, http.MethodDelete, "/api/queue", "", nil).Code)
	})
}

// TestOpenAPIDocumentation checks the definition served at /swagger/doc.json: valid enough for
// Swagger UI, and with every API route in it.
func TestOpenAPIDocumentation(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("shell")}}, Info{Version: "9.9.9"}, Options{}).Handler()

	rec := do(t, h, http.MethodGet, "/swagger/doc.json", "", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var doc struct {
		OpenAPI string `json:"openapi"`
		Info    struct {
			Title   string `json:"title"`
			Version string `json:"version"`
		} `json:"info"`
		Components struct {
			Schemas map[string]struct {
				Properties map[string]struct {
					Type   string `json:"type"`
					Format string `json:"format"`
				} `json:"properties"`
			} `json:"schemas"`
		} `json:"components"`
		Paths map[string]map[string]struct {
			Parameters []struct {
				Name string `json:"name"`
				In   string `json:"in"`
			} `json:"parameters"`
			Responses map[string]any `json:"responses"`
		} `json:"paths"`
	}
	decodeJSON(t, rec, &doc)
	assert.Equal(t, "3.0.0", doc.OpenAPI)
	assert.Equal(t, "media-shelf-ui", doc.Info.Title)
	assert.Equal(t, "9.9.9", doc.Info.Version)

	routes := map[string][]string{
		"/api/info":                                   {"get"},
		"/api/schema":                                 {"get"},
		"/api/manifest":                               {"get"},
		"/api/validate":                               {"get"},
		"/api/items/{media}":                          {"get", "post"},
		"/api/items/{media}/reviewed":                 {"post"},
		"/api/items/{media}/{id}":                     {"patch"},
		"/api/items/{media}/{id}/images":              {"get", "post"},
		"/api/items/{media}/{id}/images/{name}":       {"get", "delete"},
		"/api/items/{media}/{id}/images/{name}/thumb": {"get"},
		"/api/items/{media}/{id}/images/{name}/cover": {"post"},
		"/api/items/{media}/{id}/images/fetch":        {"post"},
		"/api/items/{media}/{id}/covers":              {"get"},
		"/api/covers":                                 {"get"},
		"/api/stats":                                  {"get"},
		"/api/profile":                                {"get"},
		"/api/deleted-images":                         {"delete", "get"},
		"/api/deleted-images/image":                   {"get"},
		"/api/deleted-images/restore":                 {"post"},
		"/api/deleted-images/thumb":                   {"get"},
		"/api/covers/preview":                         {"get"},
		"/api/thumbs":                                 {"get"},
		"/api/thumbs/{id}":                            {"get"},
		"/api/thumbs/{id}/small":                      {"get"},
		"/api/queue":                                  {"get", "post"},
		"/api/queue/{id}":                             {"patch"},
		"/api/wishlist":                               {"get", "post"},
		"/api/wishlist/{id}":                          {"patch"},
		"/api/wishlist/{id}/acquire":                  {"post"},
		"/api/photos":                                 {"get", "post"},
		"/api/photos/{name}":                          {"get"},
		"/api/photos/{name}/thumb":                    {"get"},
		"/api/requests":                               {"get", "post"},
		"/api/requests/{id}/file":                     {"get"},
		"/api/requests/{id}":                          {"get", "delete"},
		"/api/requests/{id}/apply":                    {"post"},
		"/api/requests/{id}/reject":                   {"post"},
		"/api/requests/{id}/abandon":                  {"post"},
		"/api/sync":                                   {"get"},
		"/api/sync/check":                             {"post"},
		"/api/sync/publish":                           {"post"},
		"/api/sync/pull":                              {"post"},
		"/api/phone":                                  {"get"},
		"/api/phone/code":                             {"post"},
		"/api/phone/qr":                               {"get"},
		"/api/phone/pause":                            {"post"},
		"/api/photos/{name}/uses":                     {"get"},
		"/api/photos/{name}/trash":                    {"post"},
		"/api/trash":                                  {"get", "delete"},
		"/api/trash/photo":                            {"get"},
		"/api/trash/thumb":                            {"get"},
		"/api/trash/restore":                          {"post"},
		"/api/phone/resume":                           {"post"},
		"/api/phone/devices/{id}":                     {"patch", "delete"},
		"/api/phone/devices":                          {"delete"},
	}
	documented := 0
	for path, methods := range routes {
		for _, m := range methods {
			op, ok := doc.Paths[path][m]
			assert.True(t, ok, "%s %s is not documented", m, path)
			assert.Inside(t, "500", op.Responses, "%s %s: the common answers are missing", m, path)
			documented++
		}
	}
	operations := 0
	for _, p := range doc.Paths {
		operations += len(p)
	}
	assert.Equal(t, documented, operations, "documented operations that are not routes")

	_, shell := doc.Paths["/"]
	assert.False(t, shell, "the page shell is not part of the API")

	params := doc.Paths["/api/items/{media}/{id}"]["patch"].Parameters
	require.Size(t, 2, params)
	assert.Equal(t, "media", params[0].Name)
	assert.Equal(t, "id", params[1].Name)
	assert.Equal(t, "path", params[1].In)

	modified := doc.Components.Schemas["Json_Photos_Photo"].Properties["modified"]
	assert.Equal(t, "string", modified.Type, "time.Time")
	assert.Equal(t, "date-time", modified.Format, "time.Time")

	ui := do(t, h, http.MethodGet, "/swagger/index.html", "", nil)
	assert.Equal(t, http.StatusOK, ui.Code, "Swagger UI")
	assert.Equal(t, "no-store", ui.Header().Get("Cache-Control"), "the middlewares cover the documentation too")

	req := httptest.NewRequest(http.MethodGet, "/swagger/doc.json", nil)
	req.Host = "evil.example.com"
	foreign := httptest.NewRecorder()
	h.ServeHTTP(foreign, req)
	assert.Equal(t, http.StatusForbidden, foreign.Code, "the Host check covers the documentation")
}

// The lists reloaded behind every page answer 304 to an If-None-Match that still holds:
// the data files with their version as ETag (TestRouterPreservesTheContract), the photos and
// requests with a hash of the answer, which changes with it.
func TestUnchangedListsAreNotSentAgain(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	photoDir := t.TempDir()
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	get := func(path, tag string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "127.0.0.1:8737"
		if tag != "" {
			req.Header.Set("If-None-Match", tag)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	for _, path := range []string{"/api/items/movie", "/api/queue", "/api/wishlist", "/api/photos", "/api/requests"} {
		first := get(path, "")
		require.Equal(t, http.StatusOK, first.Code, path)
		tag := first.Header().Get("ETag")
		require.True(t, tag != "", "%s: an ETag", path)
		again := get(path, tag)
		assert.Equal(t, http.StatusNotModified, again.Code, "%s: unchanged", path)
		assert.Equal(t, "", again.Body.String(), "%s: no body", path)
		assert.Equal(t, http.StatusOK, get(path, `"other"`).Code, "%s: another tag", path)
	}

	before := get("/api/photos", "").Header().Get("ETag")
	require.Nil(t, os.MkdirAll(filepath.Join(photoDir, "pending"), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(photoDir, "pending", "new.jpg"), []byte("\xff\xd8\xff"), 0o644))
	after := get("/api/photos", before)
	assert.Equal(t, http.StatusOK, after.Code, "a new photo changes the answer")
	assert.True(t, after.Header().Get("ETag") != before, "and its tag")
	assert.Equal(t, http.StatusOK, get("/api/info", "x").Code, "other reads are not revalidated")
}

// The phone's listener in front of the real server, at a home network address: what the
// guard lets through must pass the server's own checks too. The scripts the service worker
// fetches without the cookie (ADR-0058) were once refused for their Host.
func TestThePhoneListenerReachesTheServer(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	static := fstest.MapFS{"index.html": {Data: []byte("shell")}, "phone.html": {Data: []byte("phone page")}, "js/phone/sw.js": {Data: []byte("// worker")},
		"phone.webmanifest": {Data: []byte("{}")}, "icons/icon-192.png": {Data: []byte("png")}}
	dir := t.TempDir()
	codes, err := phone.LoadCodes(filepath.Join(dir, "code"))
	require.Nil(t, err)
	devices, err := phone.LoadDevices(filepath.Join(dir, "devices.json"))
	require.Nil(t, err)
	pause, err := phone.LoadPause(filepath.Join(dir, "paused"))
	require.Nil(t, err)
	guard := phone.NewGuard(New(st, photos.New(""), static, Info{Version: "test"}, Options{}).Handler(), PhoneAllows,
		phone.Access{Codes: codes, Devices: devices, Pause: pause}, []string{"192.168.1.34"}, "/phone.html")

	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "192.168.1.34:8738"
		req.RemoteAddr = "192.168.1.50:51000"
		rec := httptest.NewRecorder()
		guard.ServeHTTP(rec, req)
		return rec
	}
	worker := get("/js/phone/sw.js")
	assert.Equal(t, http.StatusOK, worker.Code, "the worker, without the cookie")
	assert.Equal(t, "// worker", worker.Body.String())
	assert.Equal(t, "/", worker.Header().Get("Service-Worker-Allowed"))
	assert.Equal(t, http.StatusOK, get("/phone.webmanifest").Code, "the manifest, without the cookie (ADR-0060)")
	assert.Equal(t, http.StatusOK, get("/icons/icon-192.png").Code, "and its icons")
}
