// Package covers looks up cover candidates for an item in online sources (ADR-0015) chosen
// by configuration (ADR-0016). Each media type has a list of sources, asked together; their
// answers come back grouped by source, in the configured order. A media type without
// sources, or no configuration at all, has no lookup: the page does not offer it. Nothing is
// saved here: the owner sees the candidates and the server downloads only the one accepted
// (Fetch).
//
// Sources are compiled in (sources.go); the configuration only chooses which ones each media
// type uses, in what order, and their settings.
package covers

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"media-shelf-ui/internal/config"
)

// Candidate is one possible cover.
type Candidate struct {
	URL      string `json:"url"`                // the image
	Thumb    string `json:"thumb,omitempty"`    // a smaller version, when the source has one
	Source   string `json:"source"`             // the source's display name
	Title    string `json:"title"`              // what the image belongs to (article, book, film)
	Page     string `json:"page,omitempty"`     // where it was found
	Language string `json:"language,omitempty"` // language of the text on the image, when the source says
	Width    int    `json:"width,omitempty"`
	Height   int    `json:"height,omitempty"`
}

// Group is what one source answered for an item.
type Group struct {
	Source     string      `json:"source"`           // display name
	Notice     string      `json:"notice,omitempty"` // attribution the source asks to show with its images
	Candidates []Candidate `json:"candidates"`       // in the source's order; empty when it found nothing
	Error      string      `json:"error,omitempty"`  // why the source could not be asked
}

// ErrNotAllowed is returned for an image address outside the sources' hosts.
var ErrNotAllowed = errors.New("not an image address of a cover source")

// Finder asks the sources configured for each media type. The zero value is not usable:
// use New.
type Finder struct {
	web        *web
	order      map[string][]source // media type -> its sources, in order
	imageHosts map[string]bool     // hosts of the active sources' images
}

// New returns a finder of the real sources, configured by c (nil: none, no lookup at all). userAgent
// identifies the application, as Wikimedia asks; getenv reads the variables that hold keys.
// Warnings name the configured sources that are left out (a key that is not set).
func New(userAgent string, c *config.Covers, getenv func(string) string) (*Finder, []string, error) {
	return NewWith(userAgent, c, getenv, Public, &http.Client{Timeout: 20 * time.Second})
}

// NewWith is New with other endpoints and HTTP client (tests).
func NewWith(userAgent string, c *config.Covers, getenv func(string) string, e Endpoints, client *http.Client) (*Finder, []string, error) {
	if c == nil {
		c = &config.Covers{}
	}
	for name := range c.Sources {
		if _, ok := registry[name]; !ok {
			return nil, nil, fmt.Errorf("unknown source %q in sources (known: %s)", name, known())
		}
	}
	for media := range c.Order {
		if !mediaTypes[media] {
			return nil, nil, fmt.Errorf("unknown media type %q in order (known: %s)", media, strings.Join(slices.Sorted(maps.Keys(mediaTypes)), ", "))
		}
	}
	f := &Finder{web: &web{client: client, userAgent: userAgent}, order: map[string][]source{}, imageHosts: map[string]bool{}}
	built := map[string]source{}
	var warnings []string
	for media, names := range c.Order {
		seen := map[string]bool{}
		for _, name := range names {
			if seen[name] {
				return nil, nil, fmt.Errorf("%s lists %q twice", media, name)
			}
			seen[name] = true
			spec, ok := registry[name]
			if !ok {
				return nil, nil, fmt.Errorf("unknown source %q for %s (known: %s)", name, media, known())
			}
			if !spec.supports[media] {
				return nil, nil, fmt.Errorf("%s has nothing for %s", name, media)
			}
			s, done := built[name]
			if !done {
				var err error
				s, err = spec.build(c.Sources[name], getenv, e)
				var off *disabledError
				if errors.As(err, &off) {
					warnings = append(warnings, fmt.Sprintf("%s left out: %s", name, off.reason))
				} else if err != nil {
					return nil, nil, fmt.Errorf("%s: %w", name, err)
				}
				built[name] = s
			}
			if s == nil {
				continue // disabled; already warned
			}
			f.order[media] = append(f.order[media], s)
		}
	}
	for _, s := range built {
		if s == nil {
			continue
		}
		for _, h := range s.imageHosts() {
			f.imageHosts[h] = true
		}
	}
	return f, warnings, nil
}

// Sources names the sources of a media type, in order (empty: no lookup for it).
func (f *Finder) Sources(media string) []string {
	var names []string
	for _, s := range f.order[media] {
		names = append(names, s.name())
	}
	return names
}

// Find asks every source of the media type at once and returns their answers in the
// configured order. A source that fails gives a group with its error; err is only set when
// every source failed. No sources for the media type: no groups.
func (f *Finder) Find(ctx context.Context, media string, item map[string]string) ([]Group, error) {
	sources := f.order[media]
	groups := make([]Group, len(sources))
	var wg sync.WaitGroup
	for i, s := range sources {
		wg.Add(1)
		go func() {
			defer wg.Done()
			g := Group{Source: s.name(), Notice: s.notice(), Candidates: []Candidate{}}
			found, err := s.find(ctx, f.web, media, item)
			if err != nil {
				g.Error = err.Error()
			}
			for _, c := range found {
				if f.allowedImage(c.URL) {
					if c.Thumb != "" && !f.allowedImage(c.Thumb) {
						c.Thumb = ""
					}
					c.Source = g.Source
					g.Candidates = append(g.Candidates, c)
				}
			}
			groups[i] = g
		}()
	}
	wg.Wait()
	var failed []string
	for _, g := range groups {
		if g.Error != "" {
			failed = append(failed, g.Source+": "+g.Error)
		}
	}
	if len(groups) > 0 && len(failed) == len(groups) {
		return groups, errors.New(strings.Join(failed, "; "))
	}
	return groups, nil
}

// allowedImage tells whether an address is an https image of one of the sources' hosts.
func (f *Finder) allowedImage(address string) bool {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || u.User != nil || !f.imageHosts[u.Host] {
		return false
	}
	ext := strings.ToLower(u.Path[strings.LastIndex(u.Path, ".")+1:])
	return ext == "jpg" || ext == "jpeg" || ext == "png" || ext == "webp" || ext == "gif"
}

// Fetch opens an image of a source (a candidate's URL or thumb); the caller reads and
// closes it. Any other address is refused, so the server cannot be used to fetch anything
// else. Redirects are followed: Open Library serves its covers from archive.org.
func (f *Finder) Fetch(ctx context.Context, address string) (io.ReadCloser, error) {
	if !f.allowedImage(address) {
		return nil, ErrNotAllowed
	}
	res, err := f.web.get(ctx, address, nil)
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

// Configured tells whether any media type has a source.
func (f *Finder) Configured() bool {
	for _, s := range f.order {
		if len(s) > 0 {
			return true
		}
	}
	return false
}
