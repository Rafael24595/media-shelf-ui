package api

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

func copyTestProject(t *testing.T) (dataDir, schemaFile string) {
	t.Helper()
	root := t.TempDir()
	src := filepath.Join("..", "..", "testdata", "project")
	require.Nil(t, os.CopyFS(root, os.DirFS(src)))
	return filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json")
}

func touch(t *testing.T, p string) {
	t.Helper()
	require.Nil(t, os.MkdirAll(filepath.Dir(p), 0o755))
	require.Nil(t, os.WriteFile(p, []byte("\xff\xd8\xff"), 0o644))
}

func decodeJSON(t *testing.T, rec *httptest.ResponseRecorder, out any) {
	t.Helper()
	require.Nil(t, json.Unmarshal(rec.Body.Bytes(), out), "response is not JSON: %s", rec.Body.String())
}

func do(t *testing.T, h http.Handler, method, path, ifMatch string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Host = "127.0.0.1:8737"
	if ifMatch != "" {
		req.Header.Set("If-Match", ifMatch)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestPhotosAndSettle(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	touch(t, filepath.Join(photoDir, "pending", "processed", "PXL_20261109_200958707.jpg"))
	touch(t, filepath.Join(photoDir, "review", "REV-0003_back.jpg"))
	touch(t, filepath.Join(photoDir, "review", "SHARED.jpg"))
	touch(t, filepath.Join(photoDir, "review", "REV-0004_box.jpg")) // REV-0004's, not in its column yet
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()

	rec := do(t, h, "GET", "/api/photos/PXL_20261109_200958707.jpg", "", nil)
	assert.Equal(t, http.StatusOK, rec.Code, "photo")
	for _, bad := range []string{"/api/photos/..%2Fsecret.jpg", "/api/photos/missing.jpg", "/api/photos/notes.txt"} {
		rec := do(t, h, "GET", bad, "", nil)
		assert.Equal(t, http.StatusNotFound, rec.Code, "%s", bad)
	}

	var list struct {
		Configured bool           `json:"configured"`
		Photos     []photos.Photo `json:"photos"`
	}
	decodeJSON(t, do(t, h, "GET", "/api/photos", "", nil), &list)
	assert.True(t, list.Configured, "photos must be configured")
	assert.Size(t, 4, list.Photos)

	q, err := st.Queue()
	require.Nil(t, err)
	v := q.Version
	patch := func(id string, fields map[string]string) map[string]any {
		t.Helper()
		rec := do(t, h, "PATCH", "/api/queue/"+id, v, map[string]any{"fields": fields})
		require.Equal(t, http.StatusOK, rec.Code, "patch %s: %s", id, rec.Body.String())
		var out map[string]any
		decodeJSON(t, rec, &out)
		v = out["version"].(string)
		return out
	}
	// REV-0004 stays open and also mentions SHARED.jpg
	patch("REV-0004", map[string]string{"photo": "PXL_20261109_200958707.jpg|SHARED.jpg"})
	out := patch("REV-0003", map[string]string{
		"photo":  "PXL_20261109_200958707.jpg|REV-0003_back.jpg|SHARED.jpg|REV-0004_box.jpg",
		"status": "resolved", "resolution": "Four films, all added.",
	})
	assert.DeepEqual(t, []any{"REV-0003_back.jpg"}, out["moved"], "only the photo no other open entry uses (lists or is named after) may move")
	_, err = os.Stat(filepath.Join(photoDir, "review", "processed", "REV-0003_back.jpg"))
	assert.Nil(t, err, "review photo not moved: %v", err)

	out = patch("REV-0004", map[string]string{"photo": "PXL_20261109_200958707.jpg|SHARED.jpg|REV-0004_box.jpg", "status": "discarded", "resolution": "Not owned."})
	assert.DeepEqual(t, []any{"REV-0004_box.jpg", "SHARED.jpg"}, out["moved"], "a shared photo moves once its last entry closes (by name)")
	_, err = os.Stat(filepath.Join(photoDir, "pending", "processed", "PXL_20261109_200958707.jpg"))
	assert.Nil(t, err, "photos outside review/ must stay: %v", err)
}

// TestSweepReview: closing an entry also settles the photos named after it that its column
// does not list, those of entries closed before, and a copy of one already settled; a
// different photo of a settled one's name stays (ADR-0079).
func TestSweepReview(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	lib := testPhotos(t, photoDir)
	h := New(st, lib, fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	w := func(rel, content string) {
		t.Helper()
		require.Nil(t, os.MkdirAll(filepath.Dir(filepath.Join(photoDir, rel)), 0o755))
		require.Nil(t, os.WriteFile(filepath.Join(photoDir, rel), []byte(content), 0o644))
	}
	w("review/REV-0003_upload.jpg", "a") // named after REV-0003, not in its column
	w("review/LEFT.jpg", "b")            // no open entry mentions it
	w("review/processed/COPY.jpg", "c")
	w("review/COPY.jpg", "c") // the same bytes: a copy
	w("review/processed/CLASH.jpg", "d")
	w("review/CLASH.jpg", "e")         // another photo of that name
	w("review/REV-0004_open.jpg", "f") // REV-0004 stays open

	moved, err := SweepReview(st, lib)
	require.Nil(t, err)
	assert.DeepEqual(t, []string{"COPY.jpg", "LEFT.jpg"}, moved, "before REV-0003 closes")

	q, err := st.Queue()
	require.Nil(t, err)
	rec := do(t, h, "PATCH", "/api/queue/REV-0003", q.Version, map[string]any{"fields": map[string]string{"status": "resolved", "resolution": "Done."}})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var out map[string]any
	decodeJSON(t, rec, &out)
	assert.True(t, slices.Contains(out["moved"].([]any), any("REV-0003_upload.jpg")), "moved: %v", out["moved"])

	in := func(rel string) bool { _, err := os.Stat(filepath.Join(photoDir, rel)); return err == nil }
	assert.True(t, in("review/processed/REV-0003_upload.jpg"))
	assert.True(t, in("review/processed/LEFT.jpg"))
	assert.True(t, in(".trash/review/COPY.jpg"), "the copy goes to the trash")
	assert.True(t, in("review/processed/COPY.jpg"))
	assert.True(t, in("review/CLASH.jpg"), "a different photo stays")
	assert.True(t, in("review/REV-0004_open.jpg"), "an open entry's photo stays")
}

func TestPhotosNotConfigured(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()

	rec := do(t, h, "GET", "/api/photos", "", nil)
	assert.Equal(t, http.StatusOK, rec.Code)
	var list struct {
		Configured bool `json:"configured"`
	}
	decodeJSON(t, rec, &list)
	assert.False(t, list.Configured, "photos must report not configured")

	rec = do(t, h, "GET", "/api/photos/a.jpg", "", nil)
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func multipartBody(t *testing.T, files map[string][]byte) (*bytes.Buffer, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for name, data := range files {
		fw, err := mw.CreateFormFile("files", name)
		require.Nil(t, err)
		_, err = fw.Write(data)
		require.Nil(t, err)
	}
	require.Nil(t, mw.Close())
	return &buf, mw.FormDataContentType()
}

func TestUpload(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	jpeg := []byte("\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
	post := func(query string, files map[string][]byte, header bool) *httptest.ResponseRecorder {
		t.Helper()
		body, ct := multipartBody(t, files)
		req := httptest.NewRequest("POST", "/api/photos"+query, body)
		req.Host = "127.0.0.1:8737"
		req.Header.Set("Content-Type", ct)
		if header {
			req.Header.Set(UploadHeader, "upload")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	rec := post("?folder=review&entry=REV-0003", map[string][]byte{"a.jpg": jpeg}, false)
	assert.Equal(t, http.StatusForbidden, rec.Code, "an upload without the header must be refused")

	rec = post("?folder=review&entry=REV-0003", map[string][]byte{"back cover.jpg": jpeg, "notes.txt": []byte("hello")}, true)
	assert.Equal(t, http.StatusCreated, rec.Code, "upload: %s", rec.Body.String())
	var out struct {
		Photos  []photos.Photo      `json:"photos"`
		Skipped []map[string]string `json:"skipped"`
	}
	decodeJSON(t, rec, &out)
	require.Size(t, 1, out.Photos)
	assert.Equal(t, "REV-0003_back_cover.jpg", out.Photos[0].Name)
	assert.Size(t, 1, out.Skipped, "the text file must be skipped")
	_, err = os.Stat(filepath.Join(photoDir, "review", "REV-0003_back_cover.jpg"))
	assert.Nil(t, err, "file not saved: %v", err)

	rec = post("?folder=pending", map[string][]byte{"shelf.jpg": jpeg}, true)
	assert.Equal(t, http.StatusCreated, rec.Code, "pending upload")

	rec = post("?folder=wishlist", map[string][]byte{"shop page.jpg": jpeg}, true)
	assert.Equal(t, http.StatusCreated, rec.Code, "wishlist upload: %s", rec.Body.String())
	_, err = os.Stat(filepath.Join(photoDir, "wishlist", "shop_page.jpg"))
	assert.Nil(t, err, "picture not saved in wishlist/: %v", err)

	for _, q := range []string{"?folder=review/processed", "?folder=wishlist/processed", "?folder=wishlist&entry=REV-0003", "?folder=pending&entry=REV-0003", "?folder=review&entry=REV-9999", "?folder=review&entry=../x"} {
		rec := post(q, map[string][]byte{"a.jpg": jpeg}, true)
		assert.GreaterOrEqual(t, 400, rec.Code, "%s: want an error status", q)
	}
}

func TestNamedAfter(t *testing.T) {
	for name, want := range map[string]bool{
		"REV-0004_box.jpg": true, "REV-0004.jpg": true, "REV-0004-2.jpg": true,
		"REV-00041.jpg": false, "REV-0003_box.jpg": false, "box_REV-0004.jpg": false,
	} {
		assert.Equal(t, want, namedAfter("REV-0004", name), "%s", name)
	}
	assert.False(t, namedAfter("", "REV-0004.jpg"), "no id names no photo")
}

func TestUnbindPhotos(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	touch(t, filepath.Join(photoDir, "review", "REV-0004_box.jpg")) // uploaded to REV-0004
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	v := do(t, h, "GET", "/api/queue", "", nil).Header().Get("ETag")
	patch := func(id string, body map[string]any) map[string]any {
		t.Helper()
		rec := do(t, h, "PATCH", "/api/queue/"+id, v, body)
		require.Equal(t, http.StatusOK, rec.Code, "patch %s: %s", id, rec.Body.String())
		var out map[string]any
		decodeJSON(t, rec, &out)
		v = out["version"].(string)
		return out
	}
	// REV-0003 shares it; then REV-0004 lets it go
	patch("REV-0003", map[string]any{"fields": map[string]string{"photo": "REV-0004_box.jpg"}})
	out := patch("REV-0004", map[string]any{"fields": map[string]string{"photo": ""}, "unbind": []string{"REV-0004_box.jpg", "other.jpg"}})
	assert.DeepEqual(t, map[string]any{"REV-0004_box.jpg": "box.jpg"}, out["unbound"], "only a photo named after the entry is renamed")
	_, err = os.Stat(filepath.Join(photoDir, "review", "box.jpg"))
	assert.Nil(t, err, "photo not renamed: %v", err)

	var q struct {
		Items []map[string]string `json:"items"`
	}
	decodeJSON(t, do(t, h, "GET", "/api/queue", "", nil), &q)
	for _, e := range q.Items {
		if e["id"] == "REV-0003" {
			assert.Equal(t, "box.jpg", e["photo"], "the entry sharing it follows the new name")
		}
	}

	// a photo the column still lists is not let go
	touch(t, filepath.Join(photoDir, "review", "REV-0004_kept.jpg"))
	out = patch("REV-0004", map[string]any{"fields": map[string]string{"photo": "REV-0004_kept.jpg"}, "unbind": []string{"REV-0004_kept.jpg"}})
	assert.DeepEqual(t, map[string]any{}, out["unbound"])
}
