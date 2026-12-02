package covers

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
)

// tmdb returns the posters of the film or series TMDB matches (ADR-0016): many per title, in
// several languages, with the audience's votes. It needs a key, read from an environment
// variable so that it is not written in the configuration file.
type tmdb struct {
	api, images, site string
	key               string // API key (v3) or API read access token (v4)
	language          string // ISO 639-1 code whose posters come first ("": none preferred)
}

// tmdbSettings are the settings of the source in the configuration.
type tmdbSettings struct {
	APIKeyEnv string `json:"api_key_env"` // environment variable holding the key
	Language  string `json:"language"`    // ISO 639-1 code (es, en…) of the posters shown first
}

// maxPosters keeps the candidates of one title to what can be looked through.
const maxPosters = 12

func buildTMDB(raw json.RawMessage, getenv func(string) string, e Endpoints) (source, error) {
	var s tmdbSettings
	if err := settings(raw, &s); err != nil {
		return nil, err
	}
	if s.APIKeyEnv == "" {
		return nil, errors.New(`settings: api_key_env is required (the environment variable that holds the key)`)
	}
	if s.Language != "" && (len(s.Language) != 2 || strings.ToLower(s.Language) != s.Language) {
		return nil, fmt.Errorf("settings: language %q is not a two-letter lowercase ISO 639-1 code (es, en…)", s.Language)
	}
	key := strings.TrimSpace(getenv(s.APIKeyEnv))
	if key == "" {
		return nil, disabled(s.APIKeyEnv + " is not set")
	}
	return &tmdb{api: e.TMDB, images: e.TMDBImages, site: e.TMDBSite, key: key, language: s.Language}, nil
}

func (*tmdb) name() string { return "TMDB" }

// notice is the attribution TMDB's terms ask for.
func (*tmdb) notice() string {
	return "Este producto usa la API de TMDB, pero TMDB no lo respalda ni lo certifica."
}

func (s *tmdb) imageHosts() []string { return []string{hostOf(s.images)} }

// tmdbKinds are TMDB's path and year parameter for each media type.
var tmdbKinds = map[string]struct{ path, year, page string }{
	"movie":  {"movie", "year", "movie"},
	"series": {"tv", "first_air_date_year", "tv"},
}

func (s *tmdb) find(ctx context.Context, w *web, media string, item map[string]string) ([]Candidate, error) {
	kind := tmdbKinds[media]
	match, err := s.search(ctx, w, kind.path, kind.year, item["original_title"], year(item))
	if err == nil && match == nil && item["edition_title"] != item["original_title"] {
		match, err = s.search(ctx, w, kind.path, kind.year, item["edition_title"], year(item))
	}
	if err != nil || match == nil {
		return []Candidate{}, err
	}
	var out struct {
		Posters []tmdbPoster `json:"posters"`
	}
	if err := s.get(ctx, w, fmt.Sprintf("/%s/%d/images", kind.path, match.ID), nil, &out); err != nil {
		return nil, err
	}
	posters := out.Posters
	// the preferred language first, then posters without text, then the rest; the most
	// voted first within each
	rank := func(lang *string) int {
		switch {
		case lang == nil || *lang == "":
			return 1
		case *lang == s.language:
			return 0
		default:
			return 2
		}
	}
	slices.SortStableFunc(posters, func(a, b tmdbPoster) int {
		return cmp.Or(cmp.Compare(rank(a.Language), rank(b.Language)), cmp.Compare(b.Average, a.Average), cmp.Compare(b.Count, a.Count))
	})
	title := match.title()
	if y, _, _ := strings.Cut(match.date(), "-"); y != "" {
		title += " (" + y + ")"
	}
	page := fmt.Sprintf("%s/%s/%d", s.site, kind.page, match.ID)
	found := []Candidate{}
	for _, p := range posters {
		if len(found) == maxPosters {
			break
		}
		if p.Path == "" {
			continue
		}
		c := Candidate{URL: s.images + "/original" + p.Path, Thumb: s.images + "/w342" + p.Path, Title: title, Page: page, Width: p.Width, Height: p.Height}
		if p.Language != nil {
			c.Language = *p.Language
		}
		found = append(found, c)
	}
	return found, nil
}

// tmdbPoster is one poster of a title.
type tmdbPoster struct {
	Path     string  `json:"file_path"`
	Language *string `json:"iso_639_1"` // null: no text
	Average  float64 `json:"vote_average"`
	Count    int     `json:"vote_count"`
	Width    int     `json:"width"`
	Height   int     `json:"height"`
}

// tmdbMatch is a search result: a film (title, release_date) or a series (name,
// first_air_date).
type tmdbMatch struct {
	ID            int    `json:"id"`
	OriginalTitle string `json:"original_title"`
	OriginalName  string `json:"original_name"`
	ReleaseDate   string `json:"release_date"`
	FirstAirDate  string `json:"first_air_date"`
}

func (m *tmdbMatch) title() string { return cmp.Or(m.OriginalTitle, m.OriginalName) }
func (m *tmdbMatch) date() string  { return cmp.Or(m.ReleaseDate, m.FirstAirDate) }

// search returns TMDB's best match for a title (nil: none).
func (s *tmdb) search(ctx context.Context, w *web, path, yearParam, title, year string) (*tmdbMatch, error) {
	if strings.TrimSpace(title) == "" {
		return nil, nil
	}
	q := url.Values{"query": {title}, "include_adult": {"false"}}
	if year != "" {
		q.Set(yearParam, year)
	}
	var out struct {
		Results []tmdbMatch `json:"results"`
	}
	if err := s.get(ctx, w, "/search/"+path, q, &out); err != nil {
		return nil, err
	}
	if len(out.Results) == 0 {
		return nil, nil
	}
	return &out.Results[0], nil
}

// get calls the API with the key: a read access token (a JWT) goes in the Authorization
// header, an API key in the query, as TMDB accepts either.
func (s *tmdb) get(ctx context.Context, w *web, path string, q url.Values, v any) error {
	if q == nil {
		q = url.Values{}
	}
	var headers map[string]string
	if strings.Count(s.key, ".") == 2 {
		headers = map[string]string{"Authorization": "Bearer " + s.key}
	} else {
		q.Set("api_key", s.key)
	}
	address := s.api + path
	if len(q) > 0 {
		address += "?" + q.Encode()
	}
	return w.getJSON(ctx, address, headers, v)
}
