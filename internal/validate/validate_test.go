package validate

import (
	"os"
	"path/filepath"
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
		"id": "MOV-0001", "original_title": "X", "edition_title": "X", "formats": "DVD|Laser",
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
		row := map[string]string{"id": "MOV-0001", "original_title": "X", "edition_title": "X", "formats": "DVD",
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
		row := map[string]string{"id": "TEC-0001", "original_title": "X", "edition_title": "X", "formats": "Paperback",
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

	row := map[string]string{"id": "TEC-0001", "original_title": "X", "edition_title": "X", "formats": "DVD",
		"consumed": "false", "reviewed": "false"}
	got := CheckRow(s, "technical_book", row, "x.csv", 2)
	require.Size(t, 1, got, "the formats are the book ones")
	assert.Equal(t, "formats", got[0].Field)
}

func TestNationalitiesAreNoLongerTags(t *testing.T) {
	s := loadSchema(t)
	row := map[string]string{"id": "MOV-0001", "original_title": "X", "edition_title": "X", "formats": "DVD",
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
