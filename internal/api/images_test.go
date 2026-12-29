package api

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

func pngImage(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 3, 2))))
	return b.Bytes()
}

func imageServer(t *testing.T, dir string) http.Handler {
	t.Helper()
	return galleryServer(t, testGallery(t, dir))
}

// testPhotos and testGallery are the photo and image folders of a test: it waits for the
// thumbnails they make in the background (ADR-0019) before its folders are removed.
func testPhotos(t *testing.T, dir string) *photos.Library {
	t.Helper()
	l := photos.New(dir)
	t.Cleanup(l.WaitThumbs)
	return l
}

func testGallery(t *testing.T, dir string) *images.Gallery {
	t.Helper()
	g := images.New(dir)
	t.Cleanup(g.WaitThumbs)
	return g
}

// galleryServer serves the test project with g as its images, so a test can wait for the
// thumbnails made in the background.
func galleryServer(t *testing.T, g *images.Gallery) http.Handler {
	t.Helper()
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	return New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Images: g}).Handler()
}

func uploadImages(t *testing.T, h http.Handler, path string, files map[string][]byte) (int, map[string]any) {
	t.Helper()
	body, ct := multipartBody(t, files)
	req := httptest.NewRequest("POST", path, body)
	req.Host = "127.0.0.1:8737"
	req.Header.Set("Content-Type", ct)
	req.Header.Set(UploadHeader, "upload")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	out := map[string]any{}
	decodeJSON(t, rec, &out)
	return rec.Code, out
}

func TestImagesNotConfigured(t *testing.T) {
	h := imageServer(t, "")
	code, out := call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	assert.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, false, out["configured"])
	assert.Equal(t, 0, len(array(t, out, "images")))
	code, _ = uploadImages(t, h, "/api/items/movie/MOV-0001/images", map[string][]byte{"a.png": pngImage(t)})
	assert.Equal(t, http.StatusNotFound, code)
}

func TestImagesOfAnItem(t *testing.T) {
	dir := t.TempDir()
	h := imageServer(t, dir)

	code, out := call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, true, out["configured"])
	assert.Equal(t, 0, len(array(t, out, "images")), "no folder yet: no images")

	code, _ = call(t, h, "GET", "/api/items/movie/MOV-9999/images", nil, false)
	assert.Equal(t, http.StatusNotFound, code, "an item that does not exist")
	code, _ = uploadImages(t, h, "/api/items/movie/MOV-9999/images", map[string][]byte{"a.png": pngImage(t)})
	assert.Equal(t, http.StatusNotFound, code, "no folder is made for an item that does not exist")
	_, err := os.Stat(filepath.Join(dir, "MOV-9999"))
	assert.NotNil(t, err)

	code, out = uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": pngImage(t)})
	require.Equal(t, http.StatusCreated, code, "%v", out)
	code, out = uploadImages(t, h, "/api/items/movie/MOV-0001/images", map[string][]byte{"back side.png": pngImage(t), "notes.txt": []byte("hi")})
	require.Equal(t, http.StatusCreated, code)
	assert.Equal(t, 1, len(array(t, out, "skipped")), "not an image")

	code, out = call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	require.Equal(t, http.StatusOK, code)
	list := array(t, out, "images")
	require.Equal(t, 2, len(list))
	assert.DeepEqual(t, "cover.png", list[0].(map[string]any)["name"])
	assert.DeepEqual(t, true, list[0].(map[string]any)["cover"])
	assert.DeepEqual(t, "MOV-0001-001.png", list[1].(map[string]any)["name"])

	req := httptest.NewRequest("GET", "/api/items/movie/MOV-0001/images/cover.png", nil)
	req.Host = "127.0.0.1:8737"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/png", rec.Header().Get("Content-Type"))

	code, _ = call(t, h, "POST", "/api/items/movie/MOV-0001/images/MOV-0001-001.png/cover", nil, false)
	assert.Equal(t, http.StatusForbidden, code)
	code, out = call(t, h, "POST", "/api/items/movie/MOV-0001/images/MOV-0001-001.png/cover", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, "cover.png", out["name"])

	// the previous cover takes the next number
	code, out = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/MOV-0001-002.png", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.Equal(t, 1, len(array(t, out, "images")))
	_, err = os.Stat(filepath.Join(dir, ".deleted", "MOV-0001", "MOV-0001-002.png"))
	assert.Nil(t, err, "moved aside")
	assert.DeepEqual(t, "MOV-0001/MOV-0001-002.png", out["deleted"], "where it went, to undo it (ADR-0066)")

	// the undo puts it back under its own name
	code, out = call(t, h, "POST", "/api/deleted-images/restore", map[string]any{"path": "MOV-0001/MOV-0001-002.png", "as": "MOV-0001-002.png"}, true)
	require.Equal(t, http.StatusOK, code)
	assert.DeepEqual(t, "MOV-0001-002.png", out["name"])
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/MOV-0001-002.png", nil, true)
	require.Equal(t, http.StatusOK, code)

	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/missing.png", nil, true)
	assert.Equal(t, http.StatusNotFound, code)
	code, _ = call(t, h, "GET", "/api/items/movie/MOV-0001/images/..%2Fx.png", nil, false)
	assert.Equal(t, http.StatusNotFound, code)
}
