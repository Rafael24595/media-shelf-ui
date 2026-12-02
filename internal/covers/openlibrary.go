package covers

import (
	"context"
	"fmt"
	"net/url"
	"strings"
)

// openLibrary returns the covers of the books that match (ADR-0015). It needs no key.
type openLibrary struct {
	search string // search endpoint
	covers string // covers, as a base URL
}

func (*openLibrary) name() string           { return "Open Library" }
func (*openLibrary) notice() string         { return "" }
func (s *openLibrary) imageHosts() []string { return []string{hostOf(s.covers)} }

// find searches the book by ISBN or, without one, by title and author, and returns the
// covers of the matches (by cover id, which is not rate-limited).
func (s *openLibrary) find(ctx context.Context, w *web, _ string, item map[string]string) ([]Candidate, error) {
	q := url.Values{"limit": {"6"}, "fields": {"key,title,author_name,cover_i,first_publish_year"}}
	if isbn := strings.TrimSpace(item["isbn"]); isbn != "" {
		q.Set("q", "isbn:"+isbn)
	} else {
		q.Set("title", item["original_title"])
		if author, _, _ := strings.Cut(item["creator"], "|"); author != "" {
			q.Set("author", author)
		}
	}
	var out struct {
		Docs []struct {
			Key     string   `json:"key"`
			Title   string   `json:"title"`
			Authors []string `json:"author_name"`
			CoverID int      `json:"cover_i"`
			Year    int      `json:"first_publish_year"`
		} `json:"docs"`
	}
	if err := w.getJSON(ctx, s.search+"?"+q.Encode(), nil, &out); err != nil {
		return nil, err
	}
	found := []Candidate{}
	seen := map[int]bool{}
	for _, d := range out.Docs {
		if d.CoverID <= 0 || seen[d.CoverID] {
			continue
		}
		seen[d.CoverID] = true
		title := d.Title
		if len(d.Authors) > 0 {
			title += " — " + strings.Join(d.Authors, ", ")
		}
		if d.Year > 0 {
			title += fmt.Sprintf(" (%d)", d.Year)
		}
		base := fmt.Sprintf("%s/b/id/%d", s.covers, d.CoverID)
		page := ""
		if d.Key != "" {
			page = "https://openlibrary.org" + d.Key
		}
		found = append(found, Candidate{URL: base + "-L.jpg", Thumb: base + "-M.jpg", Title: title, Page: page})
	}
	return found, nil
}
