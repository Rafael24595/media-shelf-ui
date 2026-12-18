package covers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/config"
)

// tmdbImages is where the fake TMDB says its images are: another host than the fake server,
// so the tests can tell whether TMDB's images are allowed. They are never fetched.
const tmdbImages = "https://tmdb-images.invalid/t/p"

// request is what the fake sources got.
type request struct {
	path  string
	query url.Values
	auth  string
}

// fakeSources serves the APIs of every source, and the Wikipedia and Open Library images,
// over HTTPS, and records the requests it got.
func fakeSources(t *testing.T) (Endpoints, *http.Client, *[]request) {
	t.Helper()
	var got []request
	var srv *httptest.Server
	srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") != "media-shelf-ui/test" {
			http.Error(w, "no user agent", http.StatusForbidden)
			return
		}
		got = append(got, request{r.URL.Path, r.URL.Query(), r.Header.Get("Authorization")})
		base := srv.URL
		switch {
		case r.URL.Path == "/w/api.php":
			search := r.URL.Query().Get("gsrsearch")
			if strings.Contains(search, "Nothing") {
				_, _ = w.Write([]byte(`{"batchcomplete":true}`))
				return
			}
			_, _ = w.Write([]byte(`{"query":{"pages":[
			  {"title":"Blade Runner 2049","index":2,"fullurl":"https://en.wikipedia.org/wiki/Blade_Runner_2049",
			   "original":{"source":"` + base + `/img/2049.jpg","width":2000,"height":2963},
			   "thumbnail":{"source":"` + base + `/img/thumb/a/ab/2049.jpg/648px-2049.jpg","width":648,"height":960}},
			  {"title":"Blade Runner","index":1,"fullurl":"https://en.wikipedia.org/wiki/Blade_Runner",
			   "original":{"source":"` + base + `/img/br.png","width":330,"height":495},
			   "thumbnail":{"source":"` + base + `/img/br-400.png","width":266,"height":400}},
			  {"title":"Logo","index":3,"original":{"source":"` + base + `/img/logo.svg","width":500,"height":500}},
			  {"title":"Tiny","index":4,"original":{"source":"` + base + `/img/tiny.jpg","width":50,"height":50}},
			  {"title":"Elsewhere","index":5,"original":{"source":"https://example.org/x.jpg","width":500,"height":500}},
			  {"title":"No image","index":6}
			]}}`))
		case r.URL.Path == "/search.json":
			_, _ = w.Write([]byte(`{"docs":[
			  {"key":"/works/OL1W","title":"Dune","author_name":["Frank Herbert"],"cover_i":11,"first_publish_year":1965},
			  {"key":"/works/OL2W","title":"Dune","author_name":["Frank Herbert"],"cover_i":11},
			  {"key":"/works/OL3W","title":"Dune Messiah"},
			  {"key":"/works/OL4W","title":"Dune (abridged)","cover_i":12}
			]}`))
		case r.URL.Path == "/b/id/11-L.jpg":
			http.Redirect(w, r, "/archive/11.jpg", http.StatusFound)
		case strings.HasPrefix(r.URL.Path, "/archive/"):
			_, _ = w.Write([]byte("GIF89a..."))
		case r.URL.Path == "/3/search/movie" || r.URL.Path == "/3/search/tv":
			if r.URL.Query().Get("api_key") == "bad" {
				http.Error(w, `{"status_message":"Invalid API key"}`, http.StatusUnauthorized)
				return
			}
			if r.URL.Query().Get("query") == "Nothing Here" {
				_, _ = w.Write([]byte(`{"results":[]}`))
				return
			}
			_, _ = w.Write([]byte(`{"results":[
			  {"id":78,"original_title":"Blade Runner","title":"Blade Runner","release_date":"1982-06-25"},
			  {"id":335984,"original_title":"Blade Runner 2049","release_date":"2017-10-04"}]}`))
		case r.URL.Path == "/3/movie/78/images":
			var posters []string
			for i := range 14 { // more than maxPosters
				posters = append(posters, `{"file_path":"/de`+string(rune('a'+i))+`.jpg","iso_639_1":"de","vote_average":9,"vote_count":10,"width":1000,"height":1500}`)
			}
			_, _ = w.Write([]byte(`{"backdrops":[{"file_path":"/backdrop.jpg"}],"posters":[
			  {"file_path":"/en-low.jpg","iso_639_1":"en","vote_average":5.1,"vote_count":3,"width":1000,"height":1500},
			  {"file_path":"/es-low.jpg","iso_639_1":"es","vote_average":5.0,"vote_count":2,"width":1000,"height":1500},
			  {"file_path":"/none.jpg","iso_639_1":null,"vote_average":5.5,"vote_count":4,"width":2000,"height":3000},
			  {"file_path":"/es-high.jpg","iso_639_1":"es","vote_average":5.4,"vote_count":8,"width":1400,"height":2100},
			  {"file_path":"","iso_639_1":"es","vote_average":10},
			  ` + strings.Join(posters, ",") + `]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	e := Endpoints{
		Wikipedia: srv.URL + "/w/api.php", WikipediaImages: srv.URL,
		OpenLibrary: srv.URL + "/search.json", OpenLibraryCovers: srv.URL,
		TMDB: srv.URL + "/3", TMDBImages: tmdbImages, TMDBSite: "https://www.themoviedb.org",
	}
	return e, srv.Client(), &got
}

// env is a fake environment.
func env(vars map[string]string) func(string) string {
	return func(k string) string { return vars[k] }
}

// finder builds a finder of the fake sources from a JSON configuration ("" = none).
func finder(t *testing.T, conf string, vars map[string]string) (*Finder, []string, *[]request) {
	t.Helper()
	e, client, got := fakeSources(t)
	var c *config.Covers
	if conf != "" {
		c = &config.Covers{}
		require.Nil(t, json.Unmarshal([]byte(conf), c))
	}
	f, warnings, err := NewWith("media-shelf-ui/test", c, env(vars), e, client)
	require.Nil(t, err)
	return f, warnings, got
}

// keyless asks the sources that need no key for every media type.
const keyless = `{"order":{"movie":["wikipedia"],"series":["wikipedia"],"video_game":["wikipedia"],"book":["openlibrary"],"technical_book":["openlibrary"]}}`

func TestNothingConfiguredMeansNoLookup(t *testing.T) {
	for _, conf := range []string{"", `{}`, `{"order":{"movie":[]}}`} {
		f, warnings, _ := finder(t, conf, nil)
		assert.Size(t, 0, warnings)
		assert.False(t, f.Configured(), conf)
		for _, media := range []string{"movie", "series", "video_game", "book", "technical_book"} {
			assert.Size(t, 0, f.Sources(media), conf+" "+media)
		}
		groups, err := f.Find(context.Background(), "movie", map[string]string{"original_title": "X"})
		require.Nil(t, err)
		assert.Size(t, 0, groups, "nothing is asked")
		assert.False(t, f.allowedImage("https://upload.wikimedia.org/a.jpg"), "no image host either")
	}

	f, _, _ := finder(t, keyless, nil)
	assert.True(t, f.Configured())
	assert.DeepEqual(t, []string{"Wikipedia"}, f.Sources("movie"))
	assert.DeepEqual(t, []string{"Open Library"}, f.Sources("book"))
	assert.DeepEqual(t, []string{"Open Library"}, f.Sources("technical_book"), "technical books are looked up as books (ADR-0018 in media-shelf)")
	assert.False(t, f.allowedImage(tmdbImages+"/original/x.jpg"), "a source not in use adds no image host")
}

func TestMoviesComeFromWikipediaInSearchOrder(t *testing.T) {
	f, _, got := finder(t, keyless, nil)
	groups, err := f.Find(context.Background(), "movie", map[string]string{"original_title": "Blade Runner", "edition_title": "Blade Runner", "release_date": "1982-06-25"})
	require.Nil(t, err)
	require.Size(t, 1, groups)
	assert.Equal(t, "Wikipedia", groups[0].Source)
	found := groups[0].Candidates
	require.Size(t, 2, found, "SVG, tiny, foreign and missing images are left out")
	assert.Equal(t, "Blade Runner", found[0].Title, "rank 1 first")
	assert.Equal(t, "", found[0].Thumb, "an image no wider than a preview is previewed itself")
	assert.Equal(t, "Wikipedia", found[0].Source)
	assert.Equal(t, "Blade Runner 2049", found[1].Title)
	assert.True(t, strings.HasSuffix(found[1].Thumb, "/img/thumb/a/ab/2049.jpg/330px-2049.jpg"), "a wider one by the thumbnail of a width Wikimedia keeps ready: "+found[1].Thumb)
	q := (*got)[0].query
	assert.Equal(t, "Blade Runner 1982 film", q.Get("gsrsearch"))
	assert.Equal(t, "any", q.Get("pilicense"), "posters are not free images")
	assert.Equal(t, "330", q.Get("pithumbsize"))
}

func TestPreviewOf(t *testing.T) {
	const thumb = "https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Poster.jpg/400px-Poster.jpg"
	for _, c := range []struct {
		thumb string
		width int
		want  string
	}{
		{thumb, 300, ""},
		{thumb, 330, ""},
		{thumb, 331, "https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Poster.jpg/330px-Poster.jpg"},
		{"https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/A_1px-b.png/267px-A_1px-b.png", 3000,
			"https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/A_1px-b.png/330px-A_1px-b.png"},
		{"https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg", 3000, ""},
	} {
		assert.Equal(t, c.want, previewOf(c.thumb, c.width), c.thumb)
	}
}

func TestTheEditionTitleIsTriedWhenTheOriginalFindsNothing(t *testing.T) {
	f, _, got := finder(t, keyless, nil)
	groups, err := f.Find(context.Background(), "video_game", map[string]string{"original_title": "Nothing Here", "edition_title": "Blade Runner", "release_date": "1997"})
	require.Nil(t, err)
	assert.Equal(t, 2, len(groups[0].Candidates))
	assert.Equal(t, "Blade Runner 1997 video game", (*got)[1].query.Get("gsrsearch"))
}

func TestBooksComeFromOpenLibrary(t *testing.T) {
	f, _, got := finder(t, keyless, nil)
	groups, err := f.Find(context.Background(), "book", map[string]string{"original_title": "Dune", "creator": "Frank Herbert|Someone", "isbn": ""})
	require.Nil(t, err)
	found := groups[0].Candidates
	require.Size(t, 2, found, "one per cover; books without a cover are left out")
	assert.Equal(t, "Dune — Frank Herbert (1965)", found[0].Title)
	assert.True(t, strings.HasSuffix(found[0].URL, "/b/id/11-L.jpg"))
	assert.True(t, strings.HasSuffix(found[0].Thumb, "/b/id/11-M.jpg"))
	assert.Equal(t, "https://openlibrary.org/works/OL1W", found[0].Page)
	assert.Equal(t, "Dune", (*got)[0].query.Get("title"))
	assert.Equal(t, "Frank Herbert", (*got)[0].query.Get("author"))

	_, err = f.Find(context.Background(), "book", map[string]string{"original_title": "Dune", "isbn": "9780441013593"})
	require.Nil(t, err)
	assert.Equal(t, "isbn:9780441013593", (*got)[1].query.Get("q"), "the ISBN when there is one")
}

const tmdbFirst = `{"order":{"movie":["tmdb","wikipedia"]},"sources":{"tmdb":{"api_key_env":"TMDB_KEY","language":"es"}}}`

func TestSourcesAreGroupedInTheConfiguredOrder(t *testing.T) {
	f, warnings, got := finder(t, tmdbFirst, map[string]string{"TMDB_KEY": "k3y"})
	assert.Size(t, 0, warnings)
	assert.DeepEqual(t, []string{"TMDB", "Wikipedia"}, f.Sources("movie"))
	assert.Size(t, 0, f.Sources("series"), "media types not in order have no lookup")

	groups, err := f.Find(context.Background(), "movie", map[string]string{"original_title": "Blade Runner", "edition_title": "Blade Runner", "release_date": "1982-06-25"})
	require.Nil(t, err)
	require.Size(t, 2, groups)
	assert.Equal(t, "TMDB", groups[0].Source)
	assert.Equal(t, "Wikipedia", groups[1].Source)
	assert.Size(t, 2, groups[1].Candidates)
	assert.Equal(t, "", groups[1].Notice)
	assert.True(t, strings.Contains(groups[0].Notice, "TMDB"), "TMDB asks to be credited")

	tm := groups[0].Candidates
	require.Size(t, maxPosters, tm, "capped; posters without a file are left out")
	var order []string
	for _, c := range tm[:5] {
		order = append(order, c.Language+" "+strings.TrimPrefix(c.URL, tmdbImages+"/original"))
	}
	assert.DeepEqual(t, []string{"es /es-high.jpg", "es /es-low.jpg", " /none.jpg", "de /dea.jpg", "de /deb.jpg"}, order,
		"the configured language, then no text, then the rest; most voted first in each")
	c := tm[0]
	assert.Equal(t, tmdbImages+"/w342/es-high.jpg", c.Thumb)
	assert.Equal(t, "Blade Runner (1982)", c.Title)
	assert.Equal(t, "https://www.themoviedb.org/movie/78", c.Page)
	assert.Equal(t, "TMDB", c.Source)
	assert.Equal(t, 1400, c.Width)
	assert.True(t, f.allowedImage(c.URL), "TMDB's images may be fetched once it is in use")

	var search request
	for _, r := range *got {
		if r.path == "/3/search/movie" {
			search = r
		}
	}
	assert.Equal(t, "Blade Runner", search.query.Get("query"))
	assert.Equal(t, "1982", search.query.Get("year"))
	assert.Equal(t, "k3y", search.query.Get("api_key"), "an API key goes in the query")
	assert.Equal(t, "", search.auth)
}

func TestTMDBSeriesAndReadAccessTokens(t *testing.T) {
	token := "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJ4In0.c2ln"
	f, _, got := finder(t, `{"order":{"series":["tmdb"]},"sources":{"tmdb":{"api_key_env":"TMDB_KEY"}}}`, map[string]string{"TMDB_KEY": token})
	groups, err := f.Find(context.Background(), "series", map[string]string{"original_title": "Nothing Here", "edition_title": "Algo", "release_date": "2010"})
	require.Size(t, 1, groups)
	require.NotNil(t, err, "the fake has no images for the series: its only source failed")
	assert.True(t, strings.Contains(groups[0].Error, "404"), groups[0].Error)
	r := (*got)[0]
	assert.Equal(t, "/3/search/tv", r.path)
	assert.Equal(t, "2010", r.query.Get("first_air_date_year"))
	assert.Equal(t, "Bearer "+token, r.auth, "a read access token goes in the header")
	assert.Equal(t, "", r.query.Get("api_key"))
	assert.Equal(t, "Algo", (*got)[1].query.Get("query"), "then the edition title")
	assert.Equal(t, "/3/tv/78/images", (*got)[2].path)
}

func TestAFailingSourceDoesNotHideTheOthers(t *testing.T) {
	f, _, _ := finder(t, tmdbFirst, map[string]string{"TMDB_KEY": "bad"})
	groups, err := f.Find(context.Background(), "movie", map[string]string{"original_title": "Blade Runner", "release_date": "1982"})
	require.Nil(t, err, "one source answered")
	require.Size(t, 2, groups)
	assert.True(t, strings.Contains(groups[0].Error, "401"), groups[0].Error)
	assert.Size(t, 0, groups[0].Candidates)
	assert.Size(t, 2, groups[1].Candidates)
}

func TestEverySourceFailing(t *testing.T) {
	e := Endpoints{Wikipedia: "https://127.0.0.1:1/w/api.php", TMDB: "https://127.0.0.1:1/3"}
	c := &config.Covers{}
	require.Nil(t, json.Unmarshal([]byte(tmdbFirst), c))
	f, _, err := NewWith("media-shelf-ui/test", c, env(map[string]string{"TMDB_KEY": "s3cret"}), e, http.DefaultClient)
	require.Nil(t, err)
	groups, err := f.Find(context.Background(), "movie", map[string]string{"original_title": "X"})
	require.NotNil(t, err)
	assert.Size(t, 2, groups)
	assert.True(t, strings.HasPrefix(err.Error(), "TMDB: "), err.Error())
	assert.True(t, strings.Contains(err.Error(), "; Wikipedia: "), err.Error())
	assert.False(t, strings.Contains(err.Error(), "s3cret"), "the key never shows in an error: "+err.Error())
}

func TestConfiguration(t *testing.T) {
	e, client, _ := fakeSources(t)
	build := func(conf string, vars map[string]string) (*Finder, []string, error) {
		c := &config.Covers{}
		require.Nil(t, json.Unmarshal([]byte(conf), c))
		return NewWith("media-shelf-ui/test", c, env(vars), e, client)
	}
	for conf, want := range map[string]string{
		`{"order":{"movie":["tmbd"]}}`:                                                           `unknown source "tmbd"`,
		`{"order":{"comic":["wikipedia"]}}`:                                                      `unknown media type "comic" in order (known: book, movie, series, technical_book, video_game)`,
		`{"order":{"book":["tmdb"]},"sources":{"tmdb":{"api_key_env":"K"}}}`:                     "tmdb has nothing for book",
		`{"order":{"technical_book":["wikipedia"]}}`:                                             "wikipedia has nothing for technical_book",
		`{"order":{"movie":["wikipedia","wikipedia"]}}`:                                          `lists "wikipedia" twice`,
		`{"sources":{"imdb":{}}}`:                                                                `unknown source "imdb"`,
		`{"order":{"movie":["tmdb"]},"sources":{"tmdb":{"apikey_env":"K"}}}`:                     `unknown field "apikey_env"`,
		`{"order":{"movie":["tmdb"]}}`:                                                           "api_key_env is required",
		`{"order":{"movie":["tmdb"]},"sources":{"tmdb":{"api_key_env":"K","language":"es-ES"}}}`: "two-letter",
		`{"order":{"movie":["wikipedia"]},"sources":{"wikipedia":{"lang":"es"}}}`:                `unknown field "lang"`,
	} {
		_, _, err := build(conf, map[string]string{"K": "x"})
		require.NotNil(t, err, conf)
		assert.True(t, strings.Contains(err.Error(), want), conf+" -> "+err.Error())
	}

	// a source whose key is not set is left out with a warning, not an error
	f, warnings, err := build(tmdbFirst, nil)
	require.Nil(t, err)
	assert.DeepEqual(t, []string{"tmdb left out: TMDB_KEY is not set"}, warnings)
	assert.DeepEqual(t, []string{"Wikipedia"}, f.Sources("movie"))
	assert.False(t, f.allowedImage(tmdbImages+"/original/x.jpg"))

	// an empty list turns the lookup off for that media type
	f, _, err = build(`{"order":{"video_game":[]}}`, nil)
	require.Nil(t, err)
	assert.Size(t, 0, f.Sources("video_game"))
	groups, err := f.Find(context.Background(), "video_game", map[string]string{"original_title": "X"})
	require.Nil(t, err)
	assert.Size(t, 0, groups)
}

func TestFetchOnlyReachesTheSources(t *testing.T) {
	f, _, _ := finder(t, keyless, nil)
	groups, err := f.Find(context.Background(), "book", map[string]string{"original_title": "Dune"})
	require.Nil(t, err)
	found := groups[0].Candidates
	body, err := f.Fetch(context.Background(), found[0].URL)
	require.Nil(t, err, "redirects are followed")
	b, err := io.ReadAll(body)
	require.Nil(t, err)
	require.Nil(t, body.Close())
	assert.Equal(t, "GIF89a...", string(b))
	for _, bad := range []string{"https://example.org/x.jpg", "http://" + strings.TrimPrefix(found[0].URL, "https://"), strings.Replace(found[0].URL, ".jpg", ".svg", 1), "file:///etc/passwd", tmdbImages + "/original/x.jpg"} {
		_, err := f.Fetch(context.Background(), bad)
		assert.ErrorIs(t, ErrNotAllowed, err, bad)
	}
	_, err = f.Fetch(context.Background(), strings.Replace(found[0].URL, "11-L", "99-L", 1))
	assert.NotNil(t, err, "a missing image is an error")
}
