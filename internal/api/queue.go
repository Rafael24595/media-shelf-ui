// Handlers for the review queue, and moving review photos once their entries are closed
// (ADR-0006).

package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/store"
)

func (s *server) queue(w http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	c, err := s.st.Queue()
	if err != nil {
		return failure(err)
	}
	withVersion(w, c.Version)
	return result.JsonOk(c)
}

func (s *server) createQueue(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.CreateQueue(ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOks(http.StatusCreated, itemResponse{Item: item, Version: v})
}

func (s *server) updateQueue(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body queuePatchBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.UpdateQueue(r.PathValue("id"), ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	unbound, v := s.unbindPhotos(item, body.Unbind, v)
	moved := s.settlePhotos(item)
	withVersion(w, v)
	return result.JsonOk(queueItemResponse{Item: item, Version: v, Moved: moved, Unbound: unbound})
}

// unbindPhotos renames the photos named after an entry that its column no longer lists, so
// that no entry has them (ADR-0029), and follows the new names in the entries that list them.
// It returns the old and new names and the file version after the last write.
func (s *server) unbindPhotos(item store.Item, names []string, version string) (map[string]string, string) {
	unbound := map[string]string{}
	for _, name := range names {
		if !namedAfter(item["id"], name) || containsName(item["photo"], name) {
			continue
		}
		p, err := s.ph.Unbind(name, item["id"])
		if err != nil {
			log.Warningf("photo %s stays bound to %s: %v", name, item["id"], err)
			continue
		}
		unbound[name] = p.Name
		version = s.renamePhoto(name, p.Name, version)
	}
	return unbound, version
}

// renamePhoto replaces a photo's name in the photo column of every entry that lists it.
func (s *server) renamePhoto(from, to, version string) string {
	q, err := s.st.Queue()
	if err != nil {
		log.Warningf("photo %s renamed to %s, but the queue could not be read: %v", from, to, err)
		return version
	}
	version = q.Version
	for _, e := range q.Items {
		if !containsName(e["photo"], from) {
			continue
		}
		names := strings.Split(e["photo"], "|")
		for i, n := range names {
			if n == from {
				names[i] = to
			}
		}
		_, v, err := s.st.UpdateQueue(e["id"], version, map[string]string{"photo": strings.Join(names, "|")})
		if err != nil {
			log.Warningf("photo %s renamed to %s, but %s still lists the old name: %v", from, to, e["id"], err)
			continue
		}
		version = v
	}
	return version
}

// settlePhotos sweeps review/ once an entry is closed (SweepReview): its photos, those named
// after it but not in its column included, leave review/ when no open entry mentions them.
// Failures are logged, not returned: the entry is already saved and a photo left in review/ is
// still found by name.
func (s *server) settlePhotos(entry store.Item) []string {
	if !s.ph.Configured() || entry["status"] == "open" {
		return []string{}
	}
	moved, err := SweepReview(s.st, s.ph)
	if err != nil {
		log.Errorf("photos: %v", err)
	}
	return moved
}

// SweepReview settles every photo directly in review/ that no open entry of the queue
// mentions, by listing it or by being named after it (a photo uploaded to an entry, not in its
// column until that entry is saved, ADR-0006), since a photo may be added to several entries
// (ADR-0027): it moves to review/processed/, or to the trash when it is a copy of the one there
// (ADR-0079). A different photo of the same name stays, and is logged. It returns the photos
// that left review/. At start-up and after an entry is closed, so that none is left behind.
func SweepReview(st *store.Store, ph *photos.Library) ([]string, error) {
	moved := []string{}
	if !ph.Configured() {
		return moved, nil
	}
	list, err := ph.List()
	if err != nil {
		return moved, err
	}
	q, err := st.Queue()
	if err != nil {
		return moved, err
	}
	for _, p := range list {
		if p.Folder != photos.ReviewFolder || mentionedOpen(q.Items, p.Name) {
			continue
		}
		ok, err := ph.Settle(p.Name)
		if errors.Is(err, photos.ErrClash) {
			log.Warningf("photos: %v; both are kept until one is deleted", err)
			continue
		}
		if err != nil {
			return moved, err
		}
		if ok {
			moved = append(moved, p.Name)
		}
	}
	return moved, nil
}

// mentionedOpen tells whether an open entry lists the photo or is the one it is named after.
func mentionedOpen(entries []store.Item, name string) bool {
	for _, e := range entries {
		if e["status"] == "open" && (containsName(e["photo"], name) || namedAfter(e["id"], name)) {
			return true
		}
	}
	return false
}

// namedAfter tells whether a photo's name starts with an entry id: REV-0004_box.jpg is
// REV-0004's, REV-00041.jpg is not.
func namedAfter(id, name string) bool {
	rest, ok := strings.CutPrefix(name, id)
	return ok && id != "" && (rest == "" || rest[0] < '0' || rest[0] > '9')
}

func containsName(list, name string) bool {
	for _, n := range strings.Split(list, "|") {
		if n == name {
			return true
		}
	}
	return false
}
