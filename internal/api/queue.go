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
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.UpdateQueue(r.PathValue("id"), ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	moved := s.settlePhotos(item)
	withVersion(w, v)
	return result.JsonOk(queueItemResponse{Item: item, Version: v, Moved: moved})
}

// settlePhotos moves the review photos of a closed entry to review/processed/ when no open
// entry mentions them any more. Failures are logged, not returned: the entry is already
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
			if e["status"] == "open" && containsName(e["photo"], name) {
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

func containsName(list, name string) bool {
	for _, n := range strings.Split(list, "|") {
		if n == name {
			return true
		}
	}
	return false
}
