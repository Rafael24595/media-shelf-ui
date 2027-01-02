package validate

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/schema"
)

func loadSchema(t *testing.T) *schema.Schema {
	t.Helper()
	s, err := schema.Load(filepath.Join("..", "..", "testdata", "project", "schema", "schema.json"))
	require.Nil(t, err)
	return s
}

func TestFixtureIsValid(t *testing.T) {
	s := loadSchema(t)
	rep := Dir(s, filepath.Join("..", "..", "testdata", "project", "data"))
	assert.Empty(t, rep.Errors, "fixture should have no errors: %v", rep.Errors)
	assert.Empty(t, rep.Warnings, "fixture should have no warnings: %v", rep.Warnings)
}

func TestManifest(t *testing.T) {
	s := loadSchema(t)
	dir := t.TempDir()
	_, is := CheckManifest(s, dir)
	assert.Size(t, 1, is, "missing manifest must be one error")

	writeManifest(t, dir, "ADR-0001")
	v, is := CheckManifest(s, dir)
	assert.Equal(t, "ADR-0001", v)
	assert.Size(t, 1, is, "version mismatch must be reported")

	writeManifest(t, dir, s.Version)
	_, is = CheckManifest(s, dir)
	assert.Empty(t, is, "matching manifest must be clean: %v", is)
}

func TestCheckRowRules(t *testing.T) {
	s := loadSchema(t)
	row := map[string]string{
		"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD|Laser",
		"release_date": "1999-02-30", "consumed": "false", "reviewed": "false", "condition": "3",
		"missing_items": "manual|other", "rating": "8", "genre": "comedy|history", "tags": "spielberg|box-set|comedy",
	}
	var got []string
	for _, i := range CheckRow(s, "movie", row, "movies.csv", 2) {
		got = append(got, i.Severity+" "+i.Message)
	}
	want := []string{
		"error formats: 'Laser' not allowed in movies.csv ['4K UHD', 'Blu-ray', 'DVD', 'Digital', 'VHS']",
		"error release_date: '1999-02-30' is not a real date",
		"warning missing_items: 'manual' does not usually apply to movie",
		"error missing_items: 'other' requires an explanation in notes",
		"warning rating: set on an item that is not consumed",
		"error genre: 'history' is not canonical, use 'historical'",
		"error tags: 'spielberg' is not canonical, use 'steven-spielberg'",
		"error tags: 'box-set' is not allowed",
		"error tags: 'comedy' repeats a genre of the same row",
	}
	for _, w := range want {
		assert.Inside(t, w, got, "missing issue")
	}
}

func TestCountries(t *testing.T) {
	s := loadSchema(t)
	issues := func(media, countries string) []string {
		row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD",
			"consumed": "false", "reviewed": "false", "countries": countries}
		if media == "book" {
			row["id"], row["formats"] = "BOK-0001", "Paperback"
		}
		var out []string
		for _, i := range CheckRow(s, media, row, "x.csv", 2) {
			if i.Field == "countries" {
				out = append(out, i.Severity+" "+i.Message)
			}
		}
		return out
	}
	assert.Empty(t, issues("movie", ""), "empty is unknown, not an error")
	assert.Empty(t, issues("movie", "MX|ES|HK"))
	assert.Empty(t, issues("book", "GB"), "every media type has it")
	assert.DeepEqual(t, []string{
		"error countries: 'es' is not an ISO 3166-1 alpha-2 code of the countries vocabulary (see docs/csv-schema.md)",
		"error countries: 'SU' is not an ISO 3166-1 alpha-2 code of the countries vocabulary (see docs/csv-schema.md)",
		"error countries: 'Spain' is not an ISO 3166-1 alpha-2 code of the countries vocabulary (see docs/csv-schema.md)",
	}, issues("movie", "es|SU|Spain"), "capitals only; no withdrawn codes; no names")
	assert.DeepEqual(t, []string{"warning countries: duplicated items in 'US|US'"}, issues("movie", "US|US"))
}

func TestTechnicalBooksFollowTheBookRules(t *testing.T) {
	s := loadSchema(t)
	issues := func(media, isbn, pages string) []string {
		row := map[string]string{"id": "TEC-0001", "original_title": "X", "printed_title": "X", "formats": "Paperback",
			"consumed": "false", "reviewed": "false", "isbn": isbn, "pages": pages}
		var out []string
		for _, i := range CheckRow(s, media, row, "x.csv", 2) {
			out = append(out, i.Severity+" "+i.Message)
		}
		return out
	}
	assert.Empty(t, issues("technical_book", "9780132350884", "464"))
	assert.Empty(t, issues("technical_book", "0132350882", ""))
	assert.DeepEqual(t, []string{
		"error isbn: '978-0132350884' must be 10 or 13 digits (no hyphens)",
		"error pages: '0' must be a positive integer",
	}, issues("technical_book", "978-0132350884", "0"))

	row := map[string]string{"id": "TEC-0001", "original_title": "X", "printed_title": "X", "formats": "DVD",
		"consumed": "false", "reviewed": "false"}
	got := CheckRow(s, "technical_book", row, "x.csv", 2)
	require.Size(t, 1, got, "the formats are the book ones")
	assert.Equal(t, "formats", got[0].Field)
}

func TestNationalitiesAreNoLongerTags(t *testing.T) {
	s := loadSchema(t)
	row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD",
		"consumed": "false", "reviewed": "false", "tags": "spanish-cinema|french|hollywood"}
	var got []string
	for _, i := range CheckRow(s, "movie", row, "movies.csv", 2) {
		got = append(got, i.Message)
	}
	assert.DeepEqual(t, []string{"tags: 'spanish-cinema' is not allowed", "tags: 'french' is not allowed"}, got, "hollywood stays: films about it")
}

func writeManifest(t *testing.T, dir, version string) {
	t.Helper()
	body := []byte(`{"schema_version":"` + version + `"}`)
	require.Nil(t, os.WriteFile(filepath.Join(dir, "shelf.json"), body, 0o644))
}

func TestCopies(t *testing.T) {
	s := loadSchema(t)
	issues := func(formats, condition, missing string) []string {
		row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": formats,
			"consumed": "false", "reviewed": "false", "condition": condition, "missing_items": missing}
		var out []string
		for _, i := range CheckRow(s, "movie", row, "movies.csv", 2) {
			out = append(out, i.Severity+" "+i.Message)
		}
		return out
	}
	clean := []struct{ name, formats, condition, missing string }{
		{"unprefixed values apply to the edition", "DVD|Blu-ray", "3", "slipcover"},
		{"one value per copy", "DVD|Blu-ray|4K UHD", "DVD:3|Blu-ray+4K UHD:5", "Blu-ray+4K UHD:slipcover|DVD:inserts"},
		{"a format named by no prefix is a copy of its own", "DVD|Blu-ray|Digital", "DVD:3|Blu-ray:5", ""},
		{"a copy may have only missing items", "DVD|Blu-ray", "DVD:4", "Blu-ray:slipcover"},
		{"a second DVD (ADR-0025)", "DVD|Blu-ray", "DVD:3|DVD#2:5|Blu-ray:4", "DVD#2:slipcover"},
		{"a second box of a copy of two formats", "Blu-ray|4K UHD", "Blu-ray+4K UHD:5|Blu-ray+4K UHD#2:3", ""},
		{"numbered copies run from 2", "DVD", "DVD:3|DVD#2:4|DVD#3:5", ""},
	}
	for _, c := range clean {
		assert.Empty(t, issues(c.formats, c.condition, c.missing), c.name)
	}
	broken := []struct{ name, formats, condition, missing, want string }{
		{"prefixed and unprefixed mixed", "DVD|Blu-ray", "DVD:3", "slipcover",
			"error condition and missing_items: either every value names its copy (DVD:3) or none does"},
		{"a format not in the row", "DVD|Blu-ray", "DVD:3|VHS:2", "",
			"error condition: copy 'VHS' names 'VHS', which is not a format of the row"},
		{"a format in two copies", "DVD|Blu-ray|4K UHD", "Blu-ray+4K UHD:5", "Blu-ray:slipcover",
			"error missing_items: 'Blu-ray' is in copies 'Blu-ray+4K UHD' and 'Blu-ray'"},
		{"a format twice in a copy", "DVD|Blu-ray", "DVD+DVD:3", "",
			"error condition: copy 'DVD+DVD' names 'DVD' twice"},
		{"an empty prefix", "DVD|Blu-ray", ":3", "",
			"error condition: copy '' has an empty format or spaces around '+'"},
		{"two conditions for a copy", "DVD|Blu-ray", "DVD:3|DVD:4", "",
			"error condition: copy 'DVD' has more than one condition"},
		{"a condition off the scale", "DVD|Blu-ray", "DVD:7", "",
			"error condition of 'DVD': '7' must be an integer 1-5"},
		{"a condition on a digital copy", "DVD|Digital", "DVD:4|Digital:5", "",
			"error condition: set on 'Digital', a digital-only copy"},
		{"a missing item on a digital copy (media-shelf ADR-0029)", "DVD|Digital", "", "DVD:slipcover|Digital:booklet",
			"error missing_items: set on 'Digital', a digital-only copy"},
		{"a condition on a digital-only item", "Digital", "4", "",
			"error condition: set on a digital-only item"},
		{"a missing item on a digital-only item", "Digital", "", "booklet",
			"error missing_items: set on a digital-only item"},
		{"a missing item off the vocabulary", "DVD|Blu-ray", "", "Blu-ray:poster",
			"error missing_items: 'poster' not in vocabulary"},
		{"other without notes", "DVD|Blu-ray", "", "DVD:other",
			"error missing_items: 'other' requires an explanation in notes"},
		{"two unprefixed conditions", "DVD", "3|4", "",
			"error condition: '3|4' must be an integer 1-5"},
		{"a copy numbered 1", "DVD", "DVD:3|DVD#1:4", "",
			"error condition: copy 'DVD#1' has a number that is not 2 or more"},
		{"a number that is not one", "DVD", "DVD:3|DVD#b:4", "",
			"error condition: copy 'DVD#b' has a number that is not 2 or more"},
		{"a gap in the numbers", "DVD", "DVD:3|DVD#3:4", "",
			"error copies: 'DVD#3' without 'DVD#2'"},
		{"a numbered copy of a format not in the row", "DVD", "DVD:3|VHS#2:4", "",
			"error condition: copy 'VHS#2' names 'VHS', which is not a format of the row"},
		{"two conditions for a numbered copy", "DVD", "DVD:3|DVD#2:4|DVD#2:5", "",
			"error condition: copy 'DVD#2' has more than one condition"},
		{"a condition on a second digital copy", "DVD|Digital", "DVD:4|Digital#2:5", "",
			"error condition: set on 'Digital#2', a digital-only copy"},
	}
	for _, c := range broken {
		got := issues(c.formats, c.condition, c.missing)
		found := false
		for _, g := range got {
			found = found || strings.HasPrefix(g, c.want)
		}
		assert.True(t, found, "%s: want %q in %v", c.name, c.want, got)
	}
}

// TestGameCopiesByPlatform: in video games the platforms name the copies, formats say what
// each is held in, and edition_types the kind of edition of each (media-shelf ADR-0024).
func TestGameCopiesByPlatform(t *testing.T) {
	s := loadSchema(t)
	issues := func(platform, formats, condition, missing, kinds string) []string {
		row := map[string]string{"id": "GAM-0001", "original_title": "X", "printed_title": "X", "formats": formats, "platform": platform,
			"consumed": "false", "reviewed": "false", "condition": condition, "missing_items": missing, "edition_types": kinds}
		var out []string
		for _, i := range CheckRow(s, "video_game", row, "video_games.csv", 2) {
			out = append(out, i.Severity+" "+i.Message)
		}
		return out
	}
	clean := []struct{ name, platform, formats, condition, missing, kinds string }{
		{"one platform, as today", "PS3", "Physical", "4", "manual", ""},
		{"unprefixed formats for every copy", "PS3|Xbox 360", "Physical", "PS3:5|Xbox 360:3", "Xbox 360:manual", "PS3:collectors"},
		{"formats per copy", "PS3|PS4", "PS3:Physical|PS4:Digital", "PS3:4", "", ""},
		{"two formats in one copy", "PS3", "PS3:Physical+Digital", "PS3:4", "", ""},
		{"one box for two platforms", "PS4|PS5", "PS4+PS5:Physical", "PS4+PS5:5", "", "PS4+PS5:limited|PS4+PS5:steelbook"},
		{"kinds for the whole edition beside a whole condition", "PS3|Xbox 360", "Physical", "4", "", "goty"},
		{"kinds per copy beside a whole condition", "PS3|Xbox 360", "Physical", "4", "", "PS3:collectors"},
		{"two PS3 copies (ADR-0025)", "PS3|Xbox 360", "Physical", "PS3:5|PS3#2:4|Xbox 360:4", "", "PS3:collectors|PS3#2:goty"},
		{"two PS3 copies with formats per copy", "PS3|Xbox 360", "PS3:Physical|PS3#2:Physical|Xbox 360:Physical", "", "", ""},
	}
	for _, c := range clean {
		assert.Empty(t, issues(c.platform, c.formats, c.condition, c.missing, c.kinds), c.name)
	}
	broken := []struct{ name, platform, formats, condition, missing, kinds, want string }{
		{"a condition named by a format, not a platform", "PS3|Xbox 360", "Physical", "Physical:3", "", "",
			"error condition: copy 'Physical' names 'Physical', which is not a platform of the row"},
		{"formats partly prefixed", "PS3|PS4", "PS3:Physical|Digital", "", "", "",
			"error formats: either every value names its copy (PS3:Physical) or none does"},
		{"a copy without formats", "PS3|PS4", "PS3:Physical", "", "", "",
			"error formats: platform 'PS4' has no format"},
		{"a format off the vocabulary in a copy", "PS3", "PS3:Cartridge", "", "", "",
			"error formats: 'Cartridge' of copy 'PS3' not allowed"},
		{"a copy given twice in formats", "PS3|PS4", "PS3:Physical|PS3:Digital|PS4:Digital", "", "", "",
			"error formats: copy 'PS3' is given twice"},
		{"copies grouped differently", "PS4|PS5", "PS4+PS5:Physical", "PS4:3", "", "",
			"error condition: 'PS4' is in copies 'PS4+PS5' and 'PS4'"},
		{"a condition on a digital copy", "PS3|PS4", "PS3:Physical|PS4:Digital", "PS3:4|PS4:5", "", "",
			"error condition: set on 'PS4', a digital-only copy"},
		{"kinds partly prefixed", "PS3|Xbox 360", "Physical", "", "", "PS3:collectors|goty",
			"error edition_types: either every value names its copy (PS3:collectors) or none does"},
		{"a kind of a platform not in the row", "PS3", "Physical", "", "", "PS4:collectors",
			"error edition_types: copy 'PS4' names 'PS4', which is not a platform of the row"},
		{"a kind off the vocabulary", "PS3", "Physical", "", "", "deluxe",
			"error edition_types: 'deluxe' not in vocabulary"},
		{"other without notes", "PS3", "Physical", "", "", "other",
			"error edition_types: 'other' requires an explanation in notes"},
		{"a numbered copy without formats when they are per copy", "PS3", "PS3:Physical", "PS3:5|PS3#2:4", "", "",
			"error formats: copy 'PS3#2' has no format"},
		{"a numbered copy on a platform not in the row", "PS3", "Physical", "", "", "PS4#2:goty",
			"error edition_types: copy 'PS4#2' names 'PS4', which is not a platform of the row"},
	}
	for _, c := range broken {
		got := issues(c.platform, c.formats, c.condition, c.missing, c.kinds)
		found := false
		for _, g := range got {
			found = found || strings.HasPrefix(g, c.want)
		}
		assert.True(t, found, "%s: want %q in %v", c.name, c.want, got)
	}

	// movies: kinds by their formats; a games-only kind warns
	row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD|Blu-ray",
		"consumed": "false", "reviewed": "false", "edition_types": "Blu-ray:steelbook"}
	assert.Empty(t, CheckRow(s, "movie", row, "movies.csv", 2))
	row["edition_types"] = "goty"
	got := CheckRow(s, "movie", row, "movies.csv", 2)
	require.Size(t, 1, got)
	assert.Equal(t, "edition_types: 'goty' does not usually apply to movie", got[0].Message)
}

// A favourite is true; any other row is false or empty, which counts as false (media-shelf
// ADR-0028).
func TestFavorite(t *testing.T) {
	s := loadSchema(t)
	row := func(fav string) map[string]string {
		return map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD", "consumed": "false", "reviewed": "false", "favorite": fav}
	}
	for fav, want := range map[string]string{"true": "", "": "", "false": "", "yes": "favorite: 'yes' must be 'true', 'false' or empty"} {
		var got []string
		for _, i := range CheckRow(s, "movie", row(fav), "movies.csv", 2) {
			if i.Field == "favorite" {
				got = append(got, i.Message)
			}
		}
		if want == "" {
			assert.Equal(t, 0, len(got), "%q: %v", fav, got)
		} else {
			assert.Equal(t, want, strings.Join(got, ";"), fav)
		}
	}
}

// The titles of the copies (media-shelf ADR-0030): one for every copy, or each copy's own.
func TestPrintedTitlesPerCopy(t *testing.T) {
	s := loadSchema(t)
	issues := func(media string, fields map[string]string) []string {
		row := map[string]string{"original_title": "X", "consumed": "false", "reviewed": "false"}
		for k, v := range fields {
			row[k] = v
		}
		var out []string
		for _, i := range CheckRow(s, media, row, "data.csv", 2) {
			if i.Field == "printed_title" {
				out = append(out, i.Severity+" "+i.Message)
			}
		}
		return out
	}
	movie := func(formats, condition, title string) map[string]string {
		return map[string]string{"id": "MOV-0001", "formats": formats, "condition": condition, "printed_title": title}
	}
	clean := []struct {
		name   string
		media  string
		fields map[string]string
	}{
		{"one title for every copy, its own colon kept", "movie", movie("DVD|Blu-ray", "DVD:3|Blu-ray:5", "Gladiator: El gladiador")},
		{"two Blu-rays in other languages", "movie", movie("Blu-ray", "Blu-ray:4|Blu-ray#2:5", "Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express")},
		{"copies named by the titles only", "movie", movie("DVD|Blu-ray", "3", "DVD:Rocky|Blu-ray:Rocky: Edición coleccionista")},
		{"a game's platforms", "video_game", map[string]string{"id": "VID-0001", "platform": "PS3|PS4", "formats": "Physical", "printed_title": "PS3:Uncharted: El tesoro de Drake|PS4:Uncharted: Colección Nathan Drake"}},
	}
	for _, c := range clean {
		assert.Empty(t, issues(c.media, c.fields), c.name)
	}
	broken := []struct {
		name   string
		fields map[string]string
		want   string
	}{
		{"a pipe in a title", movie("DVD", "3", "Rocky|Rocky II"),
			"error printed_title: a title never contains '|'; titles of different copies are each prefixed with their copy (DVD:Title|Blu-ray:Other title)"},
		{"prefixed and unprefixed mixed", movie("DVD|Blu-ray", "", "DVD:Rocky|Rocky"),
			"error printed_title: either every title names its copy (DVD:Title) or none does"},
		{"a copy that is not the row's reads as a title", movie("DVD|Blu-ray", "", "VHS:Rocky|DVD:Rocky II"),
			"error printed_title: either every title names its copy (DVD:Title) or none does"},
		{"a single copy prefixed", movie("DVD", "3", "DVD:Rocky"),
			"error printed_title: a row with a single copy has one title, unprefixed"},
		{"the same title on every copy", movie("DVD|Blu-ray", "", "DVD:Rocky|Blu-ray:Rocky"),
			"error printed_title: every copy has the same title; write it once, unprefixed"},
		{"a copy without a title", movie("DVD|Blu-ray|4K UHD", "", "DVD:Rocky|Blu-ray:Rocky II"),
			"error printed_title: copy '4K UHD' has no title; with titles per copy, every copy has one"},
		{"a numbered copy without a title", movie("Blu-ray", "Blu-ray:4|Blu-ray#2:5", "Blu-ray:Der Polarexpress"),
			"error printed_title: copy 'Blu-ray#2' has no title; with titles per copy, every copy has one"},
		{"two titles for a copy", movie("DVD|Blu-ray", "", "DVD:Rocky|DVD:Rocky II|Blu-ray:Rocky"),
			"error printed_title: copy 'DVD' has more than one title"},
		{"an empty title", movie("DVD|Blu-ray", "", "DVD:|Blu-ray:Rocky"),
			"error printed_title: copy 'DVD' has an empty title"},
		{"titles that disagree with the copies", movie("Blu-ray|4K UHD", "Blu-ray+4K UHD:5", "Blu-ray:A|4K UHD:B"),
			"error printed_title: 'Blu-ray' is in copies 'Blu-ray+4K UHD' and 'Blu-ray'"},
	}
	for _, c := range broken {
		assert.Inside(t, c.want, issues("movie", c.fields), c.name)
	}
}

func TestPrintedTitles(t *testing.T) {
	s := loadSchema(t)
	mt := s.MediaTypes["movie"]
	titles := func(formats, title string) []string {
		return PrintedTitles(mt, map[string]string{"formats": formats, "printed_title": title})
	}
	assert.DeepEqual(t, []string{"Gladiator: El gladiador"}, titles("DVD|Blu-ray", "Gladiator: El gladiador"))
	assert.DeepEqual(t, []string{"Der Polarexpress", "Polar Express"}, titles("Blu-ray", "Blu-ray:Der Polarexpress|Blu-ray#2:Polar Express"))
	assert.DeepEqual(t, []string{"Rocky"}, titles("DVD|Blu-ray", "DVD:Rocky|Blu-ray:Rocky"), "each once")
	assert.Empty(t, titles("DVD", ""))
}

// When it was last consumed and when it was added warn, never err (media-shelf ADR-0032).
func TestTheDatesWarnOnly(t *testing.T) {
	s := loadSchema(t)
	check := func(fields map[string]string) []string {
		row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD", "consumed": "true", "reviewed": "false"}
		for k, v := range fields {
			row[k] = v
		}
		var got []string
		for _, i := range CheckRow(s, "movie", row, "movies.csv", 2) {
			got = append(got, i.Severity+" "+i.Message)
		}
		return got
	}
	for _, ok := range []string{"2026", "2026-03", "2026-03-12"} {
		assert.Empty(t, check(map[string]string{"consumed_on": ok}), ok)
	}
	assert.Empty(t, check(map[string]string{"created": "2026-11-16"}))
	assert.Empty(t, check(map[string]string{"consumed_on": ""}), "consumed without a date: valid")
	for bad, msg := range map[string]string{
		"2026-13":     "warning consumed_on: '2026-13' is not YYYY, YYYY-MM or YYYY-MM-DD",
		"2026-02-30":  "warning consumed_on: '2026-02-30' is not YYYY, YYYY-MM or YYYY-MM-DD",
		"2026-12-03":  "", // a real day
		"2026-03-12x": "warning consumed_on: '2026-03-12x' is not YYYY, YYYY-MM or YYYY-MM-DD",
	} {
		if msg == "" {
			assert.Empty(t, check(map[string]string{"consumed_on": bad}))
			continue
		}
		assert.DeepEqual(t, []string{msg}, check(map[string]string{"consumed_on": bad}))
	}
	assert.DeepEqual(t, []string{"warning consumed_on: set on an item that is not consumed"}, check(map[string]string{"consumed": "false", "consumed_on": "2026"}))
	assert.DeepEqual(t, []string{"warning created: '2026-11' is not a YYYY-MM-DD date"}, check(map[string]string{"created": "2026-11"}))
}

// The media types' colours (media-shelf ADR-0033) are the schema's: warnings, not errors.
func TestColorsOfTheSchema(t *testing.T) {
	s := &schema.Schema{
		MediaTypes: map[string]*schema.MediaType{
			"movie": {Key: "movie", Color: "petrol"}, "series": {Key: "series", Color: "petrol"},
			"book": {Key: "book", Color: "magenta"}, "comic": {Key: "comic"},
		},
		Vocabularies: schema.Vocabularies{Colors: []string{"petrol", "ochre"}},
	}
	var got []string
	for _, i := range CheckColors(s) {
		assert.Equal(t, Warning, i.Severity)
		got = append(got, i.Message)
	}
	assert.DeepEqual(t, []string{
		"media type book: color 'magenta' is not in the colors vocabulary ['ochre', 'petrol']",
		"media type comic has no color",
		"media type series has the color of movie, 'petrol'",
	}, got)
}

// What a migration made up (media-shelf ADR-0034): read when well formed, a warning when not.
func TestManifestMigrated(t *testing.T) {
	s := &schema.Schema{Version: "ADR-0034", Manifest: &schema.Manifest{File: "shelf.json", Required: true}}
	write := func(body string) string {
		dir := t.TempDir()
		require.Nil(t, os.WriteFile(filepath.Join(dir, "shelf.json"), []byte(body), 0o644))
		return dir
	}
	dir := write(`{"schema_version": "ADR-0034", "migrated": {"consumed_on": {"value": "2026", "on": "2026-12-29"}}}`)
	_, issues := CheckManifest(s, dir)
	assert.Equal(t, 0, len(issues))
	m, err := ReadManifest(s, dir)
	require.Nil(t, err)
	require.NotNil(t, m.Migrated)
	assert.DeepEqual(t, MadeUp{Value: "2026", On: "2026-12-29"}, *m.Migrated.ConsumedOn)

	m, err = ReadManifest(s, write(`{"schema_version": "ADR-0034"}`))
	require.Nil(t, err)
	assert.Nil(t, m.Migrated, "none: a folder without rows when migrated")

	for _, bad := range []string{`"x"`, `{"consumed_on": {"value": "26", "on": "2026-12-29"}}`, `{"consumed_on": {"value": "2026", "on": "2026-02-30"}}`} {
		dir := write(`{"schema_version": "ADR-0034", "migrated": ` + bad + `}`)
		_, issues := CheckManifest(s, dir)
		require.Equal(t, 1, len(issues), bad)
		assert.Equal(t, Warning, issues[0].Severity, bad)
		m, err := ReadManifest(s, dir)
		require.Nil(t, err)
		assert.Nil(t, m.Migrated, "a malformed one is left out: "+bad)
	}
}

// A consumed_on in the future is warned of, to its own precision (media-shelf ADR-0035).
func TestConsumedOnInTheFuture(t *testing.T) {
	s := loadSchema(t)
	before := Today
	Today = func() string { return "2027-01-02" }
	defer func() { Today = before }()
	for d, future := range map[string]bool{"2027-01-03": true, "2027-02": true, "2028": true, "2027-01-02": false, "2027-01": false, "2027": false, "2026-12-31": false} {
		row := map[string]string{"id": "MOV-0001", "original_title": "X", "printed_title": "X", "formats": "DVD", "consumed": "true", "reviewed": "false", "consumed_on": d}
		var got []string
		for _, i := range CheckRow(s, "movie", row, "movies.csv", 2) {
			got = append(got, i.Severity+" "+i.Message)
		}
		if future {
			assert.DeepEqual(t, []string{"warning consumed_on: '" + d + "' is in the future (today is 2027-01-02)"}, got, d)
		} else {
			assert.Empty(t, got, d)
		}
	}
}
