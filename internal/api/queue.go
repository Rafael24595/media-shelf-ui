// Handlers for the review queue, and moving review photos once their entries are closed
// (ADR-0006).

package api

import (
	"net/http"
	"strings"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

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

// settlePhotos moves the review photos of a closed entry to review/processed/ when no open
// entry mentions them any more: lists them, or is the entry they are named after (a photo
// uploaded to an entry, not in its column until that entry is saved, ADR-0006), since a
// photo may be added to several entries (ADR-0027). Failures are logged, not returned: the entry is already
// saved and a photo left in review/ is still found by name.
func (s *server) settlePhotos(entry store.Item) []string {
	moved := []string{}
	if !s.ph.Configured() || entry["status"] == "open" || entry["photo"] == "" {
		return moved
	}
	q, err := s.st.Queue()
	if err != nil {
		log.Errorf("photos: %v", err)
		return moved
	}
	for _, name := range strings.Split(entry["photo"], "|") {
		stillOpen := false
		for _, e := range q.Items {
			if e["status"] == "open" && (containsName(e["photo"], name) || namedAfter(e["id"], name)) {
				stillOpen = true
				break
			}
		}
		if stillOpen {
			continue
		}
		ok, err := s.ph.Settle(name)
		if err != nil {
			log.Errorf("photos: %v", err)
		}
		if ok {
			moved = append(moved, name)
		}
	}
	return moved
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
