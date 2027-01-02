package profile

import (
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// update rewrites the golden file: go test ./internal/profile -update
var update = flag.Bool("update", false, "rewrite testdata/profile.golden.json")

var movieHeader = []string{"id", "genre", "creator", "tags", "actors", "release_date", "countries", "formats", "favorite"}

func row(id, genre, creator, date string, fav bool) map[string]string {
	return map[string]string{"id": id, "genre": genre, "creator": creator, "release_date": date, "favorite": fmt.Sprint(fav)}
}

// movies are 20 rows, 8 favourites (p = 0.4): sci-fi 5 rows, 4 favourites; drama 5 rows, none;
// comedy the other 10, 4 favourites.
func movies() []map[string]string {
	var rows []map[string]string
	for i := 1; i <= 20; i++ {
		id := fmt.Sprintf("m%02d", i)
		switch {
		case i <= 5:
			rows = append(rows, row(id, "Sci-Fi", "", "1994-05-01", i <= 4))
		case i <= 10:
			rows = append(rows, row(id, "drama", "", "2001", false))
		default:
			rows = append(rows, row(id, "comedy", "", "", i <= 14))
		}
	}
	return rows
}

func feature(mt MediaTaste, column, value string) (Feature, bool) {
	for _, f := range mt.Features {
		if f.Column == column && f.Value == value {
			return f, true
		}
	}
	return Feature{}, false
}

func near(t *testing.T, want, got float64) {
	t.Helper()
	assert.True(t, math.Abs(want-got) < 1e-4, "want %v, got %v", want, got)
}

func TestSmoothedPullsTowardTheBaseRate(t *testing.T) {
	near(t, 0.4833, smoothed(1, 1, 0.38)) // one favourite among one: (1 + 1.9) / 6
	near(t, 0.66, smoothed(8, 10, 0.38))  // (8 + 1.9) / 15
	near(t, 0.38, smoothed(0, 0, 0.38))   // no rows: the base rate
}

func TestAffinityIsZeroAtTheBaseRate(t *testing.T) {
	near(t, 0, affinity(0.4, 0.4))
	assert.True(t, affinity(0.6, 0.4) > 0)
	assert.True(t, affinity(0.2, 0.4) < 0)
}

func TestDecadeOf(t *testing.T) {
	assert.Equal(t, "1990s", decadeOf("1994-05-01"))
	assert.Equal(t, "2000s", decadeOf("2001"))
	assert.Equal(t, "", decadeOf(""))
	assert.Equal(t, "", decadeOf("unknown"))
}

func TestComputeAMediaType(t *testing.T) {
	p := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: movies()}})
	require.Equal(t, 1, len(p.Media))
	mt := p.Media[0]
	assert.Equal(t, 20, mt.Rows)
	assert.Equal(t, 8, mt.Favorites)
	near(t, 0.4, mt.BaseRate)
	assert.True(t, mt.Enough)

	sf, ok := feature(mt, "genre", "Sci-Fi")
	require.True(t, ok)
	assert.Equal(t, 5, sf.Rows)
	assert.Equal(t, 4, sf.Favorite)
	near(t, 0.6, sf.Rate) // (4 + 2) / 10
	near(t, math.Log(0.6/0.4)-math.Log(0.4/0.6), sf.Affinity)
	near(t, 0.5, sf.Lift)
	near(t, 2, sf.Excess) // 4 - 5 × 0.4
	assert.DeepEqual(t, []string{"m01", "m02", "m03", "m04", "m05"}, sf.Evidence)

	dr, ok := feature(mt, "genre", "drama")
	require.True(t, ok)
	near(t, 0.2, dr.Rate) // (0 + 2) / 10
	assert.True(t, dr.Affinity < 0)

	// 1990s has the same five rows as Sci-Fi: a tie, broken by column name
	assert.Equal(t, "decade", mt.Features[0].Column, "the most favourites above the average first")
	assert.Equal(t, "1990s", mt.Features[0].Value)
	assert.Equal(t, "Sci-Fi", mt.Features[1].Value)
	last := mt.Features[len(mt.Features)-1]
	assert.Equal(t, "drama", last.Value, "the least liked last")
}

// TestMuchLikedOutranksFewPerfect: a genre of many rows liked more than the average comes before
// an actor of a few rows all favourites (ADR-0083): 40 of 60 above 0.4 is 16 favourites more,
// 5 of 5 is 3.
func TestMuchLikedOutranksFewPerfect(t *testing.T) {
	var rows []map[string]string
	for i := 1; i <= 100; i++ {
		r := row(fmt.Sprintf("m%03d", i), "drama", "", "", false)
		switch {
		case i <= 60:
			r["genre"] = "sci-fi"
			r["favorite"] = fmt.Sprint(i <= 40)
		}
		if i >= 96 {
			r["actors"] = "Saga Actor"
			r["favorite"] = "true"
		}
		rows = append(rows, r)
	}
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	sf, _ := feature(mt, "genre", "sci-fi")
	sa, _ := feature(mt, "actors", "Saga Actor")
	require.True(t, sa.Affinity > sf.Affinity, "the actor has the higher rate")
	assert.Equal(t, "sci-fi", mt.Features[0].Value, "but the genre accounts for more favourites")
	assert.True(t, sf.Excess > sa.Excess)
}

func TestDecadeIsAFeature(t *testing.T) {
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: movies()}}).Media[0]
	d, ok := feature(mt, "decade", "1990s")
	require.True(t, ok)
	assert.Equal(t, 5, d.Rows)
	_, ok = feature(mt, "decade", "")
	assert.False(t, ok, "rows without a date give no decade")
}

func TestValuesGroupByCaseAndShowTheCommonestForm(t *testing.T) {
	rows := movies()
	rows[0]["genre"] = "sci-fi" // 1 of 5 lower case
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	f, ok := feature(mt, "genre", "Sci-Fi")
	require.True(t, ok)
	assert.Equal(t, 5, f.Rows)
	_, ok = feature(mt, "genre", "sci-fi")
	assert.False(t, ok)
}

func TestListValuesCountOncePerRow(t *testing.T) {
	rows := movies()
	for _, r := range rows[:4] {
		r["actors"] = "Ann | Bob|ann"
	}
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	ann, ok := feature(mt, "actors", "Ann")
	require.True(t, ok)
	assert.Equal(t, 4, ann.Rows)
	near(t, 4, ann.Weighted) // "ann" again is Ann, at her first place
	_, ok = feature(mt, "actors", "Bob")
	assert.False(t, ok, "second billed in four films weighs 2: below three rows")
}

// TestTheCastWeighsByBilling: the lead counts whole, the second 1/2, the third 1/3 (ADR-0085);
// a secondary of a saga all favourites stays below its lead.
func TestTheCastWeighsByBilling(t *testing.T) {
	rows := movies()
	for _, r := range rows[:12] {
		r["actors"] = "Lead|Second|Third"
	}
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	lead, _ := feature(mt, "actors", "Lead")
	second, _ := feature(mt, "actors", "Second")
	third, _ := feature(mt, "actors", "Third")
	assert.Equal(t, 12, second.Rows, "the rows are the rows")
	near(t, 12, lead.Weighted)
	near(t, 6, second.Weighted)
	near(t, 4, third.Weighted)
	// m01–m04 and m11–m12 of the twelve are favourites: 6
	near(t, 3, second.WFavs)
	near(t, lead.Excess/2, second.Excess)
	near(t, 4-5*0.4, func() float64 { sf, _ := feature(mt, "genre", "Sci-Fi"); return sf.Excess }())
	assert.True(t, lead.Excess > second.Excess && second.Excess > third.Excess)
}

// TestNoActorsForGames: a game's cast are its voices (ADR-0085).
func TestNoActorsForGames(t *testing.T) {
	rows := movies()
	for _, r := range rows {
		r["actors"] = "Voice"
	}
	mt := Compute([]Input{{Media: "video_game", Columns: movieHeader, Rows: rows}}).Media[0]
	for _, f := range mt.Features {
		assert.True(t, f.Column != "actors")
	}
	assert.True(t, len(Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0].Features) > len(mt.Features))
}

func TestFeaturesBelowThreeRowsAreNotListed(t *testing.T) {
	rows := movies()
	rows[0]["creator"] = "Solo"
	rows[1]["creator"] = "Solo"
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	_, ok := feature(mt, "creator", "Solo")
	assert.False(t, ok)
}

func TestOnlyFeatureColumnsCount(t *testing.T) {
	rows := movies()
	for _, r := range rows {
		r["formats"] = "dvd"
	}
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	for _, f := range mt.Features {
		assert.True(t, f.Column != "formats", "formats says what a copy is")
	}
}

func TestAColumnTheMediaTypeHasNotIsLeftOut(t *testing.T) {
	rows := movies()
	for _, r := range rows {
		r["platform"] = "PC" // not in the header
	}
	mt := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}}).Media[0]
	for _, f := range mt.Features {
		assert.True(t, f.Column != "platform")
	}
}

func TestNotEnough(t *testing.T) {
	few := movies()[:19]
	mt := Compute([]Input{{Media: "book", Columns: movieHeader, Rows: few}}).Media[0]
	assert.False(t, mt.Enough, "19 rows")
	assert.Equal(t, 0, len(mt.Features))

	var none []map[string]string
	for _, r := range movies() {
		r["favorite"] = "false"
		none = append(none, r)
	}
	none[0]["favorite"] = "true"
	assert.False(t, Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: none}}).Media[0].Enough, "1 favourite")

	var all []map[string]string
	for _, r := range movies() {
		r["favorite"] = "true"
		all = append(all, r)
	}
	assert.False(t, Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: all}}).Media[0].Enough, "every row a favourite")

	empty := Compute([]Input{{Media: "series", Columns: movieHeader}}).Media[0]
	assert.Equal(t, 0, empty.Rows)
	assert.Equal(t, 0.0, empty.BaseRate)
}

func TestTheOrderOfTheRowsChangesNothing(t *testing.T) {
	a := movies()
	b := make([]map[string]string, len(a))
	for i := range a {
		b[len(a)-1-i] = a[i]
	}
	ja, _ := json.Marshal(Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: a}}))
	jb, _ := json.Marshal(Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: b}}))
	assert.Equal(t, string(ja), string(jb))
}

func TestTheDataHashFollowsTheRows(t *testing.T) {
	a := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: movies()}})
	rows := movies()
	rows[3]["favorite"] = "false"
	b := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}})
	assert.True(t, a.Data != b.Data, "a favourite changed")

	rows = movies()
	rows[3]["synopsis"] = "anything"
	rows[3]["formats"] = "blu-ray"
	c := Compute([]Input{{Media: "movie", Columns: movieHeader, Rows: rows}})
	assert.Equal(t, a.Data, c.Data, "columns the profile does not read")
	assert.Equal(t, Version, a.Version)
}

// TestGolden: the test data gives these bytes exactly.
func TestGolden(t *testing.T) {
	rows := movies()
	rows[0]["creator"] = "Ridley Scott"
	rows[1]["creator"] = "Ridley Scott"
	rows[11]["creator"] = "ridley scott"
	for _, r := range rows[:6] {
		r["countries"] = "US|UK"
		r["tags"] = "space"
	}
	games := []map[string]string{}
	for i := 1; i <= 24; i++ {
		platform := "PC"
		if i%3 == 0 {
			platform = "PlayStation 2|PC"
		}
		games = append(games, map[string]string{
			"id": fmt.Sprintf("g%02d", i), "genre": []string{"rpg", "shooter"}[i%2],
			"platform": platform, "release_date": fmt.Sprintf("%d", 1995+i), "favorite": fmt.Sprint(i%4 == 0 || i%2 == 1 && i < 8),
		})
	}
	p := Compute([]Input{
		{Media: "movie", Columns: movieHeader, Rows: rows},
		{Media: "video_game", Columns: []string{"id", "genre", "platform", "release_date", "favorite"}, Rows: games},
		{Media: "book", Columns: []string{"id", "genre", "publisher", "favorite"}, Rows: games[:3]},
	})
	got, err := json.MarshalIndent(p, "", "  ")
	require.Nil(t, err)
	path := filepath.Join("testdata", "profile.golden.json")
	if *update {
		require.Nil(t, os.WriteFile(path, append(got, '\n'), 0o644))
	}
	want, err := os.ReadFile(path)
	require.Nil(t, err)
	assert.Equal(t, string(want), string(got)+"\n")
}
