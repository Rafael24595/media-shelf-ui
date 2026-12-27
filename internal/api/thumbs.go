package api

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
	"media-shelf-ui/internal/thumbs"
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

// coverList answers every cover with its size, by id, and the threshold of low resolution
// (ADR-0039); no covers without an images folder.
func (s *server) coverList(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	covers, err := s.img.CoverSizes()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(coverListResponse{LowBelow: s.lowCover, Covers: covers})
}

// thumb serves the thumbnail of an item's cover, making it when missing or stale. Asked
// with its current version (?v=), it may be cached for good: a new cover has a new version.
func (s *server) thumb(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	return s.coverThumb(w, r, s.img.Thumb)
}

// listThumb serves the small thumbnail of an item's cover (ADR-0059), as thumb does.
func (s *server) listThumb(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	return s.coverThumb(w, r, s.img.ListThumb)
}

func (s *server) coverThumb(w http.ResponseWriter, r *http.Request, of func(id string) (string, string, error)) result.Result {
	id := r.PathValue("id")
	if !idOnly.MatchString(id) {
		return failure(&store.BadRequestError{Msg: "invalid id"})
	}
	if !s.img.Configured() {
		return failure(images.ErrNotConfigured)
	}
	path, version, err := of(id)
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

// refreshThumbs brings an item's thumbnails in line with its images after a change: the
// stale ones go at once and the missing ones are made in the background, so they are
// usually ready by the time the page asks for them (ADR-0019).
func (s *server) refreshThumbs(id string) {
	if s.img.Configured() {
		s.img.RefreshThumbs(id)
	}
}

// imageThumb serves the thumbnail of an item's image (ADR-0019), made when missing or stale;
// for an image that cannot be reduced it serves the image itself, so the page needs no
// special case.
func (s *server) imageThumb(w http.ResponseWriter, r *http.Request, c *router.Context) result.Result {
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	name := r.PathValue("name")
	p, err := s.img.ImageThumb(id, name)
	if errors.Is(err, images.ErrNotFound) {
		return failure(err)
	}
	return serveThumb(w, p, err, id+"/"+name, func() result.Result { return s.image(w, r, c) })
}

// photoThumb serves the thumbnail of a photo (ADR-0019), as imageThumb does.
func (s *server) photoThumb(w http.ResponseWriter, r *http.Request, c *router.Context) result.Result {
	name := r.PathValue("name")
	p, err := s.ph.Thumb(name)
	if errors.Is(err, photos.ErrNotFound) {
		return failure(err)
	}
	return serveThumb(w, p, err, name, func() result.Result { return s.photo(w, r, c) })
}

// serveThumb serves the thumbnail at file, or the original when it could not be made (an
// unexpected failure is logged: the page still shows the image). The page asks with
// ?v=<modified>, so a changed image gets a new address and the browser may keep this one.
func serveThumb(w http.ResponseWriter, file string, err error, what string, original func() result.Result) result.Result {
	if err != nil {
		if !errors.Is(err, thumbs.ErrUnsupported) {
			log.Warningf("thumbnail of %s: %v", what, err)
		}
		return original()
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	return result.FileOk(file)
}
