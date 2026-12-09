// Handlers for photos: list, serve by name, upload (ADR-0006, ADR-0007).

package api

import (
	"io"
	"net/http"
	"strings"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

func (s *server) photoList(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	list, err := s.ph.List()
	if err != nil {
		return failure(err)
	}
	if list == nil {
		list = []photos.Photo{}
	}
	s.ph.RefreshThumbs(list) // photos copied in by hand get theirs before they are shown (ADR-0019)
	return result.JsonOk(photoListResponse{Configured: s.ph.Configured(), Photos: list})
}

// upload stores the photos of a multipart request ("files") in pending/ or review/. With
// entry, names start with the entry id so the photos are bound to it (media-shelf ADR-0010).
// Each file is checked on its own: rejected files are reported in "skipped". A file with the
// same bytes as a photo already in the folder is not stored again: that photo is returned
// and named in "reused" (ADR-0029); the caller adds it to the entry.
func (s *server) upload(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if r.Header.Get(UploadHeader) != "upload" {
		return forbidden()
	}
	if !s.ph.Configured() {
		return failure(&store.BadRequestError{Msg: "photo folder not configured (photos_dir)"})
	}
	folder := r.URL.Query().Get("folder")
	if folder != photos.PendingFolder && folder != photos.ReviewFolder && folder != photos.WishlistFolder {
		return failure(&store.BadRequestError{Msg: "folder must be pending, review or wishlist"})
	}
	entry := r.URL.Query().Get("entry")
	if entry != "" {
		if !entryID.MatchString(entry) || folder != photos.ReviewFolder {
			return failure(&store.BadRequestError{Msg: "entry must be a review-queue id, with folder=review"})
		}
		q, err := s.st.Queue()
		if err != nil {
			return failure(err)
		}
		found := false
		for _, e := range q.Items {
			found = found || e["id"] == entry
		}
		if !found {
			return failure(store.ErrNotFound)
		}
	}
	r.Body = http.MaxBytesReader(w, r.Body, 20*photos.MaxUpload)
	mr, err := r.MultipartReader()
	if err != nil {
		return failure(&store.BadRequestError{Msg: "expected multipart/form-data: " + err.Error()})
	}
	saved := []photos.Photo{}
	skipped := []skippedFile{}
	reused := []string{}
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			skipped = append(skipped, skippedFile{Reason: err.Error()})
			break
		}
		if part.FormName() != "files" || part.FileName() == "" {
			_ = part.Close() // a form part: nothing to lose
			continue
		}
		base := photos.SafeName(part.FileName())
		if entry != "" && !strings.HasPrefix(base, entry) {
			base = entry + "_" + base
		}
		p, again, err := s.ph.SaveUnique(folder, base, part)
		_ = part.Close()
		if err != nil {
			skipped = append(skipped, skippedFile{Name: part.FileName(), Reason: err.Error()})
			continue
		}
		saved = append(saved, p)
		if again {
			reused = append(reused, p.Name)
		}
	}
	if len(saved) > 0 {
		s.ph.WarmThumbs()
	}
	status := http.StatusCreated
	if len(saved) == 0 {
		status = http.StatusUnprocessableEntity
	}
	return result.JsonOks(status, uploadResponse{Photos: saved, Skipped: skipped, Reused: reused})
}

func (s *server) photo(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	p, err := s.ph.Find(r.PathValue("name"))
	if err != nil {
		return failure(err)
	}
	// photos do not change once taken: let the browser keep them for a while
	w.Header().Set("Cache-Control", "private, max-age=3600")
	return result.FileOk(p)
}
