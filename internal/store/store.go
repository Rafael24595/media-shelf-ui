// Package store reads and writes the media-shelf data files.
//
// Rules enforced on every write (see media-shelf's CLAUDE.md and docs/csv-schema.md):
//   - optimistic concurrency: a write must carry the version of the file the client read;
//     if the file changed on disk meanwhile (another tool, Claude, a manual edit) the write
//     is rejected with ErrConflict and nothing is written;
//   - every changed row is validated against the schema; rows with errors are not written;
//   - ids are assigned by the store (next number of the file) and never change;
//   - only the changed rows are modified; files are written atomically.
package store

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/csvio"
	"media-shelf-ui/internal/schema"
	"media-shelf-ui/internal/validate"
)

// Errors returned by write operations.
var (
	ErrConflict = errors.New("the file changed on disk since it was loaded; reload and try again")
	// ErrSyncing is returned by writes while the data folder is published or updated
	// (ADR-0014).
	ErrSyncing  = errors.New("the data is being synced with its remote copy; try again in a moment")
	ErrNotFound = errors.New("not found")
)

// IncompatibleError means the data folder declares another schema version (ADR-0008 in
// media-shelf): nothing is written until the data is migrated.
type IncompatibleError struct{ Issues []validate.Issue }

func (e *IncompatibleError) Error() string {
	if len(e.Issues) > 0 {
		return e.Issues[0].Message
	}
	return "data folder incompatible with the schema"
}

// writable checks the manifest before any write.
func (s *Store) writable(sch *schema.Schema) error {
	if s.held {
		return ErrSyncing
	}
	if _, issues := validate.CheckManifest(sch, s.DataDir); len(issues) > 0 {
		return &IncompatibleError{issues}
	}
	return nil
}

// ValidationError carries the issues that prevented a write.
type ValidationError struct {
	Issues []validate.Issue
}

func (e *ValidationError) Error() string {
	msgs := make([]string, len(e.Issues))
	for i, is := range e.Issues {
		msgs[i] = is.Message
	}
	return "validation failed: " + strings.Join(msgs, "; ")
}

// BadRequestError is returned for malformed requests (unknown fields, read-only fields…).
type BadRequestError struct{ Msg string }

func (e *BadRequestError) Error() string { return e.Msg }

// Item is one row as column -> value.
type Item = map[string]string

// Collection is the content of one file.
type Collection struct {
	File    string `json:"file"`
	Version string `json:"version"`
	Items   []Item `json:"items"`
}

// Store gives access to the data files of a media-shelf inventory.
type Store struct {
	DataDir    string
	SchemaFile string
	// Now is the clock the dates a save sets are read from (ADR-0063); time.Now when nil.
	Now func() time.Time

	mu         sync.Mutex
	held       bool // writes are refused (HoldWrites)
	schemaPath string
	sch        *schema.Schema
	schemaMod  time.Time
}

// HoldWrites refuses every write (ErrSyncing) until release is called, while reads go on;
// a write in progress finishes first. Publishing holds writes so the published files are
// the ones on disk (ADR-0014).
func (s *Store) HoldWrites() (release func()) {
	s.mu.Lock()
	s.held = true
	s.mu.Unlock()
	return func() {
		s.mu.Lock()
		s.held = false
		s.mu.Unlock()
	}
}

// Exclusive runs fn while every read and write of the store waits: downloading remote
// changes rewrites the files under it (ADR-0014).
func (s *Store) Exclusive(fn func() error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return fn()
}

// New opens the data folder described by a schema file. Both paths come from the
// configuration (ADR-0002); nothing about their location is assumed.
func New(dataDir, schemaFile string) (*Store, error) {
	s := &Store{DataDir: dataDir, SchemaFile: schemaFile, schemaPath: schemaFile}
	if _, err := s.Schema(); err != nil {
		return nil, err
	}
	return s, nil
}

// Schema returns the schema, reloading it when schema.json changed on disk.
func (s *Store) Schema() (*schema.Schema, error) {
	st, err := os.Stat(s.schemaPath)
	if err != nil {
		return nil, err
	}
	if s.sch == nil || !st.ModTime().Equal(s.schemaMod) {
		sch, err := schema.Load(s.schemaPath)
		if err != nil {
			return nil, err
		}
		s.sch, s.schemaMod = sch, st.ModTime()
	}
	return s.sch, nil
}

func (s *Store) mediaPath(sch *schema.Schema, media string) (string, error) {
	mt, ok := sch.MediaTypes[media]
	if !ok {
		return "", ErrNotFound
	}
	return filepath.Join(s.DataDir, mt.File), nil
}

// load reads a file and checks its header.
func load(path string, header []string) (*csvio.File, []Item, error) {
	f, err := csvio.Read(path)
	if err != nil {
		return nil, nil, err
	}
	if strings.Join(f.Header, ",") != strings.Join(header, ",") {
		return nil, nil, fmt.Errorf("%s: header does not match the schema; run the validator", filepath.Base(path))
	}
	items := make([]Item, 0, len(f.Records))
	for _, rec := range f.Records {
		if len(rec.Fields) != len(header) {
			return nil, nil, fmt.Errorf("%s:%d: wrong number of fields; run the validator", filepath.Base(path), rec.Line)
		}
		items = append(items, validate.ToMap(header, rec.Fields))
	}
	return f, items, nil
}

func save(path string, header []string, items []Item) (string, error) {
	rows := make([][]string, len(items))
	for i, it := range items {
		row := make([]string, len(header))
		for j, h := range header {
			row[j] = it[h]
		}
		rows[i] = row
	}
	data, err := csvio.Encode(header, rows)
	if err != nil {
		return "", err
	}
	if err := csvio.WriteAtomic(path, data); err != nil {
		return "", err
	}
	return csvio.Version(path)
}

// List returns all rows of a media type.
func (s *Store) List(media string) (*Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, err
	}
	path, err := s.mediaPath(sch, media)
	if err != nil {
		return nil, err
	}
	f, items, err := load(path, sch.Header(media))
	if err != nil {
		return nil, err
	}
	return &Collection{File: filepath.Base(path), Version: f.Version, Items: items}, nil
}

// Validate runs the full validator.
func (s *Store) Validate() (*validate.Report, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, err
	}
	return validate.Dir(sch, s.DataDir), nil
}

// Manifest is what the data folder's manifest says, as the tools take it: what a migration made
// up, when well formed (media-shelf ADR-0034).
func (s *Store) Manifest() (validate.Manifest, error) {
	sch, err := s.Schema()
	if err != nil {
		return validate.Manifest{}, err
	}
	return validate.ReadManifest(sch, s.DataDir)
}

func errorsOnly(issues []validate.Issue) []validate.Issue {
	var out []validate.Issue
	for _, i := range issues {
		if i.Severity == validate.Error {
			out = append(out, i)
		}
	}
	return out
}

func checkFields(header []string, fields map[string]string, readOnly ...string) error {
	known := map[string]bool{}
	for _, h := range header {
		known[h] = true
	}
	for k := range fields {
		if !known[k] {
			return &BadRequestError{"unknown field: " + k}
		}
		for _, ro := range readOnly {
			if k == ro {
				return &BadRequestError{"field is read-only: " + k}
			}
		}
	}
	return nil
}

// today is the day the store's clock says, YYYY-MM-DD, local time.
func (s *Store) today() string {
	now := time.Now
	if s.Now != nil {
		now = s.Now
	}
	return now().Format("2006-01-02")
}

// dates sets what a save dates by itself, whatever saves the row (the form, a bulk edit, an
// applied proposal; ADR-0063, media-shelf ADR-0032): created on a new row without one, kept
// on an existing one; consumed_on, today when consumed turns true without one, cleared when it
// turns false. before is the row as it was, nil for a new one. Columns the schema lacks are
// left alone.
func (s *Store) dates(header []string, before, row Item) {
	has := func(c string) bool { return slices.Contains(header, c) }
	if has("created") {
		if before == nil {
			if row["created"] == "" {
				row["created"] = s.today()
			}
		} else if before["created"] != "" {
			row["created"] = before["created"] // never changed afterwards
		}
	}
	if has("consumed_on") {
		was := before != nil && before["consumed"] == "true"
		switch {
		case row["consumed"] == "true" && !was && row["consumed_on"] == "":
			row["consumed_on"] = s.today()
		case row["consumed"] != "true" && was:
			row["consumed_on"] = ""
		}
	}
}

// nextID returns the next id of a file (max + 1).
func nextID(items []Item, prefix string) string {
	max := 0
	for _, it := range items {
		id := it["id"]
		if strings.HasPrefix(id, prefix+"-") {
			if n, err := strconv.Atoi(id[len(prefix)+1:]); err == nil && n > max {
				max = n
			}
		}
	}
	return fmt.Sprintf("%s-%04d", prefix, max+1)
}

// Update changes some fields of one row.
func (s *Store) Update(media, id, version string, changes map[string]string) (Item, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, "", err
	}
	if err := s.writable(sch); err != nil {
		return nil, "", err
	}
	path, err := s.mediaPath(sch, media)
	if err != nil {
		return nil, "", err
	}
	header := sch.Header(media)
	if err := checkFields(header, changes, "id"); err != nil {
		return nil, "", err
	}
	f, items, err := load(path, header)
	if err != nil {
		return nil, "", err
	}
	if version != f.Version {
		return nil, "", ErrConflict
	}
	idx := -1
	for i, it := range items {
		if it["id"] == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, "", ErrNotFound
	}
	updated := Item{}
	for k, v := range items[idx] {
		updated[k] = v
	}
	for k, v := range changes {
		updated[k] = strings.TrimSpace(v)
	}
	s.dates(header, items[idx], updated)
	if issues := errorsOnly(validate.CheckRow(sch, media, updated, filepath.Base(path), idx+2)); len(issues) > 0 {
		return nil, "", &ValidationError{issues}
	}
	items[idx] = updated
	v, err := save(path, header, items)
	if err != nil {
		return nil, "", err
	}
	return updated, v, nil
}

// Create appends a new row and returns it with its new id.
func (s *Store) Create(media, version string, fields map[string]string) (Item, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, "", err
	}
	if err := s.writable(sch); err != nil {
		return nil, "", err
	}
	w, err := s.prepareCreate(sch, media, version, fields)
	if err != nil {
		return nil, "", err
	}
	v, err := w.save()
	if err != nil {
		return nil, "", err
	}
	return w.item, v, nil
}

// pendingWrite is a file's new content, checked and ready to be saved.
type pendingWrite struct {
	path   string
	header []string
	items  []Item
	item   Item // the row created or changed
}

func (w *pendingWrite) save() (string, error) { return save(w.path, w.header, w.items) }

// prepareCreate checks a new row of a media type and returns the file with it appended,
// without writing it. The caller holds the lock.
func (s *Store) prepareCreate(sch *schema.Schema, media, version string, fields map[string]string) (*pendingWrite, error) {
	path, err := s.mediaPath(sch, media)
	if err != nil {
		return nil, err
	}
	header := sch.Header(media)
	if err := checkFields(header, fields, "id"); err != nil {
		return nil, err
	}
	f, items, err := load(path, header)
	if err != nil {
		return nil, err
	}
	if version != f.Version {
		return nil, ErrConflict
	}
	item := Item{}
	for _, h := range header {
		item[h] = strings.TrimSpace(fields[h])
	}
	if item["consumed"] == "" {
		item["consumed"] = "false"
	}
	if item["reviewed"] == "" {
		item["reviewed"] = "false"
	}
	s.dates(header, nil, item)
	// one row per title: refuse an exact duplicate (same original title and year)
	if it := DuplicateOf(items, item); it != nil {
		return nil, &ValidationError{[]validate.Issue{{Severity: validate.Error, Field: "original_title", Message: DuplicateMessage(it)}}}
	}
	item["id"] = nextID(items, sch.MediaTypes[media].IDPrefix)
	if issues := errorsOnly(validate.CheckRow(sch, media, item, filepath.Base(path), len(items)+2)); len(issues) > 0 {
		return nil, &ValidationError{issues}
	}
	return &pendingWrite{path: path, header: header, items: append(items, item), item: item}, nil
}

// SetReviewed sets reviewed=true/false on several rows at once.
func (s *Store) SetReviewed(media, version string, ids []string, value bool) (int, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return 0, "", err
	}
	if err := s.writable(sch); err != nil {
		return 0, "", err
	}
	path, err := s.mediaPath(sch, media)
	if err != nil {
		return 0, "", err
	}
	header := sch.Header(media)
	f, items, err := load(path, header)
	if err != nil {
		return 0, "", err
	}
	if version != f.Version {
		return 0, "", ErrConflict
	}
	want := map[string]bool{}
	for _, id := range ids {
		want[id] = true
	}
	val := strconv.FormatBool(value)
	n := 0
	for _, it := range items {
		if want[it["id"]] {
			delete(want, it["id"])
			if it["reviewed"] != val {
				it["reviewed"] = val
				n++
			}
		}
	}
	if len(want) > 0 {
		return 0, "", ErrNotFound
	}
	if n == 0 {
		return 0, f.Version, nil
	}
	v, err := save(path, header, items)
	if err != nil {
		return 0, "", err
	}
	return n, v, nil
}

// RowKey is what "one row per title" compares two rows of a media type by: the original
// title, folded, and the year, so remakes of another year are rows of their own.
func RowKey(row Item) string {
	return fold(row["original_title"]) + "|" + yearOf(row["release_date"])
}

// DuplicateOf returns the row of items that row would repeat (same RowKey), or nil.
func DuplicateOf(items []Item, row Item) Item {
	if row["original_title"] == "" {
		return nil
	}
	key := RowKey(row)
	for _, it := range items {
		if RowKey(it) == key {
			return it
		}
	}
	return nil
}

// DuplicateMessage is why a new row that repeats existing is refused.
func DuplicateMessage(existing Item) string {
	return fmt.Sprintf("original_title: '%s' already exists as %s; add the new format to that row instead (one row per title)", existing["original_title"], existing["id"])
}

func yearOf(d string) string {
	if len(d) >= 4 {
		return d[:4]
	}
	return d
}

// fold lowercases, strips common Latin accents and keeps only letters and digits, so
// "El Último Samurái" and "el ultimo samurai" compare equal.
func fold(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if rep, ok := accents[r]; ok {
			r = rep
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else if r > 127 && r != ' ' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

var accents = map[rune]rune{
	'á': 'a', 'à': 'a', 'â': 'a', 'ä': 'a', 'ã': 'a', 'å': 'a', 'ā': 'a',
	'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e', 'ē': 'e',
	'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i', 'ī': 'i',
	'ó': 'o', 'ò': 'o', 'ô': 'o', 'ö': 'o', 'õ': 'o', 'ō': 'o', 'ø': 'o',
	'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ū': 'u',
	'ñ': 'n', 'ç': 'c', 'ý': 'y', 'ÿ': 'y',
}
