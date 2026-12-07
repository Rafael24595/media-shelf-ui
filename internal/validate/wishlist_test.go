package validate

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func wish(fields map[string]string) map[string]string {
	w := map[string]string{"id": "WSH-0001", "status": "wanted", "priority": "normal", "media_type": "movie",
		"original_title": "Dune: Part Two", "created": "2026-12-07"}
	for k, v := range fields {
		w[k] = v
	}
	return w
}

func wishIssues(t *testing.T, w map[string]string, ids map[string]string) []string {
	t.Helper()
	var out []string
	for _, i := range CheckWish(loadSchema(t), w, ids, "wishlist.csv", 2) {
		out = append(out, i.Severity+" "+i.Message)
	}
	return out
}

func TestCheckWishAcceptsAWantedWish(t *testing.T) {
	assert.Empty(t, wishIssues(t, wish(nil), nil))
	assert.Empty(t, wishIssues(t, wish(map[string]string{
		"creator": "Denis Villeneuve", "release_date": "2024", "formats": "4K UHD|Blu-ray", "edition": "Steelbook",
		"links": "https://www.example.com/dune|http://shop.example.org/p?id=1%7C2", "priority": "high",
	}), nil))
	assert.Empty(t, wishIssues(t, wish(map[string]string{"media_type": "video_game", "formats": "Physical", "platform": "PS5|PC"}), nil))
}

func TestCheckWishRequiredFieldsAndVocabularies(t *testing.T) {
	got := wishIssues(t, wish(map[string]string{"id": "WSH-1", "status": "bought", "priority": "urgent",
		"media_type": "comic", "original_title": "", "created": "07/12/2026"}), nil)
	assert.DeepEqual(t, []string{
		"error original_title: required field is empty",
		"error id: 'WSH-1' must be WSH-NNNN",
		"error status: 'bought' not in ['acquired', 'discarded', 'wanted']",
		"error priority: 'urgent' not in ['high', 'low', 'normal']",
		"error media_type: 'comic' not in ['book', 'movie', 'series', 'technical_book', 'video_game']",
		"error created: '07/12/2026' is not a valid YYYY-MM-DD date",
	}, got)
}

func TestCheckWishFormatsAndPlatformsFollowTheMediaType(t *testing.T) {
	assert.DeepEqual(t, []string{
		"error formats: 'Physical' is not a format of movie ['4K UHD', 'Blu-ray', 'DVD', 'Digital', 'VHS']",
		"error platform: only for video games",
	}, wishIssues(t, wish(map[string]string{"formats": "Physical", "platform": "PS5"}), nil))
	assert.DeepEqual(t, []string{
		"error platform: 'Dreamcast 2' not in the platform vocabulary (see docs/csv-schema.md)",
	}, wishIssues(t, wish(map[string]string{"media_type": "video_game", "platform": "Dreamcast 2"}), nil))
}

func TestCheckWishLinks(t *testing.T) {
	for _, bad := range []string{"www.example.com/dune", "ftp://example.com/x", "https://", "https://example.com/a b", "/relative"} {
		got := wishIssues(t, wish(map[string]string{"links": bad}), nil)
		assert.DeepEqual(t, []string{"error links: '" + bad + "' is not an absolute http:// or https:// URL"}, got, bad)
	}
	assert.DeepEqual(t, []string{
		"error links: empty item or spaces around '|' in 'https://a.example| https://b.example'",
		"error links: ' https://b.example' is not an absolute http:// or https:// URL",
	},
		wishIssues(t, wish(map[string]string{"links": "https://a.example| https://b.example"}), nil))
}

func TestCheckWishStatusRules(t *testing.T) {
	ids := map[string]string{"MOV-0003": "movie", "GAM-0001": "video_game"}
	cases := []struct {
		name   string
		fields map[string]string
		want   []string
	}{
		{"acquired", map[string]string{"status": "acquired", "closed": "2026-12-08", "acquired_id": "MOV-0003"}, nil},
		{"discarded", map[string]string{"status": "discarded", "closed": "2026-12-08"}, nil},
		{"wanted with a date", map[string]string{"closed": "2026-12-08"},
			[]string{"error closed: must be empty while the wish is wanted"}},
		{"closed without a date", map[string]string{"status": "discarded"},
			[]string{"error closed: required when status is not 'wanted'"}},
		{"acquired without an id", map[string]string{"status": "acquired", "closed": "2026-12-08"},
			[]string{"error acquired_id: required when status is 'acquired'"}},
		{"an id on a discarded wish", map[string]string{"status": "discarded", "closed": "2026-12-08", "acquired_id": "MOV-0003"},
			[]string{"error acquired_id: only for an acquired wish"}},
		{"an id that does not exist", map[string]string{"status": "acquired", "closed": "2026-12-08", "acquired_id": "MOV-0999"},
			[]string{"error acquired_id: 'MOV-0999' does not exist in the data files"}},
		{"an id of another media type", map[string]string{"status": "acquired", "closed": "2026-12-08", "acquired_id": "GAM-0001"},
			[]string{"error acquired_id: 'GAM-0001' is not a movie (it is in video_games.csv)"}},
	}
	for _, c := range cases {
		assert.DeepEqual(t, c.want, wishIssues(t, wish(c.fields), ids), c.name)
	}
	assert.Empty(t, wishIssues(t, wish(map[string]string{"status": "acquired", "closed": "2026-12-08", "acquired_id": "MOV-0999"}), nil),
		"without the data ids the reference is not checked")
}

func TestWishlistDuplicatesAreWarnings(t *testing.T) {
	s := loadSchema(t)
	dir := t.TempDir()
	require.Nil(t, os.CopyFS(dir, os.DirFS(filepath.Join("..", "..", "testdata", "project", "data"))))
	f, err := os.OpenFile(filepath.Join(dir, "wishlist.csv"), os.O_APPEND|os.O_WRONLY, 0)
	require.Nil(t, err)
	_, err = f.WriteString(strings.Join([]string{
		"WSH-0005,wanted,low,movie,forrest gump ,,,,,,,,2026-12-05,,",
		"WSH-0006,wanted,normal,movie,FORREST GUMP,,,,,,,,2026-12-05,,",
		"WSH-0007,wanted,normal,video_game,Dune: Part Two,,,,,,,,2026-12-05,,",
		"WSH-0008,wanted,normal,movie,Dune: part two,,,,,,,,2026-12-05,,",
		"WSH-0009,discarded,normal,movie,Elden Ring,,,,,,,,2026-12-05,2026-12-06,",
	}, "\n") + "\n")
	require.Nil(t, err)
	require.Nil(t, f.Close())

	rep := Dir(s, dir)

	var got []string
	for _, w := range rep.Warnings {
		got = append(got, w.String())
	}
	assert.DeepEqual(t, []string{
		"wishlist.csv:6: original_title: already owned as MOV-0003; close the wish if it was bought",
		"wishlist.csv:7: original_title: already owned as MOV-0003; close the wish if it was bought",
		"wishlist.csv:7: original_title: also wanted as WSH-0005",
		"wishlist.csv:9: original_title: also wanted as WSH-0001",
	}, got)
	// "forrest gump " has a trailing space, which is an error of its own
	require.Size(t, 1, rep.Errors)
	assert.Equal(t, "original_title", rep.Errors[0].Field)

	var sum FileSummary
	for _, fs := range rep.Files {
		if fs.IsWishlist {
			sum = fs
		}
	}
	assert.Equal(t, 9, sum.Rows)
	assert.Equal(t, 6, sum.Wanted)
}

func TestUnexpectedCSVStillReported(t *testing.T) {
	s := loadSchema(t)
	dir := t.TempDir()
	require.Nil(t, os.CopyFS(dir, os.DirFS(filepath.Join("..", "..", "testdata", "project", "data"))))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "wishes.csv"), []byte("id\n"), 0o644))

	rep := Dir(s, dir)

	require.Size(t, 1, rep.Errors)
	assert.Equal(t, "wishes.csv: unexpected CSV in data/ (not part of the schema)", rep.Errors[0].String())
}

func TestOwnedMatches(t *testing.T) {
	owned := map[string][]string{TitleKey("movie", "Alien"): {"MOV-0001"}}
	got := OwnedMatches([]map[string]string{
		{"id": "WSH-0001", "status": "wanted", "media_type": "movie", "original_title": " ALIEN"},
		{"id": "WSH-0002", "status": "acquired", "media_type": "movie", "original_title": "Alien"},
		{"id": "WSH-0003", "status": "wanted", "media_type": "book", "original_title": "Alien"},
	}, owned)
	assert.DeepEqual(t, map[string][]string{"WSH-0001": {"MOV-0001"}}, got)
}
