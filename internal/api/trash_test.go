package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/store"
)

func TestDeletingAPhoto(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	touch(t, filepath.Join(photoDir, "review", "SHARED.jpg"))
	touch(t, filepath.Join(photoDir, "pending", "WAITING.jpg"))
	touch(t, filepath.Join(photoDir, "pending", "DONE.jpg"))
	require.Nil(t, os.MkdirAll(filepath.Join(photoDir, "requests"), 0o755))
	req := func(id, status, photo string) {
		body := `{"contract":"media-shelf-request/1","id":"` + id + `","kind":"catalog","status":"` + status + `","created":"2026-12-12T16:00:00+01:00","photos":["` + photo + `"],"entries":[]}`
		require.Nil(t, os.WriteFile(filepath.Join(photoDir, "requests", id+".json"), []byte(body), 0o644))
	}
	req("REQ-20261212-160000", "pending", "WAITING.jpg")
	req("REQ-20261212-150000", "rejected", "DONE.jpg")
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	call := func(method, target, ifMatch string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		r := httptest.NewRequest(method, target, &buf)
		r.Host = "127.0.0.1:8737"
		r.Header.Set(UploadHeader, "1")
		if ifMatch != "" {
			r.Header.Set("If-Match", ifMatch)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		return rec
	}

	q, err := st.Queue()
	require.Nil(t, err)
	_, v, err := st.UpdateQueue("REV-0003", q.Version, map[string]string{"photo": "SHARED.jpg|OTHER.jpg"})
	require.Nil(t, err)
	_, v, err = st.UpdateQueue("REV-0004", v, map[string]string{"photo": "SHARED.jpg"})
	require.Nil(t, err)

	var uses photoUsesResponse
	decodeJSON(t, call("GET", "/api/photos/SHARED.jpg/uses", "", nil), &uses)
	assert.Equal(t, 2, len(uses.Entries))
	assert.False(t, uses.Blocked)
	assert.Equal(t, v, uses.QueueVersion)

	assert.Equal(t, http.StatusConflict, call("POST", "/api/photos/SHARED.jpg/trash", "stale", nil).Code, "the entries shown are not the ones now")
	rec := call("POST", "/api/photos/SHARED.jpg/trash", uses.QueueVersion, nil)
	require.Equal(t, http.StatusOK, rec.Code, "%s", rec.Body.String())
	var out trashResponse
	decodeJSON(t, rec, &out)
	assert.DeepEqual(t, []string{"REV-0003", "REV-0004"}, out.Entries)
	assert.Equal(t, "review/SHARED.jpg", out.Trashed.Path)
	q, err = st.Queue()
	require.Nil(t, err)
	photo := map[string]string{}
	for _, e := range q.Items {
		photo[e["id"]] = e["photo"]
	}
	assert.Equal(t, "OTHER.jpg", photo["REV-0003"], "the reference goes, the others stay")
	assert.Equal(t, "", photo["REV-0004"])
	assert.Equal(t, http.StatusNotFound, call("GET", "/api/photos/SHARED.jpg", "", nil).Code, "gone from the folders")

	// a request that still needs it blocks; a decided one keeps it as history
	rec = call("POST", "/api/photos/WAITING.jpg/trash", "", nil)
	assert.Equal(t, http.StatusConflict, rec.Code)
	assert.Inside(t, "REQ-20261212-160000", rec.Body.String())
	assert.Equal(t, http.StatusOK, call("POST", "/api/photos/DONE.jpg/trash", "", nil).Code, "no entry lists it: no version needed")

	var trash trashListResponse
	decodeJSON(t, call("GET", "/api/trash", "", nil), &trash)
	require.Equal(t, 2, len(trash.Photos))
	assert.Equal(t, http.StatusOK, call("GET", "/api/trash/photo?path=review/SHARED.jpg", "", nil).Code)
	assert.Equal(t, http.StatusNotFound, call("GET", "/api/trash/photo?path=../requests/REQ-20261212-160000.json", "", nil).Code)

	rec = call("POST", "/api/trash/restore", "", trashPathBody{Path: "review/SHARED.jpg"})
	require.Equal(t, http.StatusOK, rec.Code, "%s", rec.Body.String())
	assert.Equal(t, http.StatusOK, call("GET", "/api/photos/SHARED.jpg", "", nil).Code, "back in the folders")

	var purged purgeResponse
	decodeJSON(t, call("DELETE", "/api/trash", "", nil), &purged)
	assert.Equal(t, 1, purged.Deleted)
	_, err = os.Stat(filepath.Join(photoDir, "pending", "DONE.jpg"))
	assert.True(t, os.IsNotExist(err))

	// without the header, nothing is deleted
	r := httptest.NewRequest("POST", "/api/photos/SHARED.jpg/trash", nil)
	r.Host = "127.0.0.1:8737"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// TestDeletingOneOfTwoPhotosOfAName: with another photo of the same name left, the one of the
// folder asked for goes, and the entries keep the name (ADR-0080).
func TestDeletingOneOfTwoPhotosOfAName(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	require.Nil(t, os.MkdirAll(filepath.Join(photoDir, "review", "processed"), 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(photoDir, "review", "CLASH.jpg"), []byte("\xff\xd8\xffa"), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(photoDir, "review", "processed", "CLASH.jpg"), []byte("\xff\xd8\xffb"), 0o644))
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler()
	q, err := st.Queue()
	require.Nil(t, err)
	_, _, err = st.UpdateQueue("REV-0003", q.Version, map[string]string{"photo": "CLASH.jpg|OTHER.jpg", "status": "resolved", "resolution": "Done."})
	require.Nil(t, err)

	var uses photoUsesResponse
	decodeJSON(t, do(t, h, "GET", "/api/photos/CLASH.jpg/uses", "", nil), &uses)
	assert.True(t, uses.Namesake)
	assert.Equal(t, 1, len(uses.Entries), "the entries are still named")

	req := httptest.NewRequest("POST", "/api/photos/CLASH.jpg/trash?folder=review/processed", nil)
	req.Host = "127.0.0.1:8737"
	req.Header.Set(UploadHeader, "1")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var out trashResponse
	decodeJSON(t, rec, &out)
	assert.Equal(t, "review/processed", out.Trashed.Folder)
	assert.Equal(t, 0, len(out.Entries), "no entry changed")

	left, err := os.ReadFile(filepath.Join(photoDir, "review", "processed", "CLASH.jpg"))
	require.Nil(t, err)
	assert.Equal(t, "\xff\xd8\xffa", string(left), "the one left settles, its entry closed")
	q, err = st.Queue()
	require.Nil(t, err)
	for _, e := range q.Items {
		if e["id"] == "REV-0003" {
			assert.Equal(t, "CLASH.jpg|OTHER.jpg", e["photo"])
		}
	}

	decodeJSON(t, do(t, h, "GET", "/api/photos/CLASH.jpg/uses", "", nil), &uses)
	assert.False(t, uses.Namesake, "the last of its name")
}
