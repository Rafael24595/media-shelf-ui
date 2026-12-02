// The page shell: static files, and index.html for every UI route (ADR-0005).

package api

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// appShell serves the static files, and index.html for every UI route: a path with no file
// extension outside /api/. Unknown /api/ paths and missing files stay 404.
func appShell(static fs.FS) http.Handler {
	files := http.FileServerFS(static)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p == "/api" || strings.HasPrefix(p, "/api/") {
			http.NotFound(w, r)
			return
		}
		if p == "/" || path.Ext(p) != "" {
			files.ServeHTTP(w, r)
			return
		}
		index, err := fs.ReadFile(static, "index.html")
		if err != nil {
			http.Error(w, "index.html missing", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(index)
	})
}
