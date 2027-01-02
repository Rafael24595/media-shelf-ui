// Package profile works out the owner's taste profile from the collection (ADR-0078): per media
// type, how much more often than the average each feature of a row (a genre, a creator, a
// decade…) goes with a favourite. Deterministic to the byte: the same rows give the same
// profile, sorted and rounded the same way, with the algorithm's version and a hash of the
// rows it came from. Standard library only.
package profile

import (
	"crypto/sha256"
	"encoding/hex"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// Version is the algorithm's: raised by any change of the rules of ADR-0078 (features,
// weights, prior, thresholds, rounding), of ADR-0083 (the order) or of ADR-0085 (the cast).
const Version = 3

const (
	prior        = 5.0 // α: the rows the base rate is worth, pulling a feature's rate toward it
	minListed    = 3   // a feature is listed with this many rows or more
	minRows      = 20  // a media type says nothing with fewer rows…
	minFavorites = 5   // …or fewer favourites
	evidenceMax  = 5   // ids given as a feature's evidence
	decimals     = 1e4 // figures rounded to 4 decimals
)

// Feature columns, in this order, with their weights for a row's score (ADR-0078, 3; the
// weights are used by the ranking, the next step). decade is worked out from release_date; a
// column a media type has not is left out, and so are those it is not read for (except).
type featureColumn struct {
	Name   string
	Weight float64
	Except []string // media types it is not read for
}

var featureColumns = []featureColumn{
	{"genre", 1.0, nil},
	{"creator", 1.0, nil},
	{"tags", 0.75, nil},
	// a game's cast are its voices, which no one chooses a game by (ADR-0085)
	{"actors", 0.5, []string{"video_game"}},
	{"decade", 0.5, nil},
	{"platform", 0.5, nil},
	{"publisher", 0.5, nil},
	{"countries", 0.25, nil},
}

// billed is the column whose values weigh by their place (ADR-0085): the cast, in billing order,
// the first 1, the second 1/2, the third 1/3…, so that a lead counts whole and those who go
// with the films they are in count little.
const billed = "actors"

// placeWeight is how much a value counts in a row, by its place among the row's values of its
// column (0 the first).
func placeWeight(column string, place int) float64 {
	if column == billed {
		return 1 / float64(place+1)
	}
	return 1
}

// Input is a media type's rows, with its columns (its file's header).
type Input struct {
	Media   string
	Columns []string
	Rows    []map[string]string
}

// Profile is the taste profile of the whole collection.
type Profile struct {
	Version int          `json:"version" description:"the algorithm's version (ADR-0078)"`
	Data    string       `json:"data" description:"SHA-256 of the rows it was worked from, in a fixed form"`
	Media   []MediaTaste `json:"media" description:"one per media type, in the schema's order"`
}

// MediaTaste is a media type's profile.
type MediaTaste struct {
	Media     string    `json:"media"`
	Rows      int       `json:"rows" description:"N: the rows of its collection"`
	Favorites int       `json:"favorites" description:"F: those that are favourites"`
	BaseRate  float64   `json:"base_rate" description:"p = F / N"`
	Enough    bool      `json:"enough" description:"whether there are rows and favourites enough to say anything"`
	Features  []Feature `json:"features" description:"listed features (wn ≥ 3), by favourites above the average, the most first (ADR-0083); none when not enough"`
}

// Feature is one value of a feature column, and how it goes with the favourites.
type Feature struct {
	Column   string   `json:"column"`
	Value    string   `json:"value" description:"as most of its rows write it"`
	Rows     int      `json:"n" description:"rows with it"`
	Favorite int      `json:"f" description:"of them, favourites"`
	Weighted float64  `json:"wn" description:"its rows weighed by billing (the cast, ADR-0085), n for the other columns; the figures below are worked out of wn and wf"`
	WFavs    float64  `json:"wf" description:"its favourites weighed the same"`
	Rate     float64  `json:"rate" description:"its favourite rate, smoothed toward the base rate"`
	Affinity float64  `json:"affinity" description:"log-odds of its rate above the base rate's: 0 the average, positive liked more often"`
	Lift     float64  `json:"lift" description:"rate / base rate - 1"`
	Excess   float64  `json:"excess" description:"favourites above what the base rate predicts for its rows, f - n·p: how much of the owner's favourites it accounts for (ADR-0083)"`
	Evidence []string `json:"evidence" description:"up to five ids, favourites first"`
}

var yearRe = regexp.MustCompile(`^(\d{4})`)

// decadeOf is the decade of a release date (1994 → 1990s); empty without a year.
func decadeOf(date string) string {
	m := yearRe.FindStringSubmatch(strings.TrimSpace(date))
	if m == nil {
		return ""
	}
	y, _ := strconv.Atoi(m[1])
	return strconv.Itoa(y/10*10) + "s"
}

// valuesOf are a row's values of a feature column: a list cell split at |, trimmed, blanks
// dropped; decade from release_date.
func valuesOf(row map[string]string, column string) []string {
	if column == "decade" {
		if d := decadeOf(row["release_date"]); d != "" {
			return []string{d}
		}
		return nil
	}
	var out []string
	for _, v := range strings.Split(row[column], "|") {
		if v = strings.TrimSpace(v); v != "" {
			out = append(out, v)
		}
	}
	return out
}

// key groups a value: trimmed and case-folded.
func key(v string) string { return strings.ToLower(strings.TrimSpace(v)) }

// columnsOf are the feature columns a media type has, in their order.
func columnsOf(media string, header []string) []string {
	has := map[string]bool{}
	for _, h := range header {
		has[h] = true
	}
	var out []string
	for _, c := range featureColumns {
		if slices.Contains(c.Except, media) {
			continue
		}
		if (c.Name == "decade" && has["release_date"]) || has[c.Name] {
			out = append(out, c.Name)
		}
	}
	return out
}

func round(x float64) float64 {
	r := math.Round(x*decimals) / decimals
	if r == 0 {
		return 0 // never -0
	}
	return r
}

func logit(p float64) float64 { return math.Log(p / (1 - p)) }

// smoothed is a feature's rate, pulled toward the base rate by the prior (ADR-0078, 6).
func smoothed(f, n, p float64) float64 { return (f + prior*p) / (n + prior) }

// excess is how many more favourites a feature has than the base rate predicts for its rows
// (ADR-0083): it grows with how much of it there is and how much more it is liked, so that a
// genre of 150 rows outranks an actor of 5 films of one saga.
func excess(f, n, p float64) float64 { return f - n*p }

// affinity is a rate's log-odds above the base rate's (ADR-0078, 7).
func affinity(rate, p float64) float64 { return logit(rate) - logit(p) }

// byID are rows sorted by id, so that the order they come in changes nothing.
func byID(rows []map[string]string) []map[string]string {
	out := append([]map[string]string(nil), rows...)
	sort.SliceStable(out, func(i, j int) bool { return out[i]["id"] < out[j]["id"] })
	return out
}

// Compute works the profile out of each media type's rows (ADR-0078).
func Compute(inputs []Input) Profile {
	h := sha256.New()
	out := Profile{Version: Version, Media: []MediaTaste{}}
	for _, in := range inputs {
		rows := byID(in.Rows)
		cols := columnsOf(in.Media, in.Columns)
		hashRows(h, in.Media, cols, rows)
		out.Media = append(out.Media, media(in.Media, cols, rows))
	}
	out.Data = hex.EncodeToString(h.Sum(nil))
	return out
}

// hashRows writes a media type's rows, in a fixed form, to the data hash: its name, then per
// row its id, whether a favourite and its feature values, column by column.
func hashRows(h interface{ Write([]byte) (int, error) }, media string, cols []string, rows []map[string]string) {
	_, _ = h.Write([]byte("\x1dmedia\x1f" + media))
	for _, r := range rows {
		parts := []string{r["id"], strconv.FormatBool(r["favorite"] == "true")}
		for _, c := range cols {
			parts = append(parts, c+"="+strings.Join(valuesOf(r, c), "|"))
		}
		_, _ = h.Write([]byte("\x1e" + strings.Join(parts, "\x1f")))
	}
}

type tally struct {
	column    string
	forms     map[string]int // the value as written → rows
	firstForm []string       // forms in the order first met, to break ties
	ids       []string
	favs      []string
	wn, wf    float64 // rows and favourites weighed by place (placeWeight)
}

func media(name string, cols []string, rows []map[string]string) MediaTaste {
	n, f := len(rows), 0
	for _, r := range rows {
		if r["favorite"] == "true" {
			f++
		}
	}
	mt := MediaTaste{Media: name, Rows: n, Favorites: f, Features: []Feature{}}
	if n > 0 {
		mt.BaseRate = round(float64(f) / float64(n))
	}
	mt.Enough = n >= minRows && f >= minFavorites && f < n
	if !mt.Enough {
		return mt
	}
	p := float64(f) / float64(n)
	for _, t := range tallies(cols, rows) {
		// weighed: a secondary of five films counts less than three rows, and is not listed
		if t.wn < minListed-1e-9 {
			continue
		}
		rate := smoothed(t.wf, t.wn, p)
		mt.Features = append(mt.Features, Feature{
			Column: t.column, Value: t.shown(), Rows: len(t.ids), Favorite: len(t.favs), Weighted: round(t.wn), WFavs: round(t.wf),
			Rate: round(rate), Affinity: round(affinity(rate, p)), Lift: round(rate/p - 1), Excess: round(excess(t.wf, t.wn, p)),
			Evidence: evidence(t),
		})
	}
	sort.SliceStable(mt.Features, func(i, j int) bool {
		a, b := mt.Features[i], mt.Features[j]
		switch {
		case a.Excess != b.Excess:
			return a.Excess > b.Excess
		case a.Affinity != b.Affinity:
			return a.Affinity > b.Affinity
		case a.Rows != b.Rows:
			return a.Rows > b.Rows
		case a.Column != b.Column:
			return a.Column < b.Column
		default:
			return a.Value < b.Value
		}
	})
	return mt
}

// tallies counts each feature's rows and favourites, a row counting once per feature, at the
// weight of the first place it has in the row.
func tallies(cols []string, rows []map[string]string) []*tally {
	byKey := map[string]*tally{}
	var order []string
	for _, r := range rows {
		fav := r["favorite"] == "true"
		for _, c := range cols {
			seen := map[string]bool{}
			place := 0
			for _, v := range valuesOf(r, c) {
				k := c + "\x1f" + key(v)
				if seen[k] {
					continue
				}
				seen[k] = true
				w := placeWeight(c, place)
				place++
				t := byKey[k]
				if t == nil {
					t = &tally{column: c, forms: map[string]int{}}
					byKey[k] = t
					order = append(order, k)
				}
				if t.forms[v] == 0 {
					t.firstForm = append(t.firstForm, v)
				}
				t.forms[v]++
				t.ids = append(t.ids, r["id"])
				t.wn += w
				if fav {
					t.favs = append(t.favs, r["id"])
					t.wf += w
				}
			}
		}
	}
	out := make([]*tally, 0, len(order))
	for _, k := range order {
		out = append(out, byKey[k])
	}
	return out
}

// shown is the form most rows write, ties to the first met (ADR-0078, 4).
func (t *tally) shown() string {
	best := t.firstForm[0]
	for _, v := range t.firstForm[1:] {
		if t.forms[v] > t.forms[best] {
			best = v
		}
	}
	return best
}

// evidence is up to five ids: the favourites first, then the others, each by id.
func evidence(t *tally) []string {
	fav := map[string]bool{}
	for _, id := range t.favs {
		fav[id] = true
	}
	ids := append([]string(nil), t.favs...)
	for _, id := range t.ids {
		if !fav[id] {
			ids = append(ids, id)
		}
	}
	if len(ids) > evidenceMax {
		ids = ids[:evidenceMax]
	}
	return ids
}
