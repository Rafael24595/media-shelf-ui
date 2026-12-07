package covers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
)

// source is one place covers are looked up in.
type source interface {
	name() string         // display name, shown above its candidates
	notice() string       // attribution to show with its images ("" when none)
	imageHosts() []string // hosts its images are served from
	find(ctx context.Context, w *web, media string, item map[string]string) ([]Candidate, error)
}

// spec is how a source is built from its settings, and what it has covers for.
type spec struct {
	supports map[string]bool
	build    func(settings json.RawMessage, getenv func(string) string, e Endpoints) (source, error)
}

// disabledError is the reason a configured source is left out (a missing key): the server
// starts without it instead of failing.
type disabledError struct{ reason string }

func (e *disabledError) Error() string { return e.reason }

func disabled(reason string) error { return &disabledError{reason} }

// registry holds every source compiled in, by the name the configuration uses.
var registry = map[string]spec{
	"wikipedia": {
		supports: map[string]bool{"movie": true, "series": true, "video_game": true},
		build: func(raw json.RawMessage, _ func(string) string, e Endpoints) (source, error) {
			if err := settings(raw, &struct{}{}); err != nil {
				return nil, err
			}
			return &wikipedia{api: e.Wikipedia, images: e.WikipediaImages}, nil
		},
	},
	"openlibrary": {
		supports: map[string]bool{"book": true, "technical_book": true},
		build: func(raw json.RawMessage, _ func(string) string, e Endpoints) (source, error) {
			if err := settings(raw, &struct{}{}); err != nil {
				return nil, err
			}
			return &openLibrary{search: e.OpenLibrary, covers: e.OpenLibraryCovers}, nil
		},
	},
	"tmdb": {
		supports: map[string]bool{"movie": true, "series": true},
		build:    buildTMDB,
	},
}

// mediaTypes are the media types the configuration may list.
var mediaTypes = map[string]bool{"movie": true, "series": true, "video_game": true, "book": true, "technical_book": true}

func known() string {
	var names []string
	for n := range registry {
		names = append(names, n)
	}
	slices.Sort(names)
	return strings.Join(names, ", ")
}

// settings reads a source's settings strictly, so a misspelt key is an error and not a
// silently ignored value. Missing settings are an empty object.
func settings(raw json.RawMessage, v any) error {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return fmt.Errorf("settings: %w", err)
	}
	return nil
}

// Endpoints are the addresses of the sources.
type Endpoints struct {
	Wikipedia         string // MediaWiki API endpoint
	WikipediaImages   string // base URL of Wikimedia's images
	OpenLibrary       string // Open Library search endpoint
	OpenLibraryCovers string // Open Library covers, as a base URL
	TMDB              string // TMDB API, as a base URL (version included)
	TMDBImages        string // TMDB images, as a base URL (before the size)
	TMDBSite          string // TMDB web pages, as a base URL (links only)
}

// Public are the real sources.
var Public = Endpoints{
	Wikipedia:         "https://en.wikipedia.org/w/api.php",
	WikipediaImages:   "https://upload.wikimedia.org",
	OpenLibrary:       "https://openlibrary.org/search.json",
	OpenLibraryCovers: "https://covers.openlibrary.org",
	TMDB:              "https://api.themoviedb.org/3",
	TMDBImages:        "https://image.tmdb.org/t/p",
	TMDBSite:          "https://www.themoviedb.org",
}

// hostOf is the host of a base URL ("" when it has none).
func hostOf(base string) string {
	u, err := url.Parse(base)
	if err != nil {
		return ""
	}
	return u.Host
}

// year is the year of a release_date ("" when there is none).
func year(item map[string]string) string {
	y, _, _ := strings.Cut(item["release_date"], "-")
	return y
}
