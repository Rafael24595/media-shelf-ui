// Package requests implements media-shelf's review request / proposal contract
// (media-shelf-request/1, media-shelf ADR-0011; this tool's ADR-0008).
//
// Requests are JSON files in <photos_dir>/requests/. Reviewers create and fill them; this
// package lists them, creates new ones, checks a proposal against the current data and
// applies the operations the owner approved, through the store (so every change is
// validated). Unknown fields of a request are kept when it is rewritten.
package requests

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/store"
)

// Contract is the value of the "contract" field this package understands.
const Contract = "media-shelf-request/1"

// Folder is the subfolder of the photo folder that holds requests.
const Folder = "requests"

// Statuses of a request.
const (
	Pending    = "pending"
	InProgress = "in_progress"
	Proposed   = "proposed"
	Applied    = "applied"
	Rejected   = "rejected"
	Failed     = "failed"
)

// ErrNotFound is returned for an unknown request id.
var ErrNotFound = errors.New("request not found")

// Change is the value a reviewer saw and the one it proposes.
type Change struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// Evidence is what an operation rests on: photos and their positions, source URLs. The
// contract makes it a list; a single string, as a reviewer may write it, is read as a list of
// one, so a slip of form in what is only shown does not make the whole request unreadable.
// Only here: the fields that decide what is written stay strict.
type Evidence []string

// UnmarshalJSON reads a list of strings, or a string as a list of one.
func (e *Evidence) UnmarshalJSON(b []byte) error {
	var one string
	if err := json.Unmarshal(b, &one); err == nil {
		*e = Evidence{one}
		return nil
	}
	var many []string
	if err := json.Unmarshal(b, &many); err != nil {
		return err
	}
	*e = many
	return nil
}

// Operation is one step of a proposal.
type Operation struct {
	Op       string            `json:"op"`
	Media    string            `json:"media,omitempty"`
	ID       string            `json:"id,omitempty"`
	Ref      string            `json:"ref,omitempty"`
	Fields   map[string]string `json:"fields,omitempty"`
	Changes  map[string]Change `json:"changes,omitempty"`
	Why      string            `json:"why,omitempty"`
	Evidence Evidence          `json:"evidence,omitempty"`
	// Photos are the photos (names under photos_dir) that show the row of an add_row or
	// update_row; once applied, they are added to the row's images (ADR-0015).
	Photos []string `json:"photos,omitempty"`
}

// Proposal is a reviewer's answer to a request.
type Proposal struct {
	By         string      `json:"by,omitempty"`
	At         string      `json:"at,omitempty"`
	Summary    string      `json:"summary,omitempty"`
	Operations []Operation `json:"operations"`
}

// Notification records one attempt to notify a reviewer.
type Notification struct {
	Notifier string `json:"notifier"`
	At       string `json:"at"`
	OK       bool   `json:"ok"`
	Message  string `json:"message,omitempty"`
}

// Result is the outcome of one operation when applying.
type Result struct {
	Index   int    `json:"index"`
	Status  string `json:"status"` // applied, conflict, invalid, skipped, not_selected
	ID      string `json:"id,omitempty"`
	Message string `json:"message,omitempty"`
}

// Review records what the owner did with a proposal.
type Review struct {
	At      string   `json:"at"`
	Note    string   `json:"note,omitempty"`
	Results []Result `json:"results,omitempty"`
}

// Request is the typed view of a request file.
type Request struct {
	Contract      string         `json:"contract"`
	ID            string         `json:"id"`
	Kind          string         `json:"kind"`
	Status        string         `json:"status"`
	Created       string         `json:"created"`
	CreatedBy     string         `json:"created_by,omitempty"`
	SchemaVersion string         `json:"schema_version,omitempty"`
	Photos        []string       `json:"photos"`
	Entries       []string       `json:"entries"`
	Note          string         `json:"note,omitempty"`
	ClaimedBy     string         `json:"claimed_by,omitempty"`
	ClaimedAt     string         `json:"claimed_at,omitempty"`
	HeartbeatAt   string         `json:"heartbeat_at,omitempty"` // refreshed by a reviewer that beats (ADR-0016)
	Proposal      *Proposal      `json:"proposal,omitempty"`
	Failure       string         `json:"failure,omitempty"`
	Notifications []Notification `json:"notifications,omitempty"`
	Review        *Review        `json:"review,omitempty"`
	SupersededBy  string         `json:"superseded_by,omitempty"` // a failed request retried as a new one
	// Problem is set when the file could not be read or does not follow the contract;
	// ProblemLine, when known, is the line of the file where reading it failed.
	Problem     string `json:"problem,omitempty"`
	ProblemLine int    `json:"problem_line,omitempty"`
}

// Check is the state of one operation against the current data, before applying.
type Check struct {
	Index   int    `json:"index"`
	Status  string `json:"status"` // ok, duplicate (one row per title, ADR-0038), conflict, invalid
	Message string `json:"message,omitempty"`
}

// Hooks lets the caller react to applied operations (e.g. move photos).
type Hooks struct {
	EntryUpdated func(entry store.Item)
	// RowApplied is called after an add_row or update_row is applied, with the row's id.
	RowApplied func(op Operation, id string)
}

// Box is the requests folder.
type Box struct {
	dir      string
	mu       sync.Mutex // around reading and writing a file
	createMu sync.Mutex // one creation at a time, from checking what is busy to writing
}

// New returns the box in <photosDir>/requests ("" photosDir: not configured).
func New(photosDir string) *Box {
	if photosDir == "" {
		return &Box{}
	}
	return &Box{dir: filepath.Join(photosDir, Folder)}
}

// Configured reports whether requests can be used (a photo folder is configured).
func (b *Box) Configured() bool { return b.dir != "" }

// Path returns the file of a request id.
func (b *Box) Path(id string) string { return filepath.Join(b.dir, id+".json") }

var idPattern = regexp.MustCompile(`^REQ-\d{8}-\d{6}(-\d+)?$`)

// List returns every request, newest first. Unreadable files are listed with Problem set.
func (b *Box) List() ([]*Request, error) {
	if !b.Configured() {
		return []*Request{}, nil
	}
	entries, err := os.ReadDir(b.dir)
	if errors.Is(err, os.ErrNotExist) {
		return []*Request{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := []*Request{}
	for _, e := range entries {
		id := strings.TrimSuffix(e.Name(), ".json")
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") || !idPattern.MatchString(id) {
			continue
		}
		r, err := b.Get(id)
		if err != nil {
			r = &Request{ID: id, Problem: err.Error()}
			var fe *FileError
			if errors.As(err, &fe) {
				r.ProblemLine = fe.Line
			}
		}
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID > out[j].ID })
	return out, nil
}

// Get reads one request.
func (b *Box) Get(id string) (*Request, error) {
	if !b.Configured() || !idPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	// read between the writes of update: on Windows a file cannot be opened while it is
	// being replaced ("used by another process")
	b.mu.Lock()
	raw, err := os.ReadFile(b.Path(id))
	b.mu.Unlock()
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var r Request
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, &FileError{ID: id, Line: lineAt(raw, errorOffset(err)), Err: err}
	}
	switch {
	case r.Contract != Contract:
		r.Problem = fmt.Sprintf("unknown contract %q (expected %s)", r.Contract, Contract)
	case r.ID != id:
		r.Problem = fmt.Sprintf("id %q does not match the file name", r.ID)
	}
	if r.Photos == nil {
		r.Photos = []string{}
	}
	if r.Entries == nil {
		r.Entries = []string{}
	}
	return &r, nil
}

// Active tells whether a request is still open: waiting for its reviewer (pending, in
// progress) or for its owner (proposed).
func (r *Request) Active() bool {
	return r.Problem == "" && (r.Status == Pending || r.Status == InProgress || r.Status == Proposed)
}

// Busy names, for each photo a catalog request would look at, or each entry a review request
// would, the active request of the same kind already looking at it (ADR-0038): asked twice,
// two reviewers would propose the same rows. Other kinds are never busy.
func Busy(list []*Request, kind string, photos, entries []string) map[string]*Request {
	out := map[string]*Request{}
	var asked []string
	switch kind {
	case "catalog":
		asked = photos
	case "review":
		asked = entries
	default:
		return out
	}
	for _, r := range list {
		if r.Kind != kind || !r.Active() {
			continue
		}
		held := r.Photos
		if kind == "review" {
			held = r.Entries
		}
		for _, a := range asked {
			if _, seen := out[a]; !seen && slices.Contains(held, a) {
				out[a] = r
			}
		}
	}
	return out
}

// BusyError refuses a request whose photos or entries an active request of the same kind is
// already looking at (ADR-0038).
type BusyError struct{ Busy map[string]*Request }

func (e *BusyError) Error() string {
	names := make([]string, 0, len(e.Busy))
	for n := range e.Busy {
		names = append(names, n)
	}
	sort.Strings(names)
	parts := make([]string, len(names))
	for i, n := range names {
		r := e.Busy[n]
		parts[i] = fmt.Sprintf("%s is already in %s (%s)", n, r.ID, r.Status)
	}
	return strings.Join(parts, "; ") + ": apply or reject that request, or wait for its reviewer, before asking again"
}

// Create writes a new pending request and returns it. A catalog request for photos, or a
// review request for entries, that an active request of the same kind already has is
// refused with a BusyError (ADR-0038); creations are taken one at a time, so two sent
// together (a double click, two tabs) cannot both pass.
func (b *Box) Create(kind string, photos, entries []string, note, createdBy, schemaVersion string) (*Request, error) {
	if !b.Configured() {
		return nil, errors.New("requests need a photo folder (photos_dir)")
	}
	if kind != "catalog" && kind != "review" && kind != "wish" && kind != "other" {
		return nil, fmt.Errorf("unknown kind %q", kind)
	}
	b.createMu.Lock()
	defer b.createMu.Unlock()
	list, err := b.List()
	if err != nil {
		return nil, err
	}
	if busy := Busy(list, kind, photos, entries); len(busy) > 0 {
		return nil, &BusyError{Busy: busy}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if err := os.MkdirAll(b.dir, 0o755); err != nil {
		return nil, err
	}
	now := time.Now()
	base := "REQ-" + now.Format("20060102-150405")
	id := base
	for i := 2; ; i++ {
		if _, err := os.Stat(b.Path(id)); errors.Is(err, os.ErrNotExist) {
			break
		}
		id = fmt.Sprintf("%s-%d", base, i)
	}
	if photos == nil {
		photos = []string{}
	}
	if entries == nil {
		entries = []string{}
	}
	r := &Request{Contract: Contract, ID: id, Kind: kind, Status: Pending, Created: now.Format(time.RFC3339),
		CreatedBy: createdBy, SchemaVersion: schemaVersion, Photos: photos, Entries: entries, Note: note}
	raw, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := writeAtomic(b.Path(id), append(raw, '\n')); err != nil {
		return nil, err
	}
	return r, nil
}

// update rewrites some top-level fields of a request, keeping the others untouched.
func (b *Box) update(id string, set map[string]any) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	raw, err := os.ReadFile(b.Path(id))
	if err != nil {
		return err
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		return err
	}
	for k, v := range set {
		enc, err := json.Marshal(v)
		if err != nil {
			return err
		}
		m[k] = enc
	}
	out, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return writeAtomic(b.Path(id), append(out, '\n'))
}

// Supersede records on a failed request the id of the request that retries it.
func (b *Box) Supersede(id, newID string) error {
	r, err := b.Get(id)
	if err != nil {
		return err
	}
	if r.Status != Failed {
		return &store.BadRequestError{Msg: "only failed requests can be retried (status " + r.Status + ")"}
	}
	if r.SupersededBy != "" {
		return &store.BadRequestError{Msg: id + " was already retried as " + r.SupersededBy}
	}
	return b.update(id, map[string]any{"superseded_by": newID})
}

// Delete removes a closed request (applied, rejected or failed) or an unreadable file.
// Open requests are refused: a reviewer may still be writing one, and a proposal must be
// applied or rejected first.
func (b *Box) Delete(id string) error {
	r, err := b.Get(id)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return err
		}
		// unreadable file: it can be removed
		return os.Remove(b.Path(id))
	}
	if r.Problem == "" && r.Status != Applied && r.Status != Rejected && r.Status != Failed {
		return &store.BadRequestError{Msg: "only applied, rejected or failed requests can be deleted (status " + r.Status + ")"}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	return os.Remove(b.Path(id))
}

// AddNotification appends a notification record to a request.
func (b *Box) AddNotification(id string, n Notification) error {
	r, err := b.Get(id)
	if err != nil {
		return err
	}
	return b.update(id, map[string]any{"notifications": append(r.Notifications, n)})
}

// Reject closes a proposed (or pending) request without applying anything.
func (b *Box) Reject(id, note string) (*Request, error) {
	r, err := b.Get(id)
	if err != nil {
		return nil, err
	}
	if r.Problem != "" {
		return nil, &store.BadRequestError{Msg: r.Problem}
	}
	if r.Status != Proposed && r.Status != Pending {
		return nil, &store.BadRequestError{Msg: "only pending or proposed requests can be rejected (status " + r.Status + ")"}
	}
	review := Review{At: time.Now().Format(time.RFC3339), Note: note}
	if err := b.update(id, map[string]any{"status": Rejected, "review": review}); err != nil {
		return nil, err
	}
	return b.Get(id)
}

// HeartbeatGrace is how long a reviewer that beats (heartbeat_at, at least once a minute) may
// go without beating before its request counts as stalled (ADR-0016).
const HeartbeatGrace = 5 * time.Minute

// Watch is how a request still with its reviewer is watched: Since is the time it counts from
// and Allowed how long it may go on from then; Beating when that is the reviewer's last
// heartbeat (allowed HeartbeatGrace) rather than when it was taken or sent (allowed the
// notifiers' limit; 0: no limit).
type Watch struct {
	Since   time.Time
	Allowed time.Duration
	Beating bool
}

// Watch tells how a request with its reviewer is watched, given the notifiers' time limit:
// by its heartbeat when in progress under a reviewer that beats, otherwise from when it was
// taken (claimed_at) while in progress or sent (created) while pending. False when it is not
// with its reviewer or the file does not say when.
func (r *Request) Watch(limit time.Duration) (Watch, bool) {
	if r.Problem != "" || (r.Status != Pending && r.Status != InProgress) {
		return Watch{}, false
	}
	if r.Status == InProgress {
		if beat, err := time.Parse(time.RFC3339, r.HeartbeatAt); err == nil {
			return Watch{Since: beat, Allowed: HeartbeatGrace, Beating: true}, true
		}
	}
	at := r.Created
	if r.Status == InProgress && r.ClaimedAt != "" {
		at = r.ClaimedAt
	}
	since, err := time.Parse(time.RFC3339, at)
	return Watch{Since: since, Allowed: limit}, err == nil
}

// Abandon marks failed a request its reviewer has left, so it can be retried or deleted: one
// whose reviewer stopped beating for longer than HeartbeatGrace or, for a reviewer that does
// not beat, one with its reviewer for longer than limit (the notifiers' time limit, by which a
// reviewer they run has been stopped). Otherwise it is refused: the reviewer may still answer.
// A reviewer that answers later finds it failed and leaves it so (claude-review checks its
// claim, and stops at its next beat).
func (b *Box) Abandon(id string, limit time.Duration, now time.Time) (*Request, error) {
	r, err := b.Get(id)
	if err != nil {
		return nil, err
	}
	if r.Problem != "" {
		return nil, &store.BadRequestError{Msg: r.Problem}
	}
	w, ok := r.Watch(limit)
	if !ok {
		return nil, &store.BadRequestError{Msg: "only pending or in-progress requests with a valid date can be abandoned (status " + r.Status + ")"}
	}
	if w.Allowed <= 0 {
		return nil, &store.BadRequestError{Msg: "no notifier runs a command, so there is no time limit to tell a stalled request by"}
	}
	what := fmt.Sprintf("%s since %s, longer than the notifiers' time limit (%s)", r.Status, w.Since.Format(time.RFC3339), w.Allowed)
	if w.Beating {
		what = fmt.Sprintf("no heartbeat from the reviewer since %s, longer than %s", w.Since.Format(time.RFC3339), w.Allowed)
	}
	if now.Sub(w.Since) <= w.Allowed {
		from := r.Status + " since"
		if w.Beating {
			from = "last heartbeat at"
		}
		return nil, &store.BadRequestError{Msg: fmt.Sprintf("the reviewer may still answer: %s %s, within %s", from, w.Since.Format(time.RFC3339), w.Allowed)}
	}
	why := "Abandoned by the owner: " + what + "; the reviewer was probably stopped."
	if err := b.update(id, map[string]any{"status": Failed, "failure": why}); err != nil {
		return nil, err
	}
	return b.Get(id)
}

func writeAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".req-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }() // nothing left behind when it fails; a no-op once renamed
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close() // the write error is the one reported
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// FileError is a request file that is not valid JSON, or whose values are not of their type:
// with the line where reading it failed, when the decoder says where (0 when not).
type FileError struct {
	ID   string
	Line int
	Err  error
}

func (e *FileError) Error() string { return fmt.Sprintf("%s: invalid JSON: %v", e.ID, e.Err) }
func (e *FileError) Unwrap() error { return e.Err }

// errorOffset is how far into the file the decoder had read when it failed; -1 when it does
// not say.
func errorOffset(err error) int64 {
	var syntax *json.SyntaxError
	var typ *json.UnmarshalTypeError
	switch {
	case errors.As(err, &syntax):
		return syntax.Offset
	case errors.As(err, &typ):
		return typ.Offset
	}
	return -1
}

// lineAt is the line (from 1) holding the byte before offset; 0 when offset is unknown. The
// decoder's offset is just past the value or character it stopped at.
func lineAt(raw []byte, offset int64) int {
	if offset <= 0 || offset > int64(len(raw)) {
		return 0
	}
	return bytes.Count(raw[:offset-1], []byte("\n")) + 1
}

// Raw returns a request's file as it is, to show when it cannot be read (ADR-0042).
func (b *Box) Raw(id string) ([]byte, error) {
	if !b.Configured() || !idPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	b.mu.Lock()
	raw, err := os.ReadFile(b.Path(id))
	b.mu.Unlock()
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	return raw, err
}
