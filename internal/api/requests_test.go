package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/requests"
	"media-shelf-ui/internal/store"
)

func call(t *testing.T, h http.Handler, method, path string, body any, header bool) (int, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		require.Nil(t, json.NewEncoder(&buf).Encode(body))
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Host = "127.0.0.1:8737"
	if header {
		req.Header.Set(UploadHeader, "1")
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out) // error bodies may be empty; callers check the status first
	return rec.Code, out
}

// object returns out[key] as a JSON object, failing the test when it is not one.
func object(t *testing.T, out map[string]any, key string) map[string]any {
	t.Helper()
	v, ok := out[key].(map[string]any)
	require.True(t, ok, "%q is not an object in %v", key, out)
	return v
}

// array returns out[key] as a JSON array, failing the test when it is not one.
func array(t *testing.T, out map[string]any, key string) []any {
	t.Helper()
	v, ok := out[key].([]any)
	require.True(t, ok, "%q is not an array in %v", key, out)
	return v
}

// waitNotified waits for the background notifier to record its outcome in request id and
// returns the request's notifications. Tests that create requests call it before they end:
// the notifier writes to the temporary folder and would race its removal.
func waitNotified(t *testing.T, h http.Handler, id any) []any {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		_, got := call(t, h, "GET", fmt.Sprint("/api/requests/", id), nil, false)
		if n, ok := object(t, got, "request")["notifications"].([]any); ok && len(n) > 0 {
			return n
		}
		time.Sleep(50 * time.Millisecond)
	}
	require.Unreachable(t, "the notification outcome of %v was not recorded in time", id)
	return nil
}

func TestRequestsFlow(t *testing.T) {
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	touch(t, filepath.Join(photoDir, "pending", "NEW1.jpg"))
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	marker := filepath.Join(t.TempDir(), "notified")
	notifiers := []config.Notifier{{Name: "Script", Command: []string{"sh", "-c", `cat > "$0"`, marker}}}
	imageDir := t.TempDir()
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Notifiers: notifiers, Images: testGallery(t, imageDir)}).Handler()

	code, info := call(t, h, "GET", "/api/requests", nil, false)
	assert.Equal(t, http.StatusOK, code)
	assert.Size(t, 1, array(t, info, "notifiers"))
	assert.Equal[any](t, float64(600), info["review_limit_seconds"], "the default limit of a command notifier")
	assert.Equal[any](t, float64(300), info["heartbeat_grace_seconds"])

	body := map[string]any{"kind": "catalog", "photos": []string{"NEW1.jpg"}, "note": "living room", "notifier": "Script"}
	code, _ = call(t, h, "POST", "/api/requests", body, false)
	assert.Equal(t, http.StatusForbidden, code, "a request without the header must be refused")
	code, _ = call(t, h, "POST", "/api/requests", map[string]any{"kind": "catalog", "notifier": "Nobody"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "unknown notifier")

	code, out := call(t, h, "POST", "/api/requests", body, true)
	assert.Equal(t, http.StatusCreated, code, "create: %v", out)
	id, _ := object(t, out, "request")["id"].(string)
	assert.NotEmpty(t, id, "the new request must have an id")

	// the notifier runs in the background and its outcome is recorded in the request
	notifications := waitNotified(t, h, id)
	require.Size(t, 1, notifications, "one notification per request")
	n, _ := notifications[0].(map[string]any)
	assert.Equal(t, true, n["ok"], "notification: %v", n)
	b, err := os.ReadFile(marker)
	require.Nil(t, err)
	assert.Inside(t, id, string(b), "the notifier did not receive the request")

	// a reviewer writes its proposal
	path := filepath.Join(photoDir, "requests", id+".json")
	raw, err := os.ReadFile(path)
	require.Nil(t, err)
	var m map[string]any
	require.Nil(t, json.Unmarshal(raw, &m))
	m["status"] = "proposed"
	m["proposal"] = map[string]any{"by": "test", "operations": []any{
		map[string]any{"op": "add_row", "media": "movie", "photos": []string{"NEW1.jpg", "MISSING.jpg"}, "fields": map[string]string{"original_title": "Brand New Film", "edition_title": "Brand New Film", "formats": "DVD"}},
	}}
	raw, err = json.MarshalIndent(m, "", "  ")
	require.Nil(t, err)
	require.Nil(t, os.WriteFile(path, raw, 0o644))

	_, got := call(t, h, "GET", "/api/requests/"+id, nil, false)
	checks := array(t, got, "checks")
	require.Size(t, 1, checks)
	check, _ := checks[0].(map[string]any)
	assert.Equal(t, "ok", check["status"], "check: %v", check)

	code, _ = call(t, h, "POST", "/api/requests/"+id+"/apply", map[string]any{"operations": []int{0}}, false)
	assert.Equal(t, http.StatusForbidden, code, "apply without the header must be refused")

	code, out = call(t, h, "POST", "/api/requests/"+id+"/apply", map[string]any{"operations": []int{0}, "note": "fine"}, true)
	assert.Equal(t, http.StatusOK, code, "apply: %v", out)
	assert.Equal(t, any(string(requests.Applied)), object(t, out, "request")["status"])
	assert.Size(t, 1, array(t, out, "moved"), "the catalog photo must move")
	_, err = os.Stat(filepath.Join(photoDir, "pending", "processed", "NEW1.jpg"))
	assert.Nil(t, err, "NEW1.jpg not in pending/processed: %v", err)

	c, err := st.List("movie")
	require.Nil(t, err)
	var titles []string
	for _, it := range c.Items {
		titles = append(titles, it["original_title"])
	}
	assert.Inside(t, "Brand New Film", titles, "row not added")

	// the photo that showed the row is among its images, even after moving to processed/
	newID, _ := object(t, out, "request")["review"].(map[string]any)["results"].([]any)[0].(map[string]any)["id"].(string)
	code, got = call(t, h, "GET", "/api/items/movie/"+newID+"/images", nil, false)
	require.Equal(t, http.StatusOK, code)
	imgs := array(t, got, "images")
	require.Size(t, 1, imgs, "a missing photo is skipped, not an error")
	assert.Equal(t, any("NEW1.jpg"), imgs[0].(map[string]any)["name"])

	code, _ = call(t, h, "POST", "/api/requests/"+id+"/reject", map[string]any{}, true)
	assert.Equal(t, http.StatusBadRequest, code, "rejecting an applied request")
}

func TestNoNotifiersNoRequests(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	// notifiers without a photo folder are ignored: requests live in the photo folder
	h := New(st, photos.New(""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Notifiers: []config.Notifier{{Name: "X", URL: "http://127.0.0.1:1"}}}).Handler()

	_, out := call(t, h, "GET", "/api/requests", nil, false)
	assert.Equal(t, any(false), out["configured"])
	assert.Empty(t, array(t, out, "notifiers"))

	code, _ := call(t, h, "POST", "/api/requests", map[string]any{"kind": "catalog", "notifier": "X"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "create without photo folder")
}

func TestRetryFailed(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{},
		Options{Notifiers: []config.Notifier{{Name: "Hook", URL: "http://127.0.0.1:1/x", Timeout: 1}}}).Handler()
	oldPath := filepath.Join(photoDir, "requests", "REQ-20261110-100000.json")
	require.Nil(t, os.MkdirAll(filepath.Dir(oldPath), 0o755))
	old := `{"contract":"media-shelf-request/1","id":"REQ-20261110-100000","kind":"review","status":"failed","created":"2026-11-10T10:00:00+01:00","photos":[],"entries":["REV-0003"],"note":"n","failure":"claude not found","x_extra":1}`
	require.Nil(t, os.WriteFile(oldPath, []byte(old), 0o644))

	code, out := call(t, h, "POST", "/api/requests", map[string]any{"kind": "review", "entries": []string{"REV-0003"}, "notifier": "Hook", "retry_of": "REQ-20261110-100000"}, true)
	assert.Equal(t, http.StatusCreated, code, "retry: %v", out)
	newID := object(t, out, "request")["id"]

	_, got := call(t, h, "GET", "/api/requests/REQ-20261110-100000", nil, false)
	assert.Equal(t, newID, object(t, got, "request")["superseded_by"], "old request not superseded")

	code, _ = call(t, h, "POST", "/api/requests", map[string]any{"kind": "review", "notifier": "Hook", "retry_of": "REQ-20261110-100000"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "retrying twice")

	raw, err := os.ReadFile(oldPath)
	require.Nil(t, err)
	assert.Inside(t, `"x_extra"`, string(raw), "unknown field lost")

	waitNotified(t, h, newID)
}

func TestTheReviewLimitIsTheLongestOfTheCommandNotifiers(t *testing.T) {
	t.Parallel()
	cases := map[string]struct {
		notifiers []config.Notifier
		want      time.Duration
	}{
		"none":        {nil, 0},
		"only URLs":   {[]config.Notifier{{URL: "http://x", Timeout: 900}}, 0},
		"default":     {[]config.Notifier{{Command: []string{"r"}}}, 10 * time.Minute},
		"the longest": {[]config.Notifier{{Command: []string{"a"}, Timeout: 60}, {Command: []string{"b"}, Timeout: 1800}, {URL: "http://x", Timeout: 3600}}, 30 * time.Minute},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			assert.Equal(t, c.want, reviewLimit(c.notifiers))
		})
	}
}

func TestAStalledRequestIsAbandonedWithTheNotifiersLimit(t *testing.T) {
	t.Parallel()
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	reqDir := filepath.Join(photoDir, "requests")
	require.Nil(t, os.MkdirAll(reqDir, 0o755))
	write := func(id string, claimed time.Time) {
		body := `{"contract": "media-shelf-request/1", "id": "` + id + `", "kind": "review", "status": "in_progress", "created": "` +
			claimed.Format(time.RFC3339) + `", "claimed_at": "` + claimed.Format(time.RFC3339) + `", "photos": [], "entries": ["REV-0003"]}`
		require.Nil(t, os.WriteFile(filepath.Join(reqDir, id+".json"), []byte(body), 0o644))
	}
	write("REQ-20261202-100000", time.Now().Add(-2*time.Minute))
	write("REQ-20261202-090000", time.Now().Add(-time.Hour))
	notifiers := []config.Notifier{{Name: "Script", Command: []string{"true"}, Timeout: 600}}
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Notifiers: notifiers}).Handler()

	code, _ := call(t, h, "POST", "/api/requests/REQ-20261202-090000/abandon", nil, false)
	assert.Equal(t, http.StatusForbidden, code, "the header is required")
	code, out := call(t, h, "POST", "/api/requests/REQ-20261202-100000/abandon", nil, true)
	assert.Equal(t, http.StatusBadRequest, code, "within the limit: %v", out)
	code, out = call(t, h, "POST", "/api/requests/REQ-20261202-090000/abandon", nil, true)
	require.Equal(t, http.StatusOK, code, "%v", out)
	assert.Equal[any](t, "failed", out["request"].(map[string]any)["status"])
	code, _ = call(t, h, "POST", "/api/requests/REQ-20261202-000000/abandon", nil, true)
	assert.Equal(t, http.StatusNotFound, code)
}

func TestWishRequests(t *testing.T) {
	dataDir, schemaFile := copyTestProject(t)
	photoDir := t.TempDir()
	for _, name := range []string{"SHOP1.jpg", "SHOP2.jpg"} {
		touch(t, filepath.Join(photoDir, "wishlist", name))
	}
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	notifiers := []config.Notifier{{Name: "Script", Command: []string{"true"}}}
	h := New(st, testPhotos(t, photoDir), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{Notifiers: notifiers}).Handler()

	code, _ := call(t, h, "POST", "/api/requests", map[string]any{"kind": "wish", "notifier": "Script"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "a wish request needs a note or a picture")
	code, _ = call(t, h, "POST", "/api/requests", map[string]any{"kind": "wish", "note": "x", "entries": []string{"REV-0003"}, "notifier": "Script"}, true)
	assert.Equal(t, http.StatusBadRequest, code, "a wish request names wishes, not review entries")

	ids := []string{}
	for _, body := range []map[string]any{
		{"kind": "wish", "photos": []string{"SHOP1.jpg"}, "notifier": "Script"},
		{"kind": "wish", "note": "complete it", "entries": []string{"WSH-0002"}, "photos": []string{"SHOP2.jpg"}, "notifier": "Script"},
	} {
		code, out := call(t, h, "POST", "/api/requests", body, true)
		require.Equal(t, http.StatusCreated, code, "create: %v", out)
		id, _ := object(t, out, "request")["id"].(string)
		waitNotified(t, h, id)
		ids = append(ids, id)
	}

	// a reviewer answers the first one; applying it adds the wish and settles the picture
	path := filepath.Join(photoDir, "requests", ids[0]+".json")
	raw, err := os.ReadFile(path)
	require.Nil(t, err)
	var m map[string]any
	require.Nil(t, json.Unmarshal(raw, &m))
	m["status"] = "proposed"
	m["proposal"] = map[string]any{"by": "test", "operations": []any{
		map[string]any{"op": "add_wish", "fields": map[string]string{"media_type": "movie", "original_title": "Alien"}},
	}}
	raw, _ = json.Marshal(m)
	require.Nil(t, os.WriteFile(path, raw, 0o644))

	code, out := call(t, h, "POST", "/api/requests/"+ids[0]+"/apply", map[string]any{"operations": []int{0}}, true)
	require.Equal(t, http.StatusOK, code, "apply: %v", out)
	assert.DeepEqual(t, []any{"SHOP1.jpg"}, array(t, out, "moved"))
	_, err = os.Stat(filepath.Join(photoDir, "wishlist", "processed", "SHOP1.jpg"))
	assert.Nil(t, err)
	w, _ := st.Wishlist()
	assert.Equal(t, "Alien", w.Items[len(w.Items)-1]["original_title"])

	// rejecting a wish request settles its pictures too
	path = filepath.Join(photoDir, "requests", ids[1]+".json")
	raw, _ = os.ReadFile(path)
	require.Nil(t, json.Unmarshal(raw, &m))
	m["status"] = "proposed"
	m["proposal"] = map[string]any{"by": "test", "operations": []any{}}
	raw, _ = json.Marshal(m)
	require.Nil(t, os.WriteFile(path, raw, 0o644))
	code, _ = call(t, h, "POST", "/api/requests/"+ids[1]+"/reject", map[string]any{"note": "not now"}, true)
	require.Equal(t, http.StatusOK, code)
	_, err = os.Stat(filepath.Join(photoDir, "wishlist", "processed", "SHOP2.jpg"))
	assert.Nil(t, err)
}
