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
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"regexp"
	"strings"

	"github.com/Rafael24595/go-log/log"
	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/docs"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/config"
	"media-shelf-ui/internal/covers"
	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/phone"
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
	covers    *covers.Finder      // nil: no cover lookup
	search    *config.CoverSearch // nil: no web search for a cover (ADR-0046)
	lowCover  int                 // the longer side under which a cover is low resolution (ADR-0039)
	phone     PhoneAccess         // nil: the phone's listener is off (ADR-0033)
	info      Info
}

// Options are the optional parts of the server.
type Options struct {
	Notifiers []config.Notifier   // reviewers that can be notified (none: no notifications)
	Sync      *remote.Remote      // publishing and downloading the data (nil: none, ADR-0014)
	Images    *images.Gallery     // item images (nil or not configured: none, ADR-0015)
	Covers    *covers.Finder      // cover lookup in the configured sources (nil: none, ADR-0015, ADR-0016)
	Theme     string              // the default theme of the page ("": system, ADR-0024)
	Phone     PhoneAccess         // the phone's listener, for the computer's panel (nil: off, ADR-0033)
	LowCover  int                 // the longer side under which a cover counts as low resolution (0: config's default, ADR-0039)
	Search    *config.CoverSearch // a web search for a cover, opened by hand (nil: none, ADR-0046)
}

// New returns the router serving the API and the web UI. Requests live in the photo folder
// (no folder: no requests). The caller starts it with Listen; tests use Handler.
func New(st *store.Store, ph *photos.Library, static fs.FS, info Info, opts Options) *router.Router {
	s := &server{st: st, ph: ph, rq: requests.New(ph.Root()), notifiers: opts.Notifiers, info: info}
	s.sync = opts.Sync
	s.covers = opts.Covers
	s.search = opts.Search
	s.phone = opts.Phone
	s.img = opts.Images
	s.lowCover = opts.LowCover
	if s.lowCover <= 0 {
		s.lowCover = config.DefaultLowCoverPixels
	}
	if s.img == nil {
		s.img = images.New("")
	}
	s.info.Notifiers = []string{}
	if ph.Configured() {
		for _, n := range opts.Notifiers {
			s.info.Notifiers = append(s.info.Notifiers, n.Name)
		}
	}
	r := router.NewRouterWithMux(nil).
		Use(localOnly, noCache, revalidate).
		DocViewer(documentation(info.Version))
	for _, rt := range s.routes() {
		r.RouteDocument(rt.method, rt.handler, rt.pattern, rt.doc)
	}
	return r.Route(http.MethodGet, serve(appShell(static, opts.Theme)), "/")
}

// route is an API route: its method, go-web pattern ("{%s}" for each parameter of its doc),
// handler, documentation and whether a phone may use it (ADR-0033).
type route struct {
	method  string
	pattern string
	handler router.RequestHandler
	doc     docs.DocRoute
	phone   phoneRule
}

// routes are the API routes, in the order they are documented. A new route is closed to
// the phone until its phone column says otherwise (phone.go).
func (s *server) routes() []route {
	return []route{
		{http.MethodGet, "/api/info", s.infoGet, docInfo, closed},
		{http.MethodGet, "/api/schema", s.schema, docSchema, open},
		{http.MethodGet, "/api/manifest", s.manifest, docManifest, open},
		{http.MethodGet, "/api/validate", s.validate, docValidate, closed},
		{http.MethodGet, "/api/items/{%s}", s.list, docList, open},
		{http.MethodPost, "/api/items/{%s}", s.create, docCreate, closed},
		{http.MethodPost, "/api/items/{%s}/reviewed", s.reviewed, docReviewed, closed},
		{http.MethodPatch, "/api/items/{%s}/{%s}", s.update, docUpdate, closed},
		{http.MethodGet, "/api/items/{%s}/{%s}/images", s.imageList, docImageList, open},
		{http.MethodGet, "/api/items/{%s}/{%s}/images/{%s}", s.image, docImage, open},
		{http.MethodGet, "/api/items/{%s}/{%s}/images/{%s}/thumb", s.imageThumb, docImageThumb, open},
		{http.MethodPost, "/api/items/{%s}/{%s}/images", s.imageUpload, docImageUpload, closed},
		{http.MethodPost, "/api/items/{%s}/{%s}/images/{%s}/cover", requireHeader(s.imageCover), docImageCover, closed},
		{http.MethodDelete, "/api/items/{%s}/{%s}/images/{%s}", requireHeader(s.imageRemove), docImageRemove, closed},
		{http.MethodPost, "/api/items/{%s}/{%s}/images/fetch", requireHeader(s.imageFetch), docImageFetch, closed},
		{http.MethodGet, "/api/items/{%s}/{%s}/covers", s.coverCandidates, docCoverCandidates, closed},
		{http.MethodGet, "/api/covers/preview", s.coverPreview, docCoverPreview, closed},
		{http.MethodGet, "/api/covers", s.coverList, docCoverList, closed},
		{http.MethodGet, "/api/stats", s.stats, docStats, closed},
		{http.MethodGet, "/api/profile", s.profileGet, docProfile, open},
		{http.MethodGet, "/api/thumbs", s.thumbList, docThumbList, open},
		{http.MethodGet, "/api/thumbs/{%s}", s.thumb, docThumb, open},
		{http.MethodGet, "/api/thumbs/{%s}/small", s.listThumb, docListThumb, open},
		{http.MethodGet, "/api/queue", s.queue, docQueue, open},
		{http.MethodPost, "/api/queue", s.createQueue, docCreateQueue, closed},
		{http.MethodPatch, "/api/queue/{%s}", s.updateQueue, docUpdateQueue, closed},
		{http.MethodGet, "/api/wishlist", s.wishlist, docWishlist, open},
		{http.MethodPost, "/api/wishlist", s.createWish, docCreateWish, closed},
		{http.MethodPatch, "/api/wishlist/{%s}", s.updateWish, docUpdateWish, closed},
		{http.MethodPost, "/api/wishlist/{%s}/acquire", s.acquireWish, docAcquireWish, closed},
		{http.MethodGet, "/api/photos", s.photoList, docPhotoList, open},
		{http.MethodGet, "/api/photos/{%s}", s.photo, docPhoto, open},
		{http.MethodGet, "/api/photos/{%s}/thumb", s.photoThumb, docPhotoThumb, open},
		{http.MethodPost, "/api/photos", s.upload, docUpload, phoneUpload},
		{http.MethodGet, "/api/photos/{%s}/uses", s.photoUsesGet, docPhotoUses, closed},
		{http.MethodPost, "/api/photos/{%s}/trash", requireHeader(s.trashPhoto), docTrashPhoto, closed},
		{http.MethodGet, "/api/trash", s.trashList, docTrashList, closed},
		{http.MethodGet, "/api/trash/photo", s.trashFile, docTrashFile, closed},
		{http.MethodGet, "/api/trash/thumb", s.trashThumb, docTrashThumb, closed},
		{http.MethodPost, "/api/trash/restore", requireHeader(s.restorePhoto), docRestorePhoto, closed},
		{http.MethodDelete, "/api/trash", requireHeader(s.purgePhoto), docPurgePhoto, closed},
		{http.MethodGet, "/api/deleted-images", s.deletedList, docDeletedList, closed},
		{http.MethodGet, "/api/deleted-images/image", s.deletedFile, docDeletedFile, closed},
		{http.MethodGet, "/api/deleted-images/thumb", s.deletedThumb, docDeletedThumb, closed},
		{http.MethodPost, "/api/deleted-images/restore", requireHeader(s.restoreDeleted), docRestoreDeleted, closed},
		{http.MethodDelete, "/api/deleted-images", requireHeader(s.purgeDeleted), docPurgeDeleted, closed},
		{http.MethodGet, "/api/requests", s.requestList, docRequestList, open},
		{http.MethodGet, "/api/requests/{%s}", s.requestGet, docRequestGet, closed},
		{http.MethodGet, "/api/requests/{%s}/file", s.requestFile, docRequestFile, closed},
		{http.MethodPost, "/api/requests", requireHeader(s.requestCreate), docRequestCreate, closed},
		{http.MethodPost, "/api/requests/{%s}/apply", requireHeader(s.requestApply), docRequestApply, closed},
		{http.MethodPost, "/api/requests/{%s}/reject", requireHeader(s.requestReject), docRequestReject, closed},
		{http.MethodPost, "/api/requests/{%s}/abandon", requireHeader(s.requestAbandon), docRequestAbandon, closed},
		{http.MethodDelete, "/api/requests/{%s}", requireHeader(s.requestDelete), docRequestDelete, closed},
		{http.MethodGet, "/api/sync", s.syncStatus, docSyncStatus, closed},
		{http.MethodPost, "/api/sync/check", requireHeader(s.syncCheck), docSyncCheck, closed},
		{http.MethodPost, "/api/sync/publish", requireHeader(s.syncPublish), docSyncPublish, closed},
		{http.MethodPost, "/api/sync/pull", requireHeader(s.syncPull), docSyncPull, closed},
		{http.MethodGet, "/api/phone", s.phoneGet, docPhone, closed},
		{http.MethodPost, "/api/phone/code", requireHeader(s.phoneRenew), docPhoneRenew, closed},
		{http.MethodGet, "/api/phone/qr", s.phoneQR, docPhoneQR, closed},
		{http.MethodPost, "/api/phone/pause", requireHeader(s.phonePause), docPhonePause, closed},
		{http.MethodPost, "/api/phone/resume", requireHeader(s.phoneResume), docPhoneResume, closed},
		{http.MethodPatch, "/api/phone/devices/{%s}", requireHeader(s.phoneRename), docPhoneRename, closed},
		{http.MethodDelete, "/api/phone/devices/{%s}", requireHeader(s.phoneSignOut), docPhoneSignOut, closed},
		{http.MethodDelete, "/api/phone/devices", requireHeader(s.phoneSignOutAll), docPhoneSignOutAll, closed},
	}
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
// rebinding (the server is only meant to be used from the same machine). Requests from the
// phone's listener pass: its guard has checked their Host already (ADR-0033).
func localOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if phone.FromPhone(r) {
			next.ServeHTTP(w, r)
			return
		}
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

// revalidated are the lists the interface reloads behind every page (web/src/main.ts): the
// items of a media type, the queue, the wishlist, the photos and the requests.
var revalidated = regexp.MustCompile(`^/api/(items/[^/]+|queue|wishlist|photos|requests)$`)

// revalidate answers a reload of a list that has not changed with 304 and no body: such a
// GET has an ETag (the data file's version, or else the hash of its answer), and a request
// whose If-None-Match holds it gets nothing back, so the interface keeps what it has without receiving and reading it again.
// The answer is still built (reading the files is what tells whether they changed); what is
// saved is sending and parsing it.
func revalidate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || !revalidated.MatchString(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		rec := &recorder{header: http.Header{}, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		for k, v := range rec.header {
			w.Header()[k] = v
		}
		if rec.status == http.StatusOK {
			// the data files already answer with their version, which writes send back
			// in If-Match; the others get the hash of their answer
			tag := w.Header().Get("ETag")
			if tag == "" {
				sum := sha256.Sum256(rec.body.Bytes())
				tag = `"` + hex.EncodeToString(sum[:12]) + `"`
				w.Header().Set("ETag", tag)
			}
			if r.Header.Get("If-None-Match") == tag {
				w.Header().Del("Content-Length")
				w.WriteHeader(http.StatusNotModified)
				return
			}
		}
		w.WriteHeader(rec.status)
		_, _ = w.Write(rec.body.Bytes())
	})
}

// recorder keeps a response to send it, or not, once it is whole.
type recorder struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (rec *recorder) Header() http.Header         { return rec.header }
func (rec *recorder) WriteHeader(status int)      { rec.status = status }
func (rec *recorder) Write(b []byte) (int, error) { return rec.body.Write(b) }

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
	case errors.Is(err, images.ErrChanged):
		return result.JsonErr(http.StatusConflict, errorResponse{Error: "changed", Message: "The images changed meanwhile: they are shown again as they are now"})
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
