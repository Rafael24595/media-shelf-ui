// Package schema loads the machine-readable definition of the media-shelf data files
// (media-shelf/schema/schema.json, ADR-0006 in media-shelf).
package schema

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"sort"
	"strings"
)

// Column describes one CSV column.
type Column struct {
	Name          string `json:"name"`
	Type          string `json:"type"` // id, text, list, enum, boolean, integer, date, isbn
	Required      bool   `json:"required"`
	Description   string `json:"description,omitempty"`
	Values        string `json:"values,omitempty"`    // vocabulary key (formats, platforms, missing_items, ...)
	Min           *int   `json:"min,omitempty"`       // integer / integer list items
	Max           *int   `json:"max,omitempty"`       //
	ItemType      string `json:"item_type,omitempty"` // for lists of integers
	Style         string `json:"style,omitempty"`     // "kebab": lowercase, hyphens instead of spaces
	Synonyms      string `json:"synonyms,omitempty"`  // vocabulary key of a synonym map
	Forbidden     string `json:"forbidden,omitempty"` // vocabulary key of forbidden values
	AllowYearOnly bool   `json:"allow_year_only,omitempty"`
	AllowPartial  bool   `json:"allow_partial,omitempty"` // YYYY, YYYY-MM or YYYY-MM-DD (media-shelf ADR-0032)
	References    string `json:"references,omitempty"`    // "data_ids"
	Format        string `json:"format,omitempty"`        // "url": list items are absolute http(s) URLs
	Scale         string `json:"scale,omitempty"`
}

// MediaType is one data file (movies, video games, ...).
type MediaType struct {
	Key          string   `json:"-"`
	Label        string   `json:"label"`
	File         string   `json:"file"`
	IDPrefix     string   `json:"id_prefix"`
	Formats      []string `json:"formats"`
	CopiesBy     string   `json:"copies_by"` // the column whose values name the copies (media-shelf ADR-0024)
	Color        string   `json:"color"`     // its colour, a name of the colors vocabulary (media-shelf ADR-0033)
	ExtraColumns []Column `json:"extra_columns"`
}

// CopiesByFormats tells whether the formats name this media type's copies, as in movies; when
// not, another column does (platform, in video games) and formats describe each copy.
func (mt *MediaType) CopiesByFormats() bool { return mt.CopiesBy == "formats" }

// Vocabulary returns a list vocabulary by the name a column's values give it.
func (s *Schema) Vocabulary(name string) []string {
	switch name {
	case "platforms":
		return s.Vocabularies.Platforms
	case "countries":
		return s.Vocabularies.Countries
	case "series_types":
		return s.Vocabularies.SeriesTypes
	}
	return nil
}

// CopyValues are the values copies of this media type can be made of: its formats, or the
// vocabulary of its copies_by column.
func (s *Schema) CopyValues(mt *MediaType) []string {
	if mt.CopiesByFormats() {
		return mt.Formats
	}
	for _, c := range mt.ExtraColumns {
		if c.Name == mt.CopiesBy {
			return s.Vocabulary(c.Values)
		}
	}
	return nil
}

// Vocabularies holds the controlled vocabularies.
type Vocabularies struct {
	Colors         []string            `json:"colors"` // the media types' colours (media-shelf ADR-0033)
	DigitalFormats []string            `json:"digital_formats"`
	MissingItems   map[string][]string `json:"missing_items"` // value -> media types it applies to
	EditionTypes   map[string][]string `json:"edition_types"` // value -> media types it applies to (media-shelf ADR-0024)
	ConditionScale map[string]string   `json:"condition_scale"`
	Platforms      []string            `json:"platforms"`
	Countries      []string            `json:"countries"` // ISO 3166-1 alpha-2 (ADR-0017 in media-shelf)
	SeriesTypes    []string            `json:"series_types"`
	GenreSynonyms  map[string]string   `json:"genre_synonyms"`
	TagSynonyms    map[string]string   `json:"tag_synonyms"`
	ForbiddenTags  []string            `json:"forbidden_tags"`
}

// ReviewQueue describes data/review_queue.csv.
type ReviewQueue struct {
	File     string            `json:"file"`
	IDPrefix string            `json:"id_prefix"`
	Columns  []Column          `json:"columns"`
	Statuses []string          `json:"statuses"`
	Reasons  map[string]string `json:"reasons"`
}

// Wishlist describes data/wishlist.csv (ADR-0019 in media-shelf).
type Wishlist struct {
	File       string   `json:"file"`
	IDPrefix   string   `json:"id_prefix"`
	Columns    []Column `json:"columns"`
	Statuses   []string `json:"statuses"`
	Priorities []string `json:"priorities"`
}

// Manifest describes the data folder's manifest (ADR-0008 in media-shelf).
type Manifest struct {
	File     string `json:"file"`
	Required bool   `json:"required"`
}

// Schema is the whole contract.
type Schema struct {
	Version           string                `json:"version"`
	CoreColumns       []Column              `json:"core_columns"`
	MediaTypes        map[string]*MediaType `json:"media_types"`
	Vocabularies      Vocabularies          `json:"vocabularies"`
	IdentifyingFields []string              `json:"identifying_fields"`
	ReviewQueue       ReviewQueue           `json:"review_queue"`
	Wishlist          Wishlist              `json:"wishlist"`
	Manifest          *Manifest             `json:"manifest,omitempty"`
	Raw               json.RawMessage       `json:"-"`
}

// Load reads and checks schema.json.
func Load(path string) (*Schema, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var s Schema
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if len(s.CoreColumns) == 0 || len(s.MediaTypes) == 0 || s.ReviewQueue.File == "" {
		return nil, fmt.Errorf("%s: incomplete schema", path)
	}
	if s.Wishlist.File == "" {
		return nil, fmt.Errorf("%s: no wishlist (media-shelf ADR-0019 or later is needed)", path)
	}
	for k, mt := range s.MediaTypes {
		mt.Key = k
		if mt.CopiesBy == "" {
			mt.CopiesBy = "formats" // a schema before media-shelf ADR-0024
		}
		if !mt.CopiesByFormats() && !slices.ContainsFunc(mt.ExtraColumns, func(c Column) bool { return c.Name == mt.CopiesBy && c.Type == "list" && c.Values != "" }) {
			return nil, fmt.Errorf("%s: copies_by of %s is '%s', not a list column of it with a vocabulary", path, k, mt.CopiesBy)
		}
		// a copy's values are joined by "+", numbered after "#" and come before ":" (media-shelf
		// ADR-0022, ADR-0024, ADR-0025)
		for _, f := range append(slices.Clone(mt.Formats), s.CopyValues(mt)...) {
			if strings.ContainsAny(f, ":+|#") {
				return nil, fmt.Errorf("%s: '%s' of %s contains ':', '+', '#' or '|'", path, f, k)
			}
		}
	}
	s.Raw = raw
	return &s, nil
}

// MediaTypeKeys returns the media type keys in a stable order (by file name).
func (s *Schema) MediaTypeKeys() []string {
	keys := make([]string, 0, len(s.MediaTypes))
	for k := range s.MediaTypes {
		keys = append(keys, k)
	}
	order := map[string]int{"movie": 0, "video_game": 1, "book": 2, "technical_book": 3, "series": 4}
	sort.Slice(keys, func(i, j int) bool {
		oi, iok := order[keys[i]]
		oj, jok := order[keys[j]]
		if iok && jok {
			return oi < oj
		}
		if iok != jok {
			return iok
		}
		return keys[i] < keys[j]
	})
	return keys
}

// Columns returns the full column list (core + extra) of a media type.
func (s *Schema) Columns(mediaType string) []Column {
	mt := s.MediaTypes[mediaType]
	cols := append([]Column{}, s.CoreColumns...)
	if mt != nil {
		cols = append(cols, mt.ExtraColumns...)
	}
	return cols
}

// Header returns the column names of a media type, in order.
func (s *Schema) Header(mediaType string) []string {
	cols := s.Columns(mediaType)
	h := make([]string, len(cols))
	for i, c := range cols {
		h[i] = c.Name
	}
	return h
}

// QueueHeader returns the column names of the review queue.
func (s *Schema) QueueHeader() []string { return names(s.ReviewQueue.Columns) }

// WishlistHeader returns the column names of the wishlist.
func (s *Schema) WishlistHeader() []string { return names(s.Wishlist.Columns) }

func names(cols []Column) []string {
	h := make([]string, len(cols))
	for i, c := range cols {
		h[i] = c.Name
	}
	return h
}

// MediaTypeByFile finds the media type stored in a file name.
func (s *Schema) MediaTypeByFile(name string) (string, bool) {
	for k, mt := range s.MediaTypes {
		if mt.File == name {
			return k, true
		}
	}
	return "", false
}

// IsIdentifying reports whether a field is an identifying field (ADR-0004).
func (s *Schema) IsIdentifying(field string) bool {
	for _, f := range s.IdentifyingFields {
		if f == field {
			return true
		}
	}
	return false
}
