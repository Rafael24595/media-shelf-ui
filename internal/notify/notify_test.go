package notify

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/Rafael24595/go-assert/assert"

	"media-shelf-ui/internal/config"
)

func TestCommand(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
	dir := t.TempDir()
	out := filepath.Join(dir, "out.txt")
	n := config.Notifier{Name: "t", Command: []string{"sh", "-c", `cat > "$1"; echo "got $0"`, "{request}", out}}
	ok, msg := Send(context.Background(), n, "/x/REQ-1.json", []byte(`{"id":"REQ-1"}`))
	assert.True(t, ok, "%s", msg)
	assert.Equal(t, "got /x/REQ-1.json", msg)
	b, _ := os.ReadFile(out)
	assert.Equal(t, `{"id":"REQ-1"}`, string(b), "stdin not passed")

	fail := config.Notifier{Name: "f", Command: []string{"sh", "-c", "echo boom; exit 3"}}
	ok, msg = Send(context.Background(), fail, "p", nil)
	assert.False(t, ok, "a failing command must not report success")
	assert.Inside(t, "boom", msg)

	slow := config.Notifier{Name: "s", Command: []string{"sh", "-c", "sleep 5"}, Timeout: 1}
	ok, msg = Send(context.Background(), slow, "p", nil)
	assert.False(t, ok, "a slow command must time out")
	assert.Inside(t, "timed out", msg)
}

func TestURL(t *testing.T) {
	var got string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got = r.Header.Get("Content-Type") + " " + string(b)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()
	ok, _ := Send(context.Background(), config.Notifier{Name: "u", URL: srv.URL}, "p", []byte(`{"id":"REQ-1"}`))
	assert.True(t, ok)
	assert.Equal(t, `application/json {"id":"REQ-1"}`, got)
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Error(w, "nope", 500) }))
	defer bad.Close()
	ok, msg := Send(context.Background(), config.Notifier{Name: "b", URL: bad.URL}, "p", nil)
	assert.False(t, ok, "an HTTP 500 must not report success")
	assert.Inside(t, "500", msg)
}
