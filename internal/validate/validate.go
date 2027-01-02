// Package validate checks the media-shelf data files against schema.json.
//
// It is a faithful port of the original scripts/validate.py of media-shelf: same rules,
// same messages, same exit behaviour (errors fail, warnings do not). Row-level checks are
// exported so the server can validate an edit before writing it.
package validate

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"media-shelf-ui/internal/csvio"
	"media-shelf-ui/internal/schema"
)

// Severity of an issue.
const (
	Error   = "error"
	Warning = "warning"
)

// Issue is one validation finding.
type Issue struct {
	Severity string `json:"severity"`
	File     string `json:"file"`
	Line     int    `json:"line"`
	ID       string `json:"id,omitempty"`
	Field    string `json:"field,omitempty"`
	Message  string `json:"message"`
}

// String formats an issue like the original validator ("file:line: message").
func (i Issue) String() string {
	if i.Line > 0 {
		return fmt.Sprintf("%s:%d: %s", i.File, i.Line, i.Message)
	}
	return fmt.Sprintf("%s: %s", i.File, i.Message)
}

// FileSummary counts the rows of one file.
type FileSummary struct {
	File     string `json:"file"`
	Rows     int    `json:"rows"`
	Open     int    `json:"open,omitempty"` // review queue only
	IsQueue  bool   `json:"is_queue,omitempty"`
	Reviewed int    `json:"reviewed,omitempty"`
	// Wanted counts the wanted wishes of the wishlist (media-shelf ADR-0019).
	Wanted     int  `json:"wanted,omitempty"`
	IsWishlist bool `json:"is_wishlist,omitempty"`
}

// Report is the result of validating a data directory.
type Report struct {
	SchemaVersion string        `json:"schema_version"`
	DataVersion   string        `json:"data_schema_version,omitempty"` // from the manifest
	Files         []FileSummary `json:"files"`
	Errors        []Issue       `json:"errors"`
	Warnings      []Issue       `json:"warnings"`
	Rows          int           `json:"rows"`
	Reviewed      int           `json:"reviewed"`
}

// OK reports whether there are no errors.
func (r *Report) OK() bool { return len(r.Errors) == 0 }

func (r *Report) add(is []Issue) {
	for _, i := range is {
		if i.Severity == Error {
			r.Errors = append(r.Errors, i)
		} else {
			r.Warnings = append(r.Warnings, i)
		}
	}
}

var (
	dateRe     = regexp.MustCompile(`^\d{4}(-\d{2}-\d{2})?$`)
	fullDateRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	// partialRe is a date to the year, the month or the day, the parts in that order only
	// (media-shelf ADR-0032)
	partialRe = regexp.MustCompile(`^\d{4}(-(0[1-9]|1[0-2])(-\d{2})?)?$`)
	isbnRe    = regexp.MustCompile(`^(\d{9}[\dX]|\d{13})$`)
)

// pyList formats a sorted list like Python's repr of a list of strings.
func pyList(vals []string) string {
	s := append([]string{}, vals...)
	sort.Strings(s)
	q := make([]string, len(s))
	for i, v := range s {
		q[i] = "'" + v + "'"
	}
	return "[" + strings.Join(q, ", ") + "]"
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func splitList(v string) []string {
	if v == "" {
		return nil
	}
	return strings.Split(v, "|")
}

func validDate(v string) bool {
	_, err := time.Parse("2006-01-02", v)
	return err == nil
}

// Today is today's date, YYYY-MM-DD, by the local clock: a consumed_on after it is in the
// future (media-shelf ADR-0035). A variable, for the tests.
var Today = func() string { return time.Now().Format("2006-01-02") }

// partialDate tells whether v is YYYY, YYYY-MM or a real YYYY-MM-DD.
func partialDate(v string) bool {
	return partialRe.MatchString(v) && (len(v) < 10 || validDate(v))
}

// CheckRow validates one data row (a map column -> value) of a media type. It covers every
// rule that depends only on the row itself; id uniqueness and ordering are checked by the
// caller. file/line are only used to label the issues.
func CheckRow(s *schema.Schema, media string, r map[string]string, file string, line int) []Issue {
	var out []Issue
	id := r["id"]
	add := func(sev, field, msg string) {
		out = append(out, Issue{Severity: sev, File: file, Line: line, ID: id, Field: field, Message: msg})
	}
	mt := s.MediaTypes[media]
	cols := s.Columns(media)

	for _, c := range cols {
		v := r[c.Name]
		if v != strings.TrimSpace(v) {
			add(Error, c.Name, c.Name+": leading/trailing whitespace")
		}
		if c.Required && strings.TrimSpace(v) == "" {
			add(Error, c.Name, c.Name+": required field is empty")
		}
		if c.Type == "list" && v != "" {
			items := strings.Split(v, "|")
			bad := false
			seen := map[string]bool{}
			dup := false
			for _, it := range items {
				if it == "" || it != strings.TrimSpace(it) {
					bad = true
				}
				if seen[it] {
					dup = true
				}
				seen[it] = true
			}
			if bad {
				add(Error, c.Name, fmt.Sprintf("%s: empty item or spaces around '|' in '%s'", c.Name, v))
			}
			if dup {
				add(Warning, c.Name, fmt.Sprintf("%s: duplicated items in '%s'", c.Name, v))
			}
		}
	}

	// id format
	if id != "" {
		if n, ok := idNumber(id, mt.IDPrefix); !ok {
			add(Error, "id", fmt.Sprintf("id: '%s' must be %s-NNNN", id, mt.IDPrefix))
		} else if n == 0 {
			add(Error, "id", "id: number must be positive")
		}
	}

	// formats; prefixed per copy, where they do not name the copies, in checkCopies (ADR-0024)
	if mt.CopiesByFormats() || !strings.Contains(r["formats"], ":") {
		for _, f := range splitList(r["formats"]) {
			if !contains(mt.Formats, f) {
				add(Error, "formats", fmt.Sprintf("formats: '%s' not allowed in %s %s", f, mt.File, pyList(mt.Formats)))
			}
		}
	}

	// release_date
	if d := r["release_date"]; d != "" {
		if !dateRe.MatchString(d) {
			add(Error, "release_date", fmt.Sprintf("release_date: '%s' is not YYYY-MM-DD or YYYY", d))
		} else if len(d) == 10 && !validDate(d) {
			add(Error, "release_date", fmt.Sprintf("release_date: '%s' is not a real date", d))
		}
	}

	consumed := r["consumed"]
	if consumed != "" && consumed != "true" && consumed != "false" {
		add(Error, "consumed", fmt.Sprintf("consumed: '%s' must be 'true' or 'false'", consumed))
	}
	if rv := r["reviewed"]; rv != "" && rv != "true" && rv != "false" {
		add(Error, "reviewed", fmt.Sprintf("reviewed: '%s' must be 'true' or 'false'", rv))
	}
	// a favourite is true; any other row is false or empty, which counts as false (media-shelf ADR-0028)
	if fv := r["favorite"]; fv != "" && fv != "true" && fv != "false" {
		add(Error, "favorite", fmt.Sprintf("favorite: '%s' must be 'true', 'false' or empty", fv))
	}

	// when it was last consumed and when it was added: marks to sort and filter by, so their
	// checks warn and never keep a row from being saved (media-shelf ADR-0032)
	if d := r["consumed_on"]; d != "" {
		if !partialDate(d) {
			add(Warning, "consumed_on", fmt.Sprintf("consumed_on: '%s' is not YYYY, YYYY-MM or YYYY-MM-DD", d))
		} else if consumed != "true" {
			add(Warning, "consumed_on", "consumed_on: set on an item that is not consumed")
		} else if today := Today(); d > today[:len(d)] {
			add(Warning, "consumed_on", fmt.Sprintf("consumed_on: '%s' is in the future (today is %s)", d, today))
		}
	}
	if d := r["created"]; d != "" && (!fullDateRe.MatchString(d) || !validDate(d)) {
		add(Warning, "created", fmt.Sprintf("created: '%s' is not a YYYY-MM-DD date", d))
	}

	// condition, missing_items and edition_types, with or without copies, and the formats of each
	// copy where formats do not name them (media-shelf ADR-0022, ADR-0024)
	checkCopies(s, mt, r, add)

	// rating
	if rt := r["rating"]; rt != "" {
		n, err := strconv.Atoi(rt)
		if err != nil || !isDigits(rt) || n < 1 || n > 10 {
			add(Error, "rating", fmt.Sprintf("rating: '%s' must be an integer 1-10", rt))
		} else if consumed == "false" {
			add(Warning, "rating", "rating: set on an item that is not consumed")
		}
	}

	// lowercase, hyphenated lists
	for _, field := range []string{"genre", "tags"} {
		v := r[field]
		if v != "" && v != strings.ToLower(v) {
			add(Warning, field, fmt.Sprintf("%s: should be lowercase ('%s')", field, v))
		}
		if strings.Contains(v, " ") {
			add(Warning, field, fmt.Sprintf("%s: use hyphens instead of spaces ('%s')", field, v))
		}
	}

	// canonical genres and tags (ADR-0005)
	genres := splitList(r["genre"])
	for _, g := range genres {
		if c, ok := s.Vocabularies.GenreSynonyms[g]; ok {
			add(Error, "genre", fmt.Sprintf("genre: '%s' is not canonical, use '%s'", g, c))
		}
	}
	for _, t := range splitList(r["tags"]) {
		if c, ok := s.Vocabularies.TagSynonyms[t]; ok {
			add(Error, "tags", fmt.Sprintf("tags: '%s' is not canonical, use '%s'", t, c))
		} else if contains(s.Vocabularies.ForbiddenTags, t) {
			add(Error, "tags", fmt.Sprintf("tags: '%s' is not allowed", t))
		} else if contains(genres, t) {
			add(Error, "tags", fmt.Sprintf("tags: '%s' repeats a genre of the same row", t))
		}
	}

	// countries (ADR-0017 in media-shelf); duplicates are reported with every list
	for _, c := range splitList(r["countries"]) {
		if !contains(s.Vocabularies.Countries, c) {
			add(Error, "countries", fmt.Sprintf("countries: '%s' is not an ISO 3166-1 alpha-2 code of the countries vocabulary (see docs/csv-schema.md)", c))
		}
	}

	// type-specific
	switch media {
	case "video_game":
		for _, p := range splitList(r["platform"]) {
			if !contains(s.Vocabularies.Platforms, p) {
				add(Error, "platform", fmt.Sprintf("platform: '%s' not in the platform vocabulary (see docs/csv-schema.md)", p))
			}
		}
	case "book", "technical_book":
		if v := r["isbn"]; v != "" && !isbnRe.MatchString(v) {
			add(Error, "isbn", fmt.Sprintf("isbn: '%s' must be 10 or 13 digits (no hyphens)", v))
		}
		if v := r["pages"]; v != "" {
			if n, err := strconv.Atoi(v); err != nil || !isDigits(v) || n <= 0 {
				add(Error, "pages", fmt.Sprintf("pages: '%s' must be a positive integer", v))
			}
		}
	case "series":
		if v := r["series_type"]; v != "" && !contains(s.Vocabularies.SeriesTypes, v) {
			add(Error, "series_type", fmt.Sprintf("series_type: '%s' not in %s", v, pyList(s.Vocabularies.SeriesTypes)))
		}
		for _, x := range splitList(r["seasons"]) {
			if n, err := strconv.Atoi(x); err != nil || !isDigits(x) || n <= 0 {
				add(Error, "seasons", fmt.Sprintf("seasons: '%s' must be a positive integer", x))
			}
		}
		if r["series_type"] == "miniseries" && r["seasons"] != "" {
			add(Warning, "seasons", "seasons: set on a miniseries")
		}
	}
	return out
}

func isDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func idNumber(id, prefix string) (int, bool) {
	p := prefix + "-"
	if !strings.HasPrefix(id, p) || len(id) != len(p)+4 || !isDigits(id[len(p):]) {
		return 0, false
	}
	n, _ := strconv.Atoi(id[len(p):])
	return n, true
}

// CheckQueueEntry validates one review queue entry. dataIDs may be nil to skip the
// related_ids existence check.
func CheckQueueEntry(s *schema.Schema, r map[string]string, dataIDs map[string]bool, file string, line int) []Issue {
	var out []Issue
	id := r["id"]
	add := func(sev, field, msg string) {
		out = append(out, Issue{Severity: sev, File: file, Line: line, ID: id, Field: field, Message: msg})
	}
	q := s.ReviewQueue
	for _, c := range q.Columns {
		v := r[c.Name]
		if v != strings.TrimSpace(v) {
			add(Error, c.Name, c.Name+": leading/trailing whitespace")
		}
		if c.Required && strings.TrimSpace(v) == "" {
			add(Error, c.Name, c.Name+": required field is empty")
		}
		if c.Type == "list" && v != "" {
			for _, it := range strings.Split(v, "|") {
				if it == "" || it != strings.TrimSpace(it) {
					add(Error, c.Name, fmt.Sprintf("%s: empty item or spaces around '|' in '%s'", c.Name, v))
					break
				}
			}
		}
	}
	if n, ok := idNumber(id, q.IDPrefix); !ok || n == 0 {
		add(Error, "id", fmt.Sprintf("id: '%s' must be %s-NNNN", id, q.IDPrefix))
	}
	if v := r["status"]; v != "" && !contains(q.Statuses, v) {
		add(Error, "status", fmt.Sprintf("status: '%s' not in %s", v, pyList(q.Statuses)))
	}
	if v := r["reason"]; v != "" {
		if _, ok := q.Reasons[v]; !ok {
			add(Error, "reason", fmt.Sprintf("reason: '%s' not in %s", v, pyList(keys(q.Reasons))))
		}
	}
	if v := r["media_type"]; v != "" {
		if _, ok := s.MediaTypes[v]; !ok {
			add(Error, "media_type", fmt.Sprintf("media_type: '%s' not in %s", v, pyList(keys(s.MediaTypes))))
		}
	}
	for _, field := range []string{"created", "resolved"} {
		if v := r[field]; v != "" && (!fullDateRe.MatchString(v) || !validDate(v)) {
			add(Error, field, fmt.Sprintf("%s: '%s' is not a valid YYYY-MM-DD date", field, v))
		}
	}
	switch r["status"] {
	case "resolved", "discarded":
		if r["resolved"] == "" {
			add(Error, "resolved", "resolved: required when status is not 'open'")
		}
		if r["resolution"] == "" {
			add(Error, "resolution", "resolution: required when status is not 'open'")
		}
	case "open":
		if r["resolved"] != "" {
			add(Warning, "resolved", "resolved: date set on an open entry")
		}
	}
	if dataIDs != nil {
		for _, rid := range splitList(r["related_ids"]) {
			if !dataIDs[rid] {
				add(Error, "related_ids", fmt.Sprintf("related_ids: '%s' does not exist in the data files", rid))
			}
		}
	}
	return out
}

// ToMap converts a record to a column -> value map using a header.
func ToMap(header, fields []string) map[string]string {
	m := make(map[string]string, len(header))
	for i, h := range header {
		if i < len(fields) {
			m[h] = fields[i]
		}
	}
	return m
}

func fileIssue(file string, line int, msg string) Issue {
	return Issue{Severity: Error, File: file, Line: line, Message: msg}
}

// checkFileBasics checks encoding, BOM and header. It returns the parsed file, or nil when
// the rows cannot be checked.
func checkFileBasics(path string, header []string, rep *Report) *csvio.File {
	name := filepath.Base(path)
	raw, err := os.ReadFile(path)
	if err != nil {
		rep.add([]Issue{fileIssue(name, 0, "file not found (every data file must exist)")})
		return nil
	}
	if !utf8.Valid(raw) {
		rep.add([]Issue{fileIssue(name, 1, "file is not valid UTF-8")})
		return nil
	}
	f, err := csvio.Parse(raw)
	if err != nil {
		rep.add([]Issue{fileIssue(name, 1, "cannot parse CSV: "+err.Error())})
		return nil
	}
	if f.HasBOM {
		rep.add([]Issue{fileIssue(name, 1, "file starts with a UTF-8 BOM; save it as UTF-8 without BOM")})
	}
	if f.Header == nil {
		rep.add([]Issue{fileIssue(name, 1, "file is empty (the header is mandatory)")})
		return nil
	}
	if strings.Join(f.Header, ",") != strings.Join(header, ",") {
		rep.add([]Issue{fileIssue(name, 1, fmt.Sprintf("header mismatch.\n  expected: %s\n  found:    %s",
			strings.Join(header, ","), strings.Join(f.Header, ",")))})
		return nil
	}
	return f
}

// Manifest is what a data folder's manifest says (shelf.json, media-shelf ADR-0008).
type Manifest struct {
	SchemaVersion string    `json:"schema_version"`
	Migrated      *Migrated `json:"migrated,omitempty"`
}

// Migrated is what a migration wrote in place of what the data did not know (media-shelf
// ADR-0034): the value the ADR-0032 migration gave the consumed rows, and the day it ran.
type Migrated struct {
	ConsumedOn *MadeUp `json:"consumed_on,omitempty"`
}

// MadeUp is a value a migration wrote, and the day it ran.
type MadeUp struct {
	Value string `json:"value"`
	On    string `json:"on"`
}

var yearRe = regexp.MustCompile(`^\d{4}$`)

// readManifest reads the manifest of dataDir: what it says, with only a well-formed migrated,
// the warnings of a malformed one, and an error when it cannot be read as one.
func readManifest(path string) (Manifest, []Issue, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Manifest{}, nil, err
	}
	var m struct {
		SchemaVersion string          `json:"schema_version"`
		Migrated      json.RawMessage `json:"migrated"`
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		return Manifest{}, nil, err
	}
	out := Manifest{SchemaVersion: m.SchemaVersion}
	if len(m.Migrated) == 0 || string(m.Migrated) == "null" {
		return out, nil, nil
	}
	file := filepath.Base(path)
	warn := func(msg string) []Issue {
		return []Issue{{Severity: Warning, File: file, Field: "migrated", Message: "migrated: " + msg + "; it is not taken into account (media-shelf ADR-0034)"}}
	}
	var mig Migrated
	if err := json.Unmarshal(m.Migrated, &mig); err != nil {
		return out, warn("not an object of {consumed_on: {value, on}}"), nil
	}
	if c := mig.ConsumedOn; c != nil {
		if !yearRe.MatchString(c.Value) {
			return out, warn(fmt.Sprintf("consumed_on.value '%s' is no year (YYYY)", c.Value)), nil
		}
		if !fullDateRe.MatchString(c.On) || !validDate(c.On) {
			return out, warn(fmt.Sprintf("consumed_on.on '%s' is no day (YYYY-MM-DD)", c.On)), nil
		}
	}
	out.Migrated = &mig
	return out, nil, nil
}

// ReadManifest is what the manifest of dataDir says, as the tools take it: a malformed
// migrated left out. A schema without a manifest section has none.
func ReadManifest(s *schema.Schema, dataDir string) (Manifest, error) {
	if s.Manifest == nil {
		return Manifest{}, nil
	}
	m, _, err := readManifest(filepath.Join(dataDir, s.Manifest.File))
	return m, err
}

// CheckManifest checks that the data folder declares the schema version in use, and what it
// says a migration made up. It returns the declared version (if readable) and the issues
// found. A schema without a manifest section needs no manifest.
func CheckManifest(s *schema.Schema, dataDir string) (string, []Issue) {
	if s.Manifest == nil {
		return "", nil
	}
	name := s.Manifest.File
	m, warnings, err := readManifest(filepath.Join(dataDir, name))
	if errors.Is(err, os.ErrNotExist) {
		if s.Manifest.Required {
			return "", []Issue{fileIssue(name, 0, "file not found (the data folder must declare its schema version)")}
		}
		return "", nil
	}
	if err != nil {
		return "", []Issue{fileIssue(name, 0, "invalid JSON: "+err.Error())}
	}
	if m.SchemaVersion == "" {
		return "", []Issue{{Severity: Error, File: name, Field: "schema_version", Message: "schema_version: required field is empty"}}
	}
	if m.SchemaVersion != s.Version {
		return m.SchemaVersion, []Issue{{Severity: Error, File: name, Field: "schema_version",
			Message: fmt.Sprintf("schema_version: data declares '%s' but the schema is '%s'; migrate the data before using it", m.SchemaVersion, s.Version)}}
	}
	return m.SchemaVersion, warnings
}

// CheckColors warns of the media types' colours the schema gets wrong (media-shelf ADR-0033):
// none, a name outside the colors vocabulary, or the colour of another type. They are no
// errors: the data is not wrong, and the UI draws such a type in a neutral colour.
func CheckColors(s *schema.Schema) []Issue {
	var out []Issue
	taken := map[string]string{}
	warn := func(key, msg string) {
		out = append(out, Issue{Severity: Warning, File: "schema.json", Field: "media_types." + key + ".color", Message: msg})
	}
	order := keys(s.MediaTypes)
	sort.Strings(order) // the same warnings in the same order
	for _, key := range order {
		mt := s.MediaTypes[key]
		switch {
		case mt.Color == "":
			warn(mt.Key, fmt.Sprintf("media type %s has no color", mt.Key))
		case !contains(s.Vocabularies.Colors, mt.Color):
			warn(mt.Key, fmt.Sprintf("media type %s: color '%s' is not in the colors vocabulary %s", mt.Key, mt.Color, pyList(s.Vocabularies.Colors)))
		case taken[mt.Color] != "":
			warn(mt.Key, fmt.Sprintf("media type %s has the color of %s, '%s'", mt.Key, taken[mt.Color], mt.Color))
		default:
			taken[mt.Color] = mt.Key
		}
	}
	return out
}

// Dir validates every file of a media-shelf data folder.
func Dir(s *schema.Schema, dataDir string) *Report {
	rep := &Report{SchemaVersion: s.Version, Errors: []Issue{}, Warnings: []Issue{}}
	dv, mIssues := CheckManifest(s, dataDir)
	rep.DataVersion = dv
	rep.add(mIssues)
	rep.add(CheckColors(s))

	// unexpected CSV files
	entries, _ := os.ReadDir(dataDir)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".csv") {
			continue
		}
		if _, ok := s.MediaTypeByFile(e.Name()); !ok && e.Name() != s.ReviewQueue.File && e.Name() != s.Wishlist.File {
			rep.add([]Issue{fileIssue(e.Name(), 0, "unexpected CSV in data/ (not part of the schema)")})
		}
	}

	seen := map[string]string{}    // id -> "file:line"
	mediaOf := map[string]string{} // id -> media type
	owned := map[string][]string{} // TitleKey -> ids
	for _, media := range s.MediaTypeKeys() {
		mt := s.MediaTypes[media]
		path := filepath.Join(dataDir, mt.File)
		f := checkFileBasics(path, s.Header(media), rep)
		if f == nil {
			continue
		}
		sum := FileSummary{File: mt.File}
		prev := 0
		for _, rec := range f.Records {
			if len(rec.Fields) != len(f.Header) {
				rep.add([]Issue{fileIssue(mt.File, rec.Line, fmt.Sprintf("expected %d fields, found %d", len(f.Header), len(rec.Fields)))})
				continue
			}
			sum.Rows++
			r := ToMap(f.Header, rec.Fields)
			rep.add(CheckRow(s, media, r, mt.File, rec.Line))
			if r["reviewed"] == "true" {
				sum.Reviewed++
			}
			if n, ok := idNumber(r["id"], mt.IDPrefix); ok {
				if where, dup := seen[r["id"]]; dup {
					rep.add([]Issue{{Severity: Error, File: mt.File, Line: rec.Line, ID: r["id"], Field: "id",
						Message: fmt.Sprintf("id: %s already used at %s", r["id"], where)}})
				} else {
					seen[r["id"]] = fmt.Sprintf("%s:%d", mt.File, rec.Line)
					mediaOf[r["id"]] = media
					key := TitleKey(media, r["original_title"])
					owned[key] = append(owned[key], r["id"])
				}
				if n <= prev {
					rep.add([]Issue{{Severity: Warning, File: mt.File, Line: rec.Line, ID: r["id"], Field: "id",
						Message: fmt.Sprintf("id: %s is not greater than the previous id", r["id"])}})
				}
				if n > prev {
					prev = n
				}
			}
		}
		rep.Files = append(rep.Files, sum)
		rep.Rows += sum.Rows
		rep.Reviewed += sum.Reviewed
	}

	// review queue (related_ids checked against every data id)
	q := s.ReviewQueue
	f := checkFileBasics(filepath.Join(dataDir, q.File), s.QueueHeader(), rep)
	if f != nil {
		ids := map[string]bool{}
		for id := range seen {
			ids[id] = true
		}
		sum := FileSummary{File: q.File, IsQueue: true}
		qseen := map[string]int{}
		prev := 0
		for _, rec := range f.Records {
			if len(rec.Fields) != len(f.Header) {
				rep.add([]Issue{fileIssue(q.File, rec.Line, fmt.Sprintf("expected %d fields, found %d", len(f.Header), len(rec.Fields)))})
				continue
			}
			sum.Rows++
			r := ToMap(f.Header, rec.Fields)
			rep.add(CheckQueueEntry(s, r, ids, q.File, rec.Line))
			if r["status"] == "open" {
				sum.Open++
			}
			if n, ok := idNumber(r["id"], q.IDPrefix); ok && n > 0 {
				if l, dup := qseen[r["id"]]; dup {
					rep.add([]Issue{{Severity: Error, File: q.File, Line: rec.Line, ID: r["id"], Field: "id",
						Message: fmt.Sprintf("id: %s already used on line %d", r["id"], l)}})
				}
				qseen[r["id"]] = rec.Line
				if n <= prev {
					rep.add([]Issue{{Severity: Warning, File: q.File, Line: rec.Line, ID: r["id"], Field: "id",
						Message: fmt.Sprintf("id: %s is not greater than the previous id", r["id"])}})
				}
				if n > prev {
					prev = n
				}
			}
		}
		rep.Files = append(rep.Files, sum)
	}
	checkWishlist(s, dataDir, mediaOf, owned, rep)
	return rep
}

// checkWishlist checks wishlist.csv: each entry, its ids, and the duplicates of wanted
// wishes with owned items and with each other (warnings).
func checkWishlist(s *schema.Schema, dataDir string, mediaOf map[string]string, owned map[string][]string, rep *Report) {
	w := s.Wishlist
	f := checkFileBasics(filepath.Join(dataDir, w.File), s.WishlistHeader(), rep)
	if f == nil {
		return
	}
	sum := FileSummary{File: w.File, IsWishlist: true}
	var wishes []map[string]string
	lines := map[string]int{}
	prev := 0
	for _, rec := range f.Records {
		if len(rec.Fields) != len(f.Header) {
			rep.add([]Issue{fileIssue(w.File, rec.Line, fmt.Sprintf("expected %d fields, found %d", len(f.Header), len(rec.Fields)))})
			continue
		}
		sum.Rows++
		r := ToMap(f.Header, rec.Fields)
		rep.add(CheckWish(s, r, mediaOf, w.File, rec.Line))
		if r["status"] == "wanted" {
			sum.Wanted++
		}
		if n, ok := idNumber(r["id"], w.IDPrefix); ok && n > 0 {
			if l, dup := lines[r["id"]]; dup {
				rep.add([]Issue{{Severity: Error, File: w.File, Line: rec.Line, ID: r["id"], Field: "id",
					Message: fmt.Sprintf("id: %s already used on line %d", r["id"], l)}})
				continue
			}
			lines[r["id"]] = rec.Line
			if n <= prev {
				rep.add([]Issue{{Severity: Warning, File: w.File, Line: rec.Line, ID: r["id"], Field: "id",
					Message: fmt.Sprintf("id: %s is not greater than the previous id", r["id"])}})
			}
			if n > prev {
				prev = n
			}
		}
		wishes = append(wishes, r)
	}
	rep.add(wishDuplicates(wishes, lines, owned, w.File))
	rep.Files = append(rep.Files, sum)
}
