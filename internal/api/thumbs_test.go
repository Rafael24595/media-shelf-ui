package api

import (
	"image"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestCoverThumbnails(t *testing.T) {
	dir := t.TempDir()
	h := imageServer(t, dir)

	code, out := call(t, h, "GET", "/api/thumbs", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.Equal(t, 0, len(out["thumbs"].(map[string]any)))

	// uploading a cover makes its thumbnail at once
	code, _ = uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": pngImage(t)})
	require.Equal(t, http.StatusCreated, code)
	made, _ := filepath.Glob(filepath.Join(dir, ".thumbs", "MOV-0001-*.jpg"))
	assert.Size(t, 1, made, "made when the cover changed, before any preview")

	_, out = call(t, h, "GET", "/api/thumbs", nil, false)
	version := out["thumbs"].(map[string]any)["MOV-0001"].(string)
	assert.True(t, version != "")

	get := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.Host = "127.0.0.1:8737"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	rec := get("/api/thumbs/MOV-0001?v=" + version)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	assert.Equal(t, "private, max-age=31536000, immutable", rec.Header().Get("Cache-Control"), "a version never changes content")
	img, err := jpeg.Decode(rec.Body)
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 3, 2), img.Bounds(), "small covers are not enlarged")
	assert.Equal(t, "no-cache", get("/api/thumbs/MOV-0001?v=old").Header().Get("Cache-Control"))

	assert.Equal(t, http.StatusNotFound, get("/api/thumbs/MOV-0002").Code, "no cover")
	assert.Equal(t, http.StatusBadRequest, get("/api/thumbs/..%2Fx").Code)

	// removing the cover removes its thumbnail
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png", nil, true)
	require.Equal(t, http.StatusOK, code)
	made, _ = filepath.Glob(filepath.Join(dir, ".thumbs", "MOV-0001-*.jpg"))
	assert.Size(t, 0, made)
	_, out = call(t, h, "GET", "/api/thumbs", nil, false)
	assert.Equal(t, 0, len(out["thumbs"].(map[string]any)))
	_, err = os.Stat(filepath.Join(dir, ".deleted", "MOV-0001", "cover.png"))
	assert.Nil(t, err, "the cover itself is kept in .deleted, as always")
}
