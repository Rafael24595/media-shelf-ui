// Handlers for the removed images of the items (ADR-0041): listed, restored to their item or
// deleted for good, as the photos' trash is. The computer's only.

package api

import (
	"errors"
	"net/http"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/thumbs"
)

func (s *server) deletedList(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	list, err := s.img.DeletedList()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(deletedListResponse{Images: list})
}

func (s *server) deletedFile(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	p, err := s.img.DeletedFile(r.URL.Query().Get("path"))
	if err != nil {
		return failure(err)
	}
	w.Header().Set("Cache-Control", "no-cache")
	return result.FileOk(p)
}

// deletedThumb serves the thumbnail of a removed image; the image itself when it cannot be
// reduced.
func (s *server) deletedThumb(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	rel := r.URL.Query().Get("path")
	p, err := s.img.DeletedThumb(rel)
	if errors.Is(err, thumbs.ErrUnsupported) {
		p, err = s.img.DeletedFile(rel)
	}
	if err != nil {
		return failure(err)
	}
	w.Header().Set("Cache-Control", "no-cache")
	return result.FileOk(p)
}

// restoreDeleted puts a removed image back among its item's images; 409 when the item has an
// image of that name again, or a cover when it is one.
func (s *server) restoreDeleted(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body trashPathBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	img, err := s.img.RestoreDeletedAs(body.Path, body.As)
	if errors.Is(err, images.ErrTaken) {
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "taken", Message: err.Error()})
	}
	if err != nil {
		return failure(err)
	}
	s.img.WarmThumbs()
	return result.JsonOk(img)
}

// purgeDeleted deletes a removed image for good; without a path, every one.
func (s *server) purgeDeleted(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	rel := r.URL.Query().Get("path")
	n := 1
	var err error
	if rel == "" {
		n, err = s.img.EmptyDeleted()
	} else {
		err = s.img.PurgeDeleted(rel)
	}
	if err != nil {
		return failure(err)
	}
	s.img.WarmThumbs()
	return result.JsonOk(purgeResponse{Deleted: n})
}
