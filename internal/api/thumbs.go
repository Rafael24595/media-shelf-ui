package api

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/store"
)

// idOnly checks a row id given alone (the thumbnails are by id, ids are unique across files).
var idOnly = regexp.MustCompile(`^[A-Z]+-[0-9]+$`)

// thumbList answers the version of every cover thumbnail, by id (ADR-0017); empty without
// an images folder. The page shows the preview only for these, asking with the version.
func (s *server) thumbList(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	thumbs, err := s.img.Thumbs()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(thumbListResponse{Thumbs: thumbs})
}

// thumb serves the thumbnail of an item's cover, making it when missing or stale. Asked
// with its current version (?v=), it may be cached for good: a new cover has a new version.
func (s *server) thumb(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	id := r.PathValue("id")
	if !idOnly.MatchString(id) {
		return failure(&store.BadRequestError{Msg: "invalid id"})
	}
	if !s.img.Configured() {
		return failure(images.ErrNotConfigured)
	}
	path, version, err := s.img.Thumb(id)
	if err != nil {
		return failure(err)
	}
	if r.URL.Query().Get("v") == version {
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	return result.FileOk(path)
}

// refreshThumb brings an item's cover thumbnail up to date after a change to its images, so
// the first preview is immediate; a failure only means it is made on request.
func (s *server) refreshThumb(id string) {
	if _, _, err := s.img.Thumb(id); err != nil && !errors.Is(err, images.ErrNoThumb) {
		log.Warningf("thumbnail of %s: %v", id, err)
	}
}
