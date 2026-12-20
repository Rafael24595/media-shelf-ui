package api

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

// movieWikipedia looks up the covers of movies in Wikipedia, and of nothing else.
var movieWikipedia = &config.Covers{Order: map[string][]string{"movie": {"wikipedia"}}}

// fakeWikipedia answers one search with one poster, and serves it.
func fakeWikipedia(t *testing.T, poster []byte) *covers.Finder {
	t.Helper()
	var srv *httptest.Server
	srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/w/api.php":
			_, _ = w.Write([]byte(`{"query":{"pages":[{"title":"The Bridges of Madison County (film)","index":1,
			  "original":{"source":"` + srv.URL + `/poster.png","width":300,"height":450}}]}}`))
		case "/poster.png":
			_, _ = w.Write(poster)
		case "/fake.png":
			_, _ = w.Write([]byte("<html>not an image</html>"))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	f, _, err := covers.NewWith("test", movieWikipedia, os.Getenv, covers.Endpoints{Wikipedia: srv.URL + "/w/api.php", WikipediaImages: srv.URL}, srv.Client())
	require.Nil(t, err)
	return f
}

func TestCoverCandidatesAndFetch(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	poster := pngImage(t)
	finder := fakeWikipedia(t, poster)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Images: testGallery(t, t.TempDir()), Covers: finder}).Handler()

	// the page offers the lookup only where it is configured
	_, out := call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	assert.DeepEqual(t, true, out["cover_lookup"])
	_, out = call(t, h, "GET", "/api/items/series/SER-0001/images", nil, false)
	assert.DeepEqual(t, false, out["cover_lookup"], "series have no source")

	code, out := call(t, h, "GET", "/api/items/movie/MOV-0001/covers", nil, false)
	require.Equal(t, http.StatusOK, code, "%v", out)
	groups := array(t, out, "groups")
	require.Size(t, 1, groups, "one per source of movies")
	group := groups[0].(map[string]any)
	assert.Equal(t, any("Wikipedia"), group["source"])
	cands := group["candidates"].([]any)
	require.Size(t, 1, cands)
	c := cands[0].(map[string]any)
	assert.Equal(t, any("Wikipedia"), c["source"])
	address := c["url"].(string)

	// the preview passes the image on; anything else is refused
	req := httptest.NewRequest("GET", "/api/covers/preview?url="+url.QueryEscape(address), nil)
	req.Host = "127.0.0.1:8737"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.True(t, bytes.Equal(poster, rec.Body.Bytes()))
	assert.Equal(t, "image/png", rec.Header().Get("Content-Type"))
	code, _ = call(t, h, "GET", "/api/covers/preview?url="+url.QueryEscape("https://example.org/x.png"), nil, false)
	assert.Equal(t, http.StatusBadRequest, code)
	code, _ = call(t, h, "GET", "/api/covers/preview?url="+url.QueryEscape(strings.Replace(address, "poster", "fake", 1)), nil, false)
	assert.Equal(t, http.StatusBadGateway, code, "not an image: nothing that would show broken")

	// accepting downloads it as the cover
	code, _ = call(t, h, "POST", "/api/items/movie/MOV-0001/images/fetch", map[string]any{"url": address, "cover": true}, false)
	assert.Equal(t, http.StatusForbidden, code)
	code, out = call(t, h, "POST", "/api/items/movie/MOV-0001/images/fetch", map[string]any{"url": address, "cover": true}, true)
	require.Equal(t, http.StatusCreated, code, "%v", out)
	assert.Equal(t, any("cover.png"), out["name"])
	code, out = call(t, h, "POST", "/api/items/movie/MOV-0001/images/fetch", map[string]any{"url": "https://example.org/x.png"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "%v", out)
	code, _ = call(t, h, "POST", "/api/items/movie/MOV-0001/images/fetch", map[string]any{"url": strings.Replace(address, "poster", "fake", 1)}, true)
	assert.Equal(t, http.StatusBadGateway, code)

	_, out = call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	assert.Size(t, 1, array(t, out, "images"), "only the accepted image was saved")
}

func TestCoverLookupFailing(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	finder, _, err := covers.NewWith("test", movieWikipedia, os.Getenv, covers.Endpoints{Wikipedia: "https://127.0.0.1:1/w/api.php"}, http.DefaultClient)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Images: testGallery(t, t.TempDir()), Covers: finder}).Handler()
	code, out := call(t, h, "GET", "/api/items/movie/MOV-0001/covers", nil, false)
	assert.Equal(t, http.StatusBadGateway, code)
	assert.Equal(t, any("cover lookup failed"), out["error"])
	assert.True(t, strings.HasPrefix(out["message"].(string), "Wikipedia: "), "%v", out["message"])

	// nothing configured: no lookup offered, and asking anyway finds no groups
	off, _, err := covers.NewWith("test", nil, os.Getenv, covers.Endpoints{}, http.DefaultClient)
	require.Nil(t, err)
	h = New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Images: testGallery(t, t.TempDir()), Covers: off}).Handler()
	_, out = call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	assert.DeepEqual(t, false, out["cover_lookup"])
	_, has := out["cover_search"]
	assert.False(t, has, "no web search configured: none offered")
	code, out = call(t, h, "GET", "/api/items/movie/MOV-0001/covers", nil, false)
	assert.Equal(t, http.StatusOK, code)
	assert.Size(t, 0, array(t, out, "groups"))

	h = New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Covers: finder}).Handler()
	code, _ = call(t, h, "GET", "/api/items/movie/MOV-0001/covers", nil, false)
	assert.Equal(t, http.StatusNotFound, code, "without images_dir there is nowhere to put a cover")
}

// A configured web search for the cover is offered with every item's images (ADR-0046).
func TestCoverSearchIsOffered(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	search := &config.CoverSearch{Name: "Google Images", URL: "https://www.google.com/search?tbm=isch&q={query}"}
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Images: testGallery(t, t.TempDir()), Search: search}).Handler()
	_, out := call(t, h, "GET", "/api/items/series/SER-0001/images", nil, false)
	assert.DeepEqual(t, map[string]any{"name": "Google Images", "url": "https://www.google.com/search?tbm=isch&q={query}"}, out["cover_search"], "even without cover sources")
}
