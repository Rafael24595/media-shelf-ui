package config

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

// Covers chooses where cover candidates are looked up (ADR-0016). Which sources exist and
// what each one needs is up to the covers package: this is only their configuration.
//
//	"covers": {
//	  "order":   { "movie": ["tmdb", "wikipedia"], "video_game": [] },
//	  "sources": { "tmdb": { "api_key_env": "TMDB_API_KEY", "language": "es" } }
//	}
//
// Only the media types listed in order, with at least one source, have a cover lookup:
// without this section there is none.
//
// search adds, beside Find cover, a link to a web search for the cover (ADR-0046); without it
// there is no link. It opens in a new tab, or with "open": "window" in a window of its own,
// width × height, in pixels (800) or as a share of the screen ("40%"; 40% × 100% by default),
// at the left of the screen (the drawer is on the right), the same one for every search:
//
//	"search": { "name": "Google Images", "url": "https://www.google.com/search?tbm=isch&tbs=isz:l&q={query}", "open": "window", "width": "40%", "height": "100%" }
type Covers struct {
	Order   map[string][]string        `json:"order,omitempty"`   // media type -> source names, in the order shown
	Sources map[string]json.RawMessage `json:"sources,omitempty"` // source name -> its settings
	Search  *CoverSearch               `json:"search,omitempty"`  // a web search for the cover, by hand (ADR-0046)
}

// CoverSearch is a web search the owner opens to find a cover by hand: the link's text, the
// address with {query} where the search goes, and how it opens.
type CoverSearch struct {
	Name   string     `json:"name"`
	URL    string     `json:"url"`
	Open   string     `json:"open,omitempty"`  // "tab" (the default) or "window"
	Width  WindowSize `json:"width,omitzero"`  // the window's (zero: the default)
	Height WindowSize `json:"height,omitzero"` // the window's (zero: the default)
}

// WindowSize is a length of the search's window: pixels (800) or a share of the screen's
// ("40%"), worked out on each search, on the screen the browser is on.
type WindowSize struct {
	Pixels  int // > 0 when in pixels
	Percent int // 1–100 when a share of the screen
}

// UnmarshalJSON reads a number of pixels or a string "N%".
func (w *WindowSize) UnmarshalJSON(data []byte) error {
	var n int
	if json.Unmarshal(data, &n) == nil {
		if n <= 0 {
			return fmt.Errorf("a window size in pixels must be positive, not %d", n)
		}
		*w = WindowSize{Pixels: n}
		return nil
	}
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return fmt.Errorf(`a window size is a number of pixels or a share of the screen ("40%%"), not %s`, data)
	}
	p, err := strconv.Atoi(strings.TrimSuffix(strings.TrimSpace(s), "%"))
	if !strings.HasSuffix(strings.TrimSpace(s), "%") || err != nil || p < 1 || p > 100 {
		return fmt.Errorf(`a window size as a share of the screen goes from "1%%" to "100%%", not %q`, s)
	}
	*w = WindowSize{Percent: p}
	return nil
}

// MarshalJSON writes it as it is read: pixels as a number, a share as "N%".
func (w WindowSize) MarshalJSON() ([]byte, error) {
	if w.Percent > 0 {
		return json.Marshal(strconv.Itoa(w.Percent) + "%")
	}
	return json.Marshal(w.Pixels)
}

// IsZero tells an unset size (the default).
func (w WindowSize) IsZero() bool { return w.Pixels == 0 && w.Percent == 0 }

// checkCovers checks the cover search: a name, and an http(s) address with {query}.
func checkCovers(c *Covers) error {
	if c == nil || c.Search == nil {
		return nil
	}
	s := c.Search
	switch {
	case strings.TrimSpace(s.Name) == "":
		return fmt.Errorf("covers.search: name is required")
	case !strings.HasPrefix(s.URL, "https://") && !strings.HasPrefix(s.URL, "http://"):
		return fmt.Errorf("covers.search: url must start with http:// or https://")
	case !strings.Contains(s.URL, "{query}"):
		return fmt.Errorf("covers.search: url must hold {query}, where the search goes")
	case s.Open != "" && s.Open != "tab" && s.Open != "window":
		return fmt.Errorf(`covers.search: open must be "tab" or "window"`)
	}
	return nil
}
