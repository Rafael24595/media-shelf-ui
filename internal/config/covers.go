package config

import "encoding/json"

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
type Covers struct {
	Order   map[string][]string        `json:"order,omitempty"`   // media type -> source names, in the order shown
	Sources map[string]json.RawMessage `json:"sources,omitempty"` // source name -> its settings
}
