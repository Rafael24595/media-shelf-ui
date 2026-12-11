package api

import (
	"fmt"
	"net/http"
	"strings"
	"sync"

	"media-shelf-ui/internal/photos"
)

// phoneRule says whether a request to a route may come from the phone (ADR-0033): nil
// closes the route to it.
type phoneRule func(r *http.Request) bool

var (
	// closed routes are for the computer only.
	closed phoneRule
	// open routes serve the phone as they serve the computer: reading.
	open phoneRule = func(*http.Request) bool { return true }
	// phoneUpload lets the phone send photos to catalog or for a review-queue entry; not to
	// the wishlist's folder.
	phoneUpload phoneRule = func(r *http.Request) bool {
		folder := r.URL.Query().Get("folder")
		return folder == photos.PendingFolder || folder == photos.ReviewFolder
	}
)

// phoneRoutes matches a request with the routes open to the phone: a mux of their patterns,
// each with its rule.
var phoneRoutes = sync.OnceValue(func() *http.ServeMux {
	mux := http.NewServeMux()
	for _, rt := range (&server{}).routes() {
		if rt.phone == nil {
			continue
		}
		rule := rt.phone
		mux.HandleFunc(rt.method+" "+muxPattern(rt.pattern), func(w http.ResponseWriter, r *http.Request) {
			if !rule(r) {
				w.WriteHeader(http.StatusForbidden)
			}
		})
	}
	return mux
})

// muxPattern names the go-web parameters of a pattern ({%s}) for a ServeMux: {p0}, {p1}…
func muxPattern(pattern string) string {
	var b strings.Builder
	n := 0
	for {
		i := strings.Index(pattern, "{%s}")
		if i < 0 {
			b.WriteString(pattern)
			return b.String()
		}
		fmt.Fprintf(&b, "%s{p%d}", pattern[:i], n)
		pattern = pattern[i+len("{%s}"):]
		n++
	}
}

// PhoneAllows tells whether a request to the API may come from the phone: its route is
// open to the phone and the route's rule accepts it.
func PhoneAllows(r *http.Request) bool {
	h, pattern := phoneRoutes().Handler(r)
	if pattern == "" {
		return false // no route open to the phone matches
	}
	rec := &statusOnly{status: http.StatusOK}
	h.ServeHTTP(rec, r)
	return rec.status == http.StatusOK
}

// statusOnly keeps the status a rule wrote.
type statusOnly struct {
	header http.Header
	status int
}

func (s *statusOnly) Header() http.Header {
	if s.header == nil {
		s.header = http.Header{}
	}
	return s.header
}
func (s *statusOnly) Write(b []byte) (int, error) { return len(b), nil }
func (s *statusOnly) WriteHeader(status int)      { s.status = status }
