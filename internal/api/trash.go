// Handlers for deleting photos (ADR-0037): what uses a photo, moving it to the trash with its
// references, and the trash itself. The computer's only: the phone does not delete.

package api

import (
	"net/http"
	"slices"
	"strings"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/requests"
	"media-shelf-ui/internal/store"
)

// undecided are the statuses of a request that still needs its photos: its reviewer has not
// answered, or its proposal waits to be decided.
var undecided = []string{requests.Pending, requests.InProgress, requests.Proposed}

// photoUses finds what uses a photo: the entries whose photo column lists it, and the
// requests that list it, among their photos or in an operation of their proposal.
func (s *server) photoUses(name string) (photoUsesResponse, error) {
	out := photoUsesResponse{Entries: []photoUse{}, Requests: []photoUse{}}
	q, err := s.st.Queue()
	if err != nil {
		return out, err
	}
	out.QueueVersion = q.Version
	n, err := s.ph.Namesakes(name)
	if err != nil {
		return out, err
	}
	out.Namesake = n > 1
	for _, e := range q.Items {
		if containsName(e["photo"], name) {
			out.Entries = append(out.Entries, photoUse{ID: e["id"], Status: e["status"]})
		}
	}
	list, err := s.rq.List()
	if err != nil {
		return out, err
	}
	for _, r := range list {
		if !requestUses(r, name) {
			continue
		}
		blocks := slices.Contains(undecided, r.Status)
		out.Requests = append(out.Requests, photoUse{ID: r.ID, Status: r.Status, Blocks: blocks})
		out.Blocked = out.Blocked || blocks
	}
	return out, nil
}

func requestUses(r *requests.Request, name string) bool {
	if slices.Contains(r.Photos, name) {
		return true
	}
	if r.Proposal == nil {
		return false
	}
	return slices.ContainsFunc(r.Proposal.Operations, func(op requests.Operation) bool { return slices.Contains(op.Photos, name) })
}

func (s *server) photoUsesGet(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	name := r.PathValue("name")
	if _, err := s.ph.Find(name); err != nil {
		return failure(err)
	}
	uses, err := s.photoUses(name)
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(uses)
}

// trashPhoto moves a photo to the trash. The entries that list it lose it from their photo
// column first: the queue's version (If-Match) must be the one the owner was shown them
// with. A request that still needs the photo keeps it from being deleted (409); the decided
// ones keep its name, as their history.
func (s *server) trashPhoto(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	name := r.PathValue("name")
	if _, err := s.ph.Find(name); err != nil {
		return failure(err)
	}
	uses, err := s.photoUses(name)
	if err != nil {
		return failure(err)
	}
	if uses.Blocked {
		ids := []string{}
		for _, u := range uses.Requests {
			if u.Blocks {
				ids = append(ids, u.ID)
			}
		}
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "in use",
			Message: "still needed by " + strings.Join(ids, ", ") + ": decide, reject or delete it first"})
	}
	// another photo keeps the name: the entries keep it too (ADR-0080)
	entries := uses.Entries
	if uses.Namesake {
		entries = nil
	}
	version := ifMatch(r)
	if len(entries) > 0 && version != uses.QueueVersion {
		return failure(store.ErrConflict) // the entries may not be the ones the owner was shown
	}
	changed := []string{}
	for _, u := range entries {
		q, err := s.st.Queue()
		if err != nil {
			return failure(err)
		}
		i := slices.IndexFunc(q.Items, func(e store.Item) bool { return e["id"] == u.ID })
		if i < 0 {
			continue
		}
		left := slices.DeleteFunc(strings.Split(q.Items[i]["photo"], "|"), func(n string) bool { return n == name || n == "" })
		if _, version, err = s.st.UpdateQueue(u.ID, version, map[string]string{"photo": strings.Join(left, "|")}); err != nil {
			return failure(err) // the entries changed so far keep the change: the photo is still there
		}
		changed = append(changed, u.ID)
	}
	t, err := s.ph.Trash(name, r.URL.Query().Get("folder"))
	if err != nil {
		return failure(err)
	}
	if uses.Namesake {
		// the one left may have no clash any more: it settles if its entries are closed (ADR-0080)
		if _, err := SweepReview(s.st, s.ph); err != nil {
			log.Errorf("photos: %v", err)
		}
	}
	s.ph.WarmThumbs()
	if version != "" {
		withVersion(w, version)
	}
	return result.JsonOk(trashResponse{Trashed: t, Entries: changed, QueueVersion: version})
}

func (s *server) trashList(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	list, err := s.ph.TrashList()
	if err != nil {
		return failure(err)
	}
	if list == nil {
		list = []photos.Trashed{}
	}
	return result.JsonOk(trashListResponse{Photos: list})
}

func (s *server) trashFile(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	p, err := s.ph.TrashFile(r.URL.Query().Get("path"))
	if err != nil {
		return failure(err)
	}
	w.Header().Set("Cache-Control", "no-cache")
	return result.FileOk(p)
}

func (s *server) trashThumb(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	rel := r.URL.Query().Get("path")
	p, err := s.ph.TrashThumb(rel)
	if err == photos.ErrUnsupported {
		p, err = s.ph.TrashFile(rel)
	}
	if err != nil {
		return failure(err)
	}
	w.Header().Set("Cache-Control", "no-cache")
	return result.FileOk(p)
}

// restorePhoto puts a photo of the trash back where it was. The entries it was taken from
// do not get it back: the owner adds it to them again if it still belongs there.
func (s *server) restorePhoto(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body trashPathBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	p, err := s.ph.Restore(body.Path)
	if err == photos.ErrTaken {
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "taken", Message: err.Error()})
	}
	if err != nil {
		return failure(err)
	}
	s.ph.WarmThumbs()
	return result.JsonOk(p)
}

// purgePhoto deletes a photo of the trash for good; without a path, every one.
func (s *server) purgePhoto(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	rel := r.URL.Query().Get("path")
	if rel == "" {
		n, err := s.ph.EmptyTrash()
		if err != nil {
			return failure(err)
		}
		s.ph.WarmThumbs()
		return result.JsonOk(purgeResponse{Deleted: n})
	}
	if err := s.ph.Purge(rel); err != nil {
		return failure(err)
	}
	s.ph.WarmThumbs()
	return result.JsonOk(purgeResponse{Deleted: 1})
}
