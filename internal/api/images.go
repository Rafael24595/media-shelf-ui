// Handlers for the images of each item (ADR-0015): list, serve, upload, choose the cover and
// remove (moved aside, never deleted).

package api

import (
	"errors"
	"io"
	"maps"
	"net/http"
	"strconv"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/imagefile"
	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
	"media-shelf-ui/internal/validate"
)

// item checks that the row named in the path exists, so no folder is made for a typo.
func (s *server) item(r *http.Request) (string, error) {
	row, err := s.row(r)
	if err != nil {
		return "", err
	}
	return row["id"], nil
}

// row returns the row named in the path.
func (s *server) row(r *http.Request) (store.Item, error) {
	media, id := r.PathValue("media"), r.PathValue("id")
	c, err := s.st.List(media)
	if err != nil {
		return nil, err
	}
	for _, it := range c.Items {
		if it["id"] == id {
			return it, nil
		}
	}
	return nil, store.ErrNotFound
}

// imageList answers the images of an item and whether a cover lookup is offered for its
// media type; without an images folder, configured is false and the list is empty.
func (s *server) imageList(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if !s.img.Configured() {
		return result.JsonOk(imageListResponse{Images: []images.Image{}})
	}
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	list, err := s.img.List(id)
	if err != nil {
		return failure(err)
	}
	s.refreshThumbs(id) // images copied in by hand get theirs before they are shown
	return result.JsonOk(s.listOf(r, list))
}

func (s *server) image(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	p, err := s.img.Path(id, r.PathValue("name"))
	if err != nil {
		return failure(err)
	}
	// the page asks with ?v=<modified>, so a changed cover gets a new address
	w.Header().Set("Cache-Control", "private, max-age=3600")
	return result.FileOk(p)
}

// imageUpload stores the images of a multipart request ("files"); with cover=true the first
// one saved becomes the cover. Rejected files are reported in "skipped".
func (s *server) imageUpload(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if r.Header.Get(UploadHeader) != "upload" {
		return forbidden()
	}
	if !s.img.Configured() {
		return failure(images.ErrNotConfigured)
	}
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	cover := r.URL.Query().Get("cover") == "true"
	r.Body = http.MaxBytesReader(w, r.Body, 20*photos.MaxUpload)
	mr, err := r.MultipartReader()
	if err != nil {
		return failure(&store.BadRequestError{Msg: "expected multipart/form-data: " + err.Error()})
	}
	saved := []images.Image{}
	skipped := []skippedFile{}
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
		img, err := s.img.Save(id, part, cover && len(saved) == 0)
		_ = part.Close()
		if err != nil {
			skipped = append(skipped, skippedFile{Name: part.FileName(), Reason: err.Error()})
			continue
		}
		saved = append(saved, img)
	}
	if len(saved) > 0 {
		s.refreshThumbs(id)
	}
	status := http.StatusCreated
	if len(saved) == 0 {
		status = http.StatusUnprocessableEntity
	}
	return result.JsonOks(status, imageUploadResponse{Images: saved, Skipped: skipped})
}

func (s *server) imageCover(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	expect, err := expected(r)
	if err != nil {
		return failure(err)
	}
	img, err := s.img.SetCover(id, r.PathValue("name"), expect)
	if err != nil {
		return failure(err)
	}
	s.refreshThumbs(id) // renamed: the cover and the former one have new keys
	return result.JsonOk(img)
}

func (s *server) imageRemove(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	expect, err := expected(r)
	if err != nil {
		return failure(err)
	}
	at, err := s.img.RemoveToTrash(id, r.PathValue("name"), expect)
	if err != nil {
		return failure(err)
	}
	s.refreshThumbs(id) // removing an image removes its thumbnail
	list := s.listOf(r, mustImages(s.img, id))
	list.Deleted = at // where it went, to undo it (ADR-0066)
	return result.JsonOk(list)
}

// listOf answers an item's images, saying whether its media type has a cover lookup and
// which web search, if any, finds a cover by hand.
func (s *server) listOf(r *http.Request, list []images.Image) imageListResponse {
	lookup := s.covers != nil && len(s.covers.Sources(r.PathValue("media"))) > 0
	return imageListResponse{Configured: true, Images: list, CoverLookup: lookup, CoverSearch: s.search}
}

func mustImages(g *images.Gallery, id string) []images.Image {
	list, err := g.List(id)
	if err != nil {
		return []images.Image{}
	}
	return list
}

// coverCandidates looks up covers for an item in the sources configured for its media type
// (ADR-0015, ADR-0016), grouped by source. Nothing is saved: the owner picks one, and
// imageFetch downloads it. Only when every source fails is it an error.
func (s *server) coverCandidates(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if !s.img.Configured() || s.covers == nil {
		return failure(images.ErrNotConfigured)
	}
	row, err := s.row(r)
	if err != nil {
		return failure(err)
	}
	groups, err := s.covers.Find(r.Context(), r.PathValue("media"), s.withPrintedTitle(r.PathValue("media"), row))
	if err != nil {
		log.Warningf("covers: %v", err)
		return result.JsonErr(http.StatusBadGateway, errorResponse{Error: "cover lookup failed", Message: err.Error()})
	}
	for _, g := range groups {
		if g.Error != "" {
			log.Warningf("covers: %s: %s", g.Source, g.Error)
		}
	}
	return result.JsonOk(coverCandidatesResponse{Groups: groups})
}

// coverPreview passes on a candidate's image, so the page only loads images from this
// server. Only the sources' image addresses are fetched.
func (s *server) coverPreview(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if s.covers == nil {
		return failure(images.ErrNotConfigured)
	}
	body, err := s.covers.Fetch(r.Context(), r.URL.Query().Get("url"))
	if errors.Is(err, covers.ErrNotAllowed) {
		return failure(&store.BadRequestError{Msg: err.Error()})
	}
	if err != nil {
		// the page only leaves the candidate out: the log is where a source that refuses
		// previews shows
		log.Warningf("covers: preview failed: %v", err)
		return result.JsonErr(http.StatusBadGateway, errorResponse{Error: "cover preview failed", Message: err.Error()})
	}
	defer func() { _ = body.Close() }() // a response body: nothing to lose
	head := make([]byte, 512)
	n, _ := io.ReadFull(body, head)
	if imagefile.Ext(head[:n]) == "" {
		log.Warningf("covers: preview failed: the source did not answer an image")
		return result.JsonErr(http.StatusBadGateway, errorResponse{Error: "the source did not answer an image"})
	}
	w.Header().Set("Content-Type", http.DetectContentType(head[:n]))
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.WriteHeader(http.StatusOK)
	// the status is sent: a client that goes away or a source cut short can only end it early
	_, _ = w.Write(head[:n])
	_, _ = io.Copy(w, io.LimitReader(body, imagefile.MaxSize))
	return result.Continue() // the response is written
}

// imageFetch downloads a candidate the owner accepted into the item's images.
func (s *server) imageFetch(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if !s.img.Configured() || s.covers == nil {
		return failure(images.ErrNotConfigured)
	}
	id, err := s.item(r)
	if err != nil {
		return failure(err)
	}
	var body fetchBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	src, err := s.covers.Fetch(r.Context(), body.URL)
	if errors.Is(err, covers.ErrNotAllowed) {
		return failure(&store.BadRequestError{Msg: err.Error()})
	}
	if err != nil {
		return result.JsonErr(http.StatusBadGateway, errorResponse{Error: "download failed", Message: err.Error()})
	}
	defer func() { _ = src.Close() }() // a response body: nothing to lose
	img, err := s.img.Save(id, src, body.Cover)
	if errors.Is(err, imagefile.ErrNotImage) {
		return result.JsonErr(http.StatusBadGateway, errorResponse{Error: "the source did not answer an image"})
	}
	if err != nil {
		return failure(err)
	}
	s.refreshThumbs(id)
	return result.JsonOks(http.StatusCreated, img)
}

// expected is ?v=, the modification time in milliseconds of the image the page acts on, as
// its addresses carry it (0: not given, any). ADR-0047.
func expected(r *http.Request) (int64, error) {
	v := r.URL.Query().Get("v")
	if v == "" {
		return 0, nil
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n <= 0 {
		return 0, &store.BadRequestError{Msg: "v must be the image's modification time in milliseconds"}
	}
	return n, nil
}

// withPrintedTitle gives the cover sources, which look for an item by its original title and
// then by its printed title, a title printed on one of its copies: with titles per copy
// (media-shelf ADR-0030) printed_title holds them all, prefixed, the first one other than the
// original is looked for.
func (s *server) withPrintedTitle(media string, row map[string]string) map[string]string {
	sch, err := s.st.Schema()
	if err != nil {
		return row
	}
	mt, ok := sch.MediaTypes[media]
	if !ok {
		return row
	}
	out := maps.Clone(row)
	out["printed_title"] = row["original_title"]
	for _, t := range validate.PrintedTitles(mt, row) {
		if t != row["original_title"] {
			out["printed_title"] = t
			break
		}
	}
	return out
}
