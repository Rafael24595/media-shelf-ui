package api

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/store"
)

// bigPNG is a w×h PNG, large enough to be reduced.
func bigPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	require.Nil(t, png.Encode(&b, image.NewRGBA(image.Rect(0, 0, w, h))))
	return b.Bytes()
}

func get(t *testing.T, h http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest("GET", path, nil)
	req.Host = "127.0.0.1:8737"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func decodedSize(t *testing.T, rec *httptest.ResponseRecorder) image.Rectangle {
	t.Helper()
	img, _, err := image.Decode(bytes.NewReader(rec.Body.Bytes()))
	require.Nil(t, err)
	return img.Bounds()
}

func TestCoverThumbnails(t *testing.T) {
	dir := t.TempDir()
	g := testGallery(t, dir)
	h := galleryServer(t, g)

	code, out := call(t, h, "GET", "/api/thumbs", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.Equal(t, 0, len(out["thumbs"].(map[string]any)))

	// uploading a cover makes its thumbnail in the background, before any preview
	code, _ = uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": pngImage(t)})
	require.Equal(t, http.StatusCreated, code)
	g.WaitThumbs()
	made, _ := filepath.Glob(filepath.Join(dir, ".thumbs", "MOV-0001", "cover.png-*.jpg"))
	assert.Size(t, 1, made, "made when the cover changed")

	_, out = call(t, h, "GET", "/api/thumbs", nil, false)
	version := out["thumbs"].(map[string]any)["MOV-0001"].(string)
	assert.True(t, version != "")

	rec := get(t, h, "/api/thumbs/MOV-0001?v="+version)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	assert.Equal(t, "private, max-age=31536000, immutable", rec.Header().Get("Cache-Control"), "a version never changes content")
	img, err := jpeg.Decode(rec.Body)
	require.Nil(t, err)
	assert.Equal(t, image.Rect(0, 0, 3, 2), img.Bounds(), "small covers are not enlarged")
	assert.Equal(t, "no-cache", get(t, h, "/api/thumbs/MOV-0001?v=old").Header().Get("Cache-Control"))

	// its small one, for the phone's list (ADR-0059): the same version, made in the background too
	small, _ := filepath.Glob(filepath.Join(dir, ".thumbs-list", "MOV-0001", "cover.png-*.jpg"))
	assert.Size(t, 1, small, "made when the cover changed")
	rec = get(t, h, "/api/thumbs/MOV-0001/small?v="+version)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	assert.Equal(t, "private, max-age=31536000, immutable", rec.Header().Get("Cache-Control"))
	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/thumbs/MOV-0002/small").Code, "no cover")
	assert.Equal(t, http.StatusBadRequest, get(t, h, "/api/thumbs/..%2Fx/small").Code)

	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/thumbs/MOV-0002").Code, "no cover")
	assert.Equal(t, http.StatusBadRequest, get(t, h, "/api/thumbs/..%2Fx").Code)

	// removing the cover removes its thumbnail
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png", nil, true)
	require.Equal(t, http.StatusOK, code)
	made, _ = filepath.Glob(filepath.Join(dir, ".thumbs", "MOV-0001", "cover.png-*.jpg"))
	assert.Size(t, 0, made)
	small, _ = filepath.Glob(filepath.Join(dir, ".thumbs-list", "MOV-0001", "cover.png-*.jpg"))
	assert.Size(t, 0, small, "and its small one")
	_, out = call(t, h, "GET", "/api/thumbs", nil, false)
	assert.Equal(t, 0, len(out["thumbs"].(map[string]any)))
	_, err = os.Stat(filepath.Join(dir, ".deleted", "MOV-0001", "cover.png"))
	assert.Nil(t, err, "the cover itself is kept in .deleted, as always")
}

func TestImageThumbnails(t *testing.T) {
	dir := t.TempDir()
	g := testGallery(t, dir)
	h := galleryServer(t, g)

	code, _ := uploadImages(t, h, "/api/items/movie/MOV-0001/images", map[string][]byte{"back.png": bigPNG(t, 1200, 900)})
	require.Equal(t, http.StatusCreated, code)
	rec := get(t, h, "/api/items/movie/MOV-0001/images/MOV-0001-001.png/thumb?v=1")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	assert.Equal(t, "private, max-age=3600", rec.Header().Get("Cache-Control"))
	assert.Equal(t, image.Rect(0, 0, 540, 405), decodedSize(t, rec))

	// copied in by hand: listing the item's images makes its thumbnail
	byHand := filepath.Join(dir, "MOV-0001", "front.png")
	require.Nil(t, os.WriteFile(byHand, bigPNG(t, 900, 1200), 0o644))
	code, _ = call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	require.Equal(t, http.StatusOK, code)
	g.WaitThumbs()
	made, _ := filepath.Glob(filepath.Join(dir, ".thumbs", "MOV-0001", "front.png-*.jpg"))
	assert.Size(t, 1, made)

	// what cannot be reduced is served as it is
	webp := append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), make([]byte, 40)...)
	require.Nil(t, os.WriteFile(filepath.Join(dir, "MOV-0001", "side.webp"), webp, 0o644))
	rec = get(t, h, "/api/items/movie/MOV-0001/images/side.webp/thumb")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, string(webp), rec.Body.String(), "the original")

	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/items/movie/MOV-0001/images/missing.png/thumb").Code)
	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/items/movie/MOV-9999/images/back.png/thumb").Code, "no such item")
}

func TestPhotoThumbnails(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	library := testPhotos(t, photoDir)
	h := New(st, library, fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()

	// copied in by hand: listing the photos makes their thumbnails
	p := filepath.Join(photoDir, "pending", "IMG_1.png")
	require.Nil(t, os.MkdirAll(filepath.Dir(p), 0o755))
	require.Nil(t, os.WriteFile(p, bigPNG(t, 1200, 900), 0o644))
	code, out := call(t, h, "GET", "/api/photos", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.Size(t, 1, out["photos"].([]any), "thumbnails are not photos")
	library.WaitThumbs()
	made, _ := filepath.Glob(filepath.Join(photoDir, ".thumbs", "IMG_1.png-*.jpg"))
	assert.Size(t, 1, made)

	rec := get(t, h, "/api/photos/IMG_1.png/thumb?v=1")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, image.Rect(0, 0, 540, 405), decodedSize(t, rec))

	// one that cannot be decoded is served as it is, with its own type
	touch(t, filepath.Join(photoDir, "review", "broken.jpg"))
	rec = get(t, h, "/api/photos/broken.jpg/thumb")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "\xff\xd8\xff", rec.Body.String())

	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/photos/missing.jpg/thumb").Code)
	assert.Equal(t, http.StatusNotFound, get(t, h, "/api/photos/..%2Fx.jpg/thumb").Code)
}

// Every cover is listed with its size, with the threshold of low resolution (ADR-0039).
func TestCoverList(t *testing.T) {
	g := testGallery(t, t.TempDir())
	h := galleryServer(t, g)
	code, out := call(t, h, "GET", "/api/covers", nil, false)
	require.Equal(t, http.StatusOK, code)
	assert.Equal(t, float64(1000), out["low_below"].(float64), "the default threshold")
	assert.Equal(t, 0, len(out["covers"].(map[string]any)))

	code, _ = uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": bigPNG(t, 300, 450)})
	require.Equal(t, http.StatusCreated, code)
	_, out = call(t, h, "GET", "/api/covers", nil, false)
	cover := out["covers"].(map[string]any)["MOV-0001"].(map[string]any)
	assert.Equal(t, "cover.png", cover["name"].(string))
	assert.Equal(t, float64(300), cover["width"].(float64))
	assert.Equal(t, float64(450), cover["height"].(float64))
}

// A removed image is listed, restored to its item or deleted for good (ADR-0041).
func TestDeletedImages(t *testing.T) {
	g := testGallery(t, t.TempDir())
	h := galleryServer(t, g)
	code, _ := uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": bigPNG(t, 30, 40)})
	require.Equal(t, http.StatusCreated, code)
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png", nil, true)
	require.Equal(t, http.StatusOK, code)

	_, out := call(t, h, "GET", "/api/deleted-images", nil, false)
	list := out["images"].([]any)
	require.Equal(t, 1, len(list))
	assert.Equal(t, "MOV-0001/cover.png", list[0].(map[string]any)["path"].(string))
	code, _ = call(t, h, "GET", "/api/deleted-images/thumb?path=MOV-0001/cover.png", nil, false)
	assert.Equal(t, http.StatusOK, code)
	code, _ = call(t, h, "GET", "/api/deleted-images/image?path=../MOV-0001/cover.png", nil, false)
	assert.Equal(t, http.StatusNotFound, code)

	code, _ = call(t, h, "POST", "/api/deleted-images/restore", map[string]any{"path": "MOV-0001/cover.png"}, true)
	require.Equal(t, http.StatusOK, code)
	_, out = call(t, h, "GET", "/api/covers", nil, false)
	assert.NotNil(t, out["covers"].(map[string]any)["MOV-0001"], "the cover is back")

	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png", nil, true)
	require.Equal(t, http.StatusOK, code)
	code, out = call(t, h, "DELETE", "/api/deleted-images", nil, true)
	require.Equal(t, http.StatusOK, code)
	assert.Equal(t, float64(1), out["deleted"].(float64))
}

// The figures of what the data takes on disk (ADR-0045).
func TestStats(t *testing.T) {
	g := testGallery(t, t.TempDir())
	h := galleryServer(t, g)
	code, _ := uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": bigPNG(t, 30, 40)})
	require.Equal(t, http.StatusCreated, code)
	code, _ = uploadImages(t, h, "/api/items/movie/MOV-0001/images", map[string][]byte{"back.png": bigPNG(t, 30, 40)})
	require.Equal(t, http.StatusCreated, code)
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/MOV-0001-001.png", nil, true)
	require.Equal(t, http.StatusOK, code)

	code, out := call(t, h, "GET", "/api/stats", nil, false)
	require.Equal(t, http.StatusOK, code)
	data := out["data"].([]any)
	require.True(t, len(data) > 0, "the data files are listed")
	var movies map[string]any
	for _, f := range data {
		if f.(map[string]any)["name"] == "movies.csv" {
			movies = f.(map[string]any)
		}
	}
	require.NotNil(t, movies)
	assert.True(t, movies["rows"].(float64) > 0)
	gallery := out["images"].(map[string]any)["gallery"].(map[string]any)
	assert.Equal(t, float64(1), gallery["by_prefix"].(map[string]any)["MOV"].(map[string]any)["files"].(float64))
	assert.Equal(t, float64(1), gallery["items"].(map[string]any)["MOV"].(float64))
	assert.Equal(t, "cover.png", gallery["largest"].([]any)[0].(map[string]any)["name"].(string))
	assert.Equal(t, float64(1), out["images"].(map[string]any)["trash"].(map[string]any)["files"].(float64), "the removed image is in the trash")
}

// An action on an image named as the page last listed it, but that has changed since, is
// refused with 409; a malformed version with 400 (ADR-0047).
func TestImageActionsCheckTheVersionSeen(t *testing.T) {
	h := galleryServer(t, testGallery(t, t.TempDir()))
	code, _ := uploadImages(t, h, "/api/items/movie/MOV-0001/images?cover=true", map[string][]byte{"front.png": bigPNG(t, 30, 40)})
	require.Equal(t, http.StatusCreated, code)
	_, out := call(t, h, "GET", "/api/items/movie/MOV-0001/images", nil, false)
	img := array(t, out, "images")[0].(map[string]any)
	modified, err := time.Parse(time.RFC3339Nano, img["modified"].(string))
	require.Nil(t, err)
	seen := strconv.FormatInt(modified.UnixMilli(), 10)

	code, out = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png?v=1", nil, true)
	assert.Equal(t, http.StatusConflict, code)
	assert.Equal(t, any("changed"), out["error"])
	code, _ = call(t, h, "POST", "/api/items/movie/MOV-0001/images/cover.png/cover?v=x", nil, true)
	assert.Equal(t, http.StatusBadRequest, code)
	code, _ = call(t, h, "DELETE", "/api/items/movie/MOV-0001/images/cover.png?v="+seen, nil, true)
	assert.Equal(t, http.StatusOK, code, "the version it was listed at")
}
