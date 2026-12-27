// The page shell: static files, and index.html for every UI route (ADR-0005).

package api

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// ServiceWorker is the phone page's service worker (ADR-0058).
const ServiceWorker = "/js/phone/sw.js"

// appShell serves the static files, and index.html for every UI route: a path with no file
// extension outside /api/. Unknown /api/ paths and missing files stay 404. The page carries
// the themes and the default one, theme (ADR-0024).
func appShell(static fs.FS, theme string) http.Handler {
	files := http.FileServerFS(static)
	themes := Themes(static)
	theme = defaultTheme(theme, themes)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p == "/api" || strings.HasPrefix(p, "/api/") {
			http.NotFound(w, r)
			return
		}
		if p != "/" && path.Ext(p) != "" {
			switch {
			case p == ServiceWorker:
				// the phone's worker answers for the whole page, not only for /js/phone/ (ADR-0058)
				w.Header().Set("Service-Worker-Allowed", "/")
			case path.Ext(p) == ".webmanifest":
				// the phone's app manifest (ADR-0060): a type Go and Windows may not know
				w.Header().Set("Content-Type", "application/manifest+json")
			}
			files.ServeHTTP(w, r)
			return
		}
		index, err := fs.ReadFile(static, "index.html")
		if err != nil {
			http.Error(w, "index.html missing", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(themedPage(index, themes, theme))
	})
}
