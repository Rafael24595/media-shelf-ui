// Handlers for syncing the data folder with its remote copy (ADR-0014).

package api

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/remote"
)

// syncStatus answers the state of the sync; without a configuration, configured is false and
// the UI offers nothing.
func (s *server) syncStatus(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if s.sync == nil {
		return result.JsonOk(syncResponse{})
	}
	return result.JsonOk(syncResponse{Configured: true, Status: s.sync.Status(r.Context())})
}

// syncCheck looks at the remote for changes not downloaded.
func (s *server) syncCheck(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if s.sync == nil {
		return notConfigured()
	}
	st, err := s.sync.Check(r.Context())
	return syncResult(st, err)
}

// syncPublish publishes the local changes. The data must pass validation (rule: validate
// after every change), and writes wait until it is done.
func (s *server) syncPublish(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if s.sync == nil {
		return notConfigured()
	}
	current := s.sync.Status(r.Context())
	if !current.Ready || current.Changes == 0 {
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "nothing to publish"})
	}
	report, err := s.st.Validate()
	if err != nil {
		return failure(err)
	}
	if len(report.Errors) > 0 {
		return result.JsonErr(http.StatusUnprocessableEntity, errorResponse{Error: "validation", Message: "the data has validation errors: fix them before publishing", Issues: report.Errors})
	}
	message := fmt.Sprintf("Update data from media-shelf-ui (%d change%s)", current.Changes, plural(current.Changes))
	st, err := s.sync.Publish(r.Context(), message, func(fn func() error) error {
		release := s.st.HoldWrites()
		defer release()
		return fn()
	})
	return syncResult(st, err)
}

// syncPull downloads the remote changes, only when there are no local ones: otherwise they
// would have to be merged, which publishing does.
func (s *server) syncPull(_ http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	if s.sync == nil {
		return notConfigured()
	}
	current := s.sync.Status(r.Context())
	if !current.Ready {
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "the data folder cannot be synced"})
	}
	if current.Changes > 0 {
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "local changes", Message: "publish the local changes first: publishing also brings the remote ones"})
	}
	st, err := s.sync.Pull(r.Context(), s.st.Exclusive)
	return syncResult(st, err)
}

func syncResult(st remote.Status, err error) result.Result {
	var ae *remote.ActionError
	switch {
	case err == nil:
		return result.JsonOk(syncResponse{Configured: true, Status: st})
	case errors.Is(err, remote.ErrBusy):
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "busy", Message: err.Error()})
	case errors.As(err, &ae):
		return result.JsonErr(http.StatusBadGateway, syncErrorResponse{Error: "sync failed", Message: ae.Error(), Undone: ae.Undone})
	default:
		return failure(err)
	}
}

func notConfigured() result.Result {
	return result.JsonErr(http.StatusNotFound, errorResponse{Error: "sync is not configured"})
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}
