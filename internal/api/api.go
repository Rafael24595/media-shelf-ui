// Package api exposes the store as a small JSON API and serves the embedded web UI.
//
// The routes are documented with OpenAPI (docs.go) and browsable at /swagger/ while the
// server runs; the payloads are the types in types.go.
//
// Request endpoints and uploads need the X-Media-Shelf header (cross-site protection).
//
// Syncing the data folder with its remote copy runs only the configured commands; writes
// are refused while it publishes, and wait while it downloads (ADR-0014).
//
// Closing a review-queue entry moves its photos from review/ to review/processed/ once every
// entry that mentions them is closed (ADR-0006).
//
// Any other GET without a file extension (/movies, /movies/MOV-0012?page=2, /queue…) returns
// index.html: the address bar holds the UI state and the page routes it (ADR-0005).
//
// Write responses carry the new file version in the ETag header and in the body.
//
// Routing, the server's lifetime, the middlewares (Host check, no-cache) and the
// documentation are go-web's (ADR-0011).
package api

import (
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"regexp"
	"strings"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/remote"
	"media-shelf-ui/internal/requests"
	"media-shelf-ui/internal/store"
)

// Info describes the running instance (shown in the UI).
type Info struct {
	Version    string   `json:"version"`
	DataDir    string   `json:"data_dir"`
	SchemaFile string   `json:"schema_file"`
	PhotosDir  string   `json:"photos_dir"`
	ImagesDir  string   `json:"images_dir"`
	Notifiers  []string `json:"notifiers"` // names only
	ConfigFile string   `json:"config_file"`
}

type server struct {
	st        *store.Store
	ph        *photos.Library
	rq        *requests.Box
	notifiers []config.Notifier
	sync      *remote.Remote // nil: no sync configured
	img       *images.Gallery
	covers    *covers.Finder // nil: no cover lookup
	info      Info
}

// Options are the optional parts of the server.
type Options struct {
	Notifiers []config.Notifier // reviewers that can be notified (none: no notifications)
	Sync      *remote.Remote    // publishing and downloading the data (nil: none, ADR-0014)
	Images    *images.Gallery   // item images (nil or not configured: none, ADR-0015)
	Covers    *covers.Finder    // cover lookup in the configured sources (nil: none, ADR-0015, ADR-0016)
	Theme     string            // the default theme of the page ("": system, ADR-0024)
}

// New returns the router serving the API and the web UI. Requests live in the photo folder
// (no folder: no requests). The caller starts it with Listen; tests use Handler.
func New(st *store.Store, ph *photos.Library, static fs.FS, info Info, opts Options) *router.Router {
	s := &server{st: st, ph: ph, rq: requests.New(ph.Root()), notifiers: opts.Notifiers, info: info}
	s.sync = opts.Sync
	s.covers = opts.Covers
	s.img = opts.Images
	if s.img == nil {
		s.img = images.New("")
	}
	s.info.Notifiers = []string{}
	if ph.Configured() {
		for _, n := range opts.Notifiers {
			s.info.Notifiers = append(s.info.Notifiers, n.Name)
		}
	}
	return router.NewRouterWithMux(nil).
		Use(localOnly, noCache).
		DocViewer(documentation(info.Version)).
		RouteDocument(http.MethodGet, s.infoGet, "/api/info", docInfo).
		RouteDocument(http.MethodGet, s.schema, "/api/schema", docSchema).
		RouteDocument(http.MethodGet, s.validate, "/api/validate", docValidate).
		RouteDocument(http.MethodGet, s.list, "/api/items/{%s}", docList).
		RouteDocument(http.MethodPost, s.create, "/api/items/{%s}", docCreate).
		RouteDocument(http.MethodPost, s.reviewed, "/api/items/{%s}/reviewed", docReviewed).
		RouteDocument(http.MethodPatch, s.update, "/api/items/{%s}/{%s}", docUpdate).
		RouteDocument(http.MethodGet, s.imageList, "/api/items/{%s}/{%s}/images", docImageList).
		RouteDocument(http.MethodGet, s.image, "/api/items/{%s}/{%s}/images/{%s}", docImage).
		RouteDocument(http.MethodGet, s.imageThumb, "/api/items/{%s}/{%s}/images/{%s}/thumb", docImageThumb).
		RouteDocument(http.MethodPost, s.imageUpload, "/api/items/{%s}/{%s}/images", docImageUpload).
		RouteDocument(http.MethodPost, requireHeader(s.imageCover), "/api/items/{%s}/{%s}/images/{%s}/cover", docImageCover).
		RouteDocument(http.MethodDelete, requireHeader(s.imageRemove), "/api/items/{%s}/{%s}/images/{%s}", docImageRemove).
		RouteDocument(http.MethodPost, requireHeader(s.imageFetch), "/api/items/{%s}/{%s}/images/fetch", docImageFetch).
		RouteDocument(http.MethodGet, s.coverCandidates, "/api/items/{%s}/{%s}/covers", docCoverCandidates).
		RouteDocument(http.MethodGet, s.coverPreview, "/api/covers/preview", docCoverPreview).
		RouteDocument(http.MethodGet, s.thumbList, "/api/thumbs", docThumbList).
		RouteDocument(http.MethodGet, s.thumb, "/api/thumbs/{%s}", docThumb).
		RouteDocument(http.MethodGet, s.queue, "/api/queue", docQueue).
		RouteDocument(http.MethodPost, s.createQueue, "/api/queue", docCreateQueue).
		RouteDocument(http.MethodPatch, s.updateQueue, "/api/queue/{%s}", docUpdateQueue).
		RouteDocument(http.MethodGet, s.wishlist, "/api/wishlist", docWishlist).
		RouteDocument(http.MethodPost, s.createWish, "/api/wishlist", docCreateWish).
		RouteDocument(http.MethodPatch, s.updateWish, "/api/wishlist/{%s}", docUpdateWish).
		RouteDocument(http.MethodPost, s.acquireWish, "/api/wishlist/{%s}/acquire", docAcquireWish).
		RouteDocument(http.MethodGet, s.photoList, "/api/photos", docPhotoList).
		RouteDocument(http.MethodGet, s.photo, "/api/photos/{%s}", docPhoto).
		RouteDocument(http.MethodGet, s.photoThumb, "/api/photos/{%s}/thumb", docPhotoThumb).
		RouteDocument(http.MethodPost, s.upload, "/api/photos", docUpload).
		RouteDocument(http.MethodGet, s.requestList, "/api/requests", docRequestList).
		RouteDocument(http.MethodGet, s.requestGet, "/api/requests/{%s}", docRequestGet).
		RouteDocument(http.MethodPost, requireHeader(s.requestCreate), "/api/requests", docRequestCreate).
		RouteDocument(http.MethodPost, requireHeader(s.requestApply), "/api/requests/{%s}/apply", docRequestApply).
		RouteDocument(http.MethodPost, requireHeader(s.requestReject), "/api/requests/{%s}/reject", docRequestReject).
		RouteDocument(http.MethodPost, requireHeader(s.requestAbandon), "/api/requests/{%s}/abandon", docRequestAbandon).
		RouteDocument(http.MethodDelete, requireHeader(s.requestDelete), "/api/requests/{%s}", docRequestDelete).
		RouteDocument(http.MethodGet, s.syncStatus, "/api/sync", docSyncStatus).
		RouteDocument(http.MethodPost, requireHeader(s.syncCheck), "/api/sync/check", docSyncCheck).
		RouteDocument(http.MethodPost, requireHeader(s.syncPublish), "/api/sync/publish", docSyncPublish).
		RouteDocument(http.MethodPost, requireHeader(s.syncPull), "/api/sync/pull", docSyncPull).
		Route(http.MethodGet, serve(appShell(static, opts.Theme)), "/")
}

func (s *server) infoGet(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	return result.JsonOk(s.info)
}

// serve adapts a plain handler that writes its own response, such as the file server.
func serve(h http.Handler) router.RequestHandler {
	return func(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
		h.ServeHTTP(w, r)
		return result.Continue()
	}
}

// localOnly rejects requests whose Host is not localhost, as a guard against DNS
// rebinding (the server is only meant to be used from the same machine).
func localOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if i := strings.LastIndex(host, ":"); i >= 0 {
			host = host[:i]
		}
		if host != "127.0.0.1" && host != "localhost" && host != "[::1]" {
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func noCache(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// failure turns an error into its JSON response. Unexpected errors are logged.
func failure(err error) result.Result {
	var ve *store.ValidationError
	var be *store.BadRequestError
	var ie *store.IncompatibleError
	switch {
	case errors.As(err, &ie):
		return result.JsonErr(http.StatusPreconditionFailed, errorResponse{Error: "incompatible", Message: ie.Error(), Issues: ie.Issues})
	case errors.As(err, &ve):
		return result.JsonErr(http.StatusUnprocessableEntity, errorResponse{Error: "validation", Issues: ve.Issues})
	case errors.As(err, &be):
		return result.JsonErr(http.StatusBadRequest, errorResponse{Error: be.Msg})
	case errors.Is(err, images.ErrNotConfigured):
		return result.JsonErr(http.StatusNotFound, errorResponse{Error: err.Error()})
	case errors.Is(err, store.ErrSyncing):
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "syncing", Message: err.Error()})
	case errors.Is(err, store.ErrConflict):
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "conflict", Message: err.Error()})
	case errors.Is(err, store.ErrNotFound), errors.Is(err, requests.ErrNotFound), errors.Is(err, photos.ErrNotFound), errors.Is(err, images.ErrNotFound), errors.Is(err, images.ErrNoThumb):
		return result.JsonErr(http.StatusNotFound, errorResponse{Error: "not found"})
	default:
		log.Errorf("request failed: %v", err)
		return result.JsonErr(http.StatusInternalServerError, errorResponse{Error: err.Error()})
	}
}

// withVersion sets the ETag of a response to the new file version.
func withVersion(w http.ResponseWriter, version string) {
	w.Header().Set("ETag", `"`+version+`"`)
}

func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	if err := dec.Decode(v); err != nil {
		return &store.BadRequestError{Msg: "invalid JSON body: " + err.Error()}
	}
	return nil
}

func ifMatch(r *http.Request) string {
	return strings.Trim(r.Header.Get("If-Match"), `"`)
}

// UploadHeader must be sent with uploads. A plain cross-site form cannot set it, so another
// web page open in the browser cannot post files to this local server (ADR-0007).
const UploadHeader = "X-Media-Shelf"

var entryID = regexp.MustCompile(`^REV-\d{4}$`)
var wishID = regexp.MustCompile(`^WSH-\d{4}$`)

// requireHeader rejects requests without the X-Media-Shelf header, which a page from another
// site cannot add without a CORS preflight this server never grants.
func requireHeader(next router.RequestHandler) router.RequestHandler {
	return func(w http.ResponseWriter, r *http.Request, c *router.Context) result.Result {
		if r.Header.Get(UploadHeader) == "" {
			return forbidden()
		}
		return next(w, r, c)
	}
}

func forbidden() result.Result {
	return result.JsonErr(http.StatusForbidden, errorResponse{Error: "missing " + UploadHeader + " header"})
}
