package covers

import (
	"context"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// wikipedia returns the lead images of the English Wikipedia's matching articles (ADR-0015):
// usually one poster or box cover per article, of the original release. It needs no key.
type wikipedia struct {
	api    string // MediaWiki API endpoint
	images string // base URL of its images
}

func (*wikipedia) name() string           { return "Wikipedia" }
func (*wikipedia) notice() string         { return "" }
func (s *wikipedia) imageHosts() []string { return []string{hostOf(s.images)} }

// minWidth leaves out icons and logos that some articles have as their lead image.
const minWidth = 100

// previewWidth is the width of the previews: one of the thumbnail widths Wikimedia keeps
// ready, enough for the 150 px candidates on screens of up to twice the density. Wikimedia
// refuses thumbnails of other widths when many are asked at once (HTTP 429,
// https://www.mediawiki.org/wiki/Common_thumbnail_sizes), and a refused preview made
// candidates go missing until the lookup was tried again. Only the preview is small: the
// image accepted is the original.
const previewWidth = 330

// thumbWidth is the width in the name of a Wikimedia thumbnail (".../400px-Poster.jpg").
var thumbWidth = regexp.MustCompile(`/[0-9]+px-([^/]*)$`)

// wikipediaKinds is the word added to the search for each media type.
var wikipediaKinds = map[string]string{"movie": "film", "series": "television series", "video_game": "video game"}

func (s *wikipedia) find(ctx context.Context, w *web, media string, item map[string]string) ([]Candidate, error) {
	kind := wikipediaKinds[media]
	found, err := s.search(ctx, w, strings.TrimSpace(item["original_title"]+" "+year(item)+" "+kind))
	if err == nil && len(found) == 0 && item["edition_title"] != item["original_title"] {
		found, err = s.search(ctx, w, strings.TrimSpace(item["edition_title"]+" "+year(item)+" "+kind))
	}
	return found, err
}

// search returns the lead images of the articles found, in search order. Posters and covers
// are not free images, so pilicense=any is needed to get them.
func (s *wikipedia) search(ctx context.Context, w *web, query string) ([]Candidate, error) {
	q := url.Values{
		"action": {"query"}, "format": {"json"}, "formatversion": {"2"},
		"generator": {"search"}, "gsrsearch": {query}, "gsrlimit": {"4"}, "gsrnamespace": {"0"},
		"prop": {"pageimages|info"}, "piprop": {"original|thumbnail"}, "pithumbsize": {"330"},
		"pilicense": {"any"}, "inprop": {"url"},
	}
	var out struct {
		Query struct {
			Pages []struct {
				Title    string `json:"title"`
				Index    int    `json:"index"`
				FullURL  string `json:"fullurl"`
				Original *struct {
					Source string `json:"source"`
					Width  int    `json:"width"`
					Height int    `json:"height"`
				} `json:"original"`
				Thumbnail *struct {
					Source string `json:"source"`
				} `json:"thumbnail"`
			} `json:"pages"`
		} `json:"query"`
	}
	if err := w.getJSON(ctx, s.api+"?"+q.Encode(), nil, &out); err != nil {
		return nil, err
	}
	pages := out.Query.Pages
	// the API does not keep the search order in the list; index is the rank
	for i := 1; i < len(pages); i++ {
		for j := i; j > 0 && pages[j].Index < pages[j-1].Index; j-- {
			pages[j], pages[j-1] = pages[j-1], pages[j]
		}
	}
	found := []Candidate{}
	for _, p := range pages {
		if p.Original == nil || p.Original.Width < minWidth {
			continue
		}
		c := Candidate{URL: p.Original.Source, Title: p.Title, Page: p.FullURL, Width: p.Original.Width, Height: p.Original.Height}
		if p.Thumbnail != nil {
			c.Thumb = previewOf(p.Thumbnail.Source, p.Original.Width)
		}
		found = append(found, c)
	}
	return found, nil
}

// previewOf is the thumbnail to preview an image width wide by: none (the image itself) when
// it is no wider than previewWidth; otherwise the thumbnail previewWidth wide. A thumbnail
// address of another form is not used.
func previewOf(thumb string, width int) string {
	if width <= previewWidth || !thumbWidth.MatchString(thumb) {
		return ""
	}
	return thumbWidth.ReplaceAllString(thumb, "/"+strconv.Itoa(previewWidth)+"px-$1")
}
