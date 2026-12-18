// Handlers for review requests and proposals (ADR-0008).

package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/notify"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/requests"
	"media-shelf-ui/internal/store"
)

func (s *server) requestList(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	list, err := s.rq.List()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(requestListResponse{
		Configured: s.rq.Configured(), Notifiers: s.info.Notifiers, ReviewLimit: int(reviewLimit(s.notifiers).Seconds()),
		HeartbeatGrace: int(requests.HeartbeatGrace.Seconds()), Requests: list,
	})
}

// reviewLimit is the longest time limit of the notifiers that run a command: such a command
// (a reviewer adapter like claude-review) is stopped when it runs out, so a request still with
// its reviewer after that was left behind. URL notifiers only pass the request on and say
// nothing about how long a review takes: 0 when there is no command notifier.
func reviewLimit(notifiers []config.Notifier) time.Duration {
	var limit time.Duration
	for _, n := range notifiers {
		if len(n.Command) > 0 {
			limit = max(limit, n.TimeoutDuration())
		}
	}
	return limit
}

func (s *server) requestGet(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	req, err := s.rq.Get(r.PathValue("id"))
	if err != nil {
		return failure(err)
	}
	checks := []requests.Check{}
	if req.Status == requests.Proposed && req.Problem == "" {
		checks = requests.CheckAll(s.st, req.Proposal)
	}
	return result.JsonOk(requestCheckResponse{Request: req, Checks: checks})
}

// requestFile answers a request's file as it is, to read one that cannot be read as a
// request (ADR-0042). Read only: nothing changes it from here.
func (s *server) requestFile(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	raw, err := s.rq.Raw(r.PathValue("id"))
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(requestFileResponse{Text: string(raw)})
}

// requestCreate creates a request and notifies the chosen reviewer. Requests are only created
// to notify someone: without notifiers there is nothing to create (ADR-0008).
func (s *server) requestCreate(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body requestBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	var n *config.Notifier
	for i := range s.notifiers {
		if s.notifiers[i].Name == body.Notifier {
			n = &s.notifiers[i]
		}
	}
	if n == nil || !s.rq.Configured() {
		return failure(&store.BadRequestError{Msg: "unknown notifier " + strconv.Quote(body.Notifier)})
	}
	for _, p := range body.Photos {
		if !photos.ValidName(p) {
			return failure(&store.BadRequestError{Msg: "invalid photo name " + strconv.Quote(p)})
		}
	}
	ids := entryID // a wish request names wishes (media-shelf ADR-0020)
	if body.Kind == "wish" {
		ids = wishID
		if strings.TrimSpace(body.Note) == "" && len(body.Photos) == 0 {
			return failure(&store.BadRequestError{Msg: "a wish request needs a note or a picture"})
		}
	}
	for _, e := range body.Entries {
		if !ids.MatchString(e) {
			return failure(&store.BadRequestError{Msg: "invalid entry id " + strconv.Quote(e)})
		}
	}
	if body.RetryOf != "" {
		old, err := s.rq.Get(body.RetryOf)
		if err != nil {
			return failure(err)
		}
		if old.Status != requests.Failed || old.SupersededBy != "" {
			return failure(&store.BadRequestError{Msg: "only failed requests not retried yet can be retried"})
		}
	}
	version := ""
	if sch, err := s.st.Schema(); err == nil {
		version = sch.Version
	}
	req, err := s.rq.Create(body.Kind, body.Photos, body.Entries, strings.TrimSpace(body.Note), "media-shelf-ui", version)
	var busy *requests.BusyError
	if errors.As(err, &busy) {
		// asked already: 409, like any other clash with the current state
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "busy", Message: err.Error()})
	}
	if err != nil {
		return failure(&store.BadRequestError{Msg: err.Error()})
	}
	if body.RetryOf != "" {
		if err := s.rq.Supersede(body.RetryOf, req.ID); err != nil {
			log.Errorf("requests: %v", err)
		}
	}
	raw, _ := json.Marshal(req)
	path := s.rq.Path(req.ID)
	notifier := *n
	go func() {
		ok, msg := notify.Send(context.Background(), notifier, path, raw)
		if !ok {
			log.Warningf("notifier %s: %s", notifier.Name, msg)
		}
		if err := s.rq.AddNotification(req.ID, requests.Notification{Notifier: notifier.Name, At: time.Now().Format(time.RFC3339), OK: ok, Message: msg}); err != nil {
			log.Errorf("requests: %v", err)
		}
	}()
	return result.JsonOks(http.StatusCreated, requestResponse{Request: req})
}

func (s *server) requestApply(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body applyBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	req, err := s.rq.Apply(s.st, r.PathValue("id"), body.Operations, body.Note, requests.Hooks{
		EntryUpdated: func(entry store.Item) { s.settlePhotos(entry) },
		RowApplied:   func(op requests.Operation, id string) { s.linkPhotos(op.Photos, id) },
	})
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(appliedResponse{Request: req, Moved: s.settleRequestPhotos(req)})
}

func (s *server) requestReject(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body noteBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	req, err := s.rq.Reject(r.PathValue("id"), body.Note)
	if err != nil {
		return failure(err)
	}
	if req.Kind == "wish" {
		s.settleRequestPhotos(req)
	}
	return result.JsonOk(requestResponse{Request: req})
}

// settleRequestPhotos moves the photos of a request the owner has decided on: those of a
// catalog request (applied) to pending/processed/, the pictures of a wish request (applied
// or rejected, media-shelf ADR-0020) to wishlist/processed/. It returns the names moved.
func (s *server) settleRequestPhotos(req *requests.Request) []string {
	settle := map[string]func(string) (bool, error){"catalog": s.ph.SettlePending, "wish": s.ph.SettleWish}[req.Kind]
	moved := []string{}
	if settle == nil {
		return moved
	}
	for _, p := range req.Photos {
		if ok, err := settle(p); err != nil {
			log.Errorf("photos: %v", err)
		} else if ok {
			moved = append(moved, p)
		}
	}
	return moved
}

func (s *server) requestAbandon(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	req, err := s.rq.Abandon(r.PathValue("id"), reviewLimit(s.notifiers), time.Now())
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(requestResponse{Request: req})
}

func (s *server) requestDelete(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if err := s.rq.Delete(r.PathValue("id")); err != nil {
		return failure(err)
	}
	return result.Accept(http.StatusNoContent)
}

// linkPhotos adds the photos that show a row to its images (ADR-0015). A photo that cannot be
// added is logged: the row itself was applied.
func (s *server) linkPhotos(names []string, id string) {
	if !s.img.Configured() || !s.ph.Configured() {
		return
	}
	for _, name := range names {
		p, err := s.ph.Find(name)
		if err == nil {
			_, err = s.img.Link(id, p)
		}
		if err != nil {
			log.Warningf("images: photo %s for %s: %v", name, id, err)
		}
	}
}
