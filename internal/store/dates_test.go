package store

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/csvio"
)

// datedProject is the test project with the two dates of media-shelf ADR-0032: consumed_on
// after consumed, created at the end of the core columns, empty in every row.
func datedProject(t *testing.T) *Store {
	t.Helper()
	root := testProject(t)
	schemaPath := filepath.Join(root, "schema", "schema.json")
	raw, err := os.ReadFile(schemaPath)
	require.Nil(t, err)
	var sch map[string]any
	require.Nil(t, json.Unmarshal(raw, &sch))
	core := sch["core_columns"].([]any)
	at := slices.IndexFunc(core, func(c any) bool { return c.(map[string]any)["name"] == "consumed" })
	core = slices.Insert(core, at+1, any(map[string]any{"name": "consumed_on", "type": "date", "required": false, "allow_partial": true}))
	core = append(core, map[string]any{"name": "created", "type": "date", "required": false})
	sch["core_columns"] = core
	raw, err = json.Marshal(sch)
	require.Nil(t, err)
	require.Nil(t, os.WriteFile(schemaPath, raw, 0o644))

	st, err := New(filepath.Join(root, "data"), schemaPath)
	require.Nil(t, err)
	s, err := st.Schema()
	require.Nil(t, err)
	for _, media := range s.MediaTypeKeys() {
		path := filepath.Join(root, "data", s.MediaTypes[media].File)
		f, err := csvio.Read(path)
		require.Nil(t, err)
		items := make([]Item, 0, len(f.Records))
		for _, rec := range f.Records {
			item := Item{}
			for i, h := range f.Header {
				item[h] = rec.Fields[i]
			}
			items = append(items, item)
		}
		_, err = save(path, s.Header(media), items)
		require.Nil(t, err)
	}
	st.Now = func() time.Time { return time.Date(2026, 12, 29, 10, 30, 0, 0, time.Local) }
	return st
}

func row(t *testing.T, st *Store, media, id string) (Item, string) {
	t.Helper()
	c, err := st.List(media)
	require.Nil(t, err)
	for _, it := range c.Items {
		if it["id"] == id {
			return it, c.Version
		}
	}
	t.Fatalf("no %s", id)
	return nil, ""
}

func TestANewRowIsDatedWhenAdded(t *testing.T) {
	st := datedProject(t)
	_, version := row(t, st, "movie", "MOV-0001")
	item, _, err := st.Create("movie", version, map[string]string{"original_title": "Heat", "printed_title": "Heat", "formats": "DVD"})
	require.Nil(t, err)
	assert.Equal(t, "2026-12-29", item["created"])
	assert.Equal(t, "", item["consumed_on"], "not consumed")

	_, version = row(t, st, "movie", "MOV-0001")
	seen, _, err := st.Create("movie", version, map[string]string{"original_title": "Alien", "printed_title": "Alien", "formats": "DVD", "consumed": "true"})
	require.Nil(t, err)
	assert.Equal(t, "2026-12-29", seen["consumed_on"], "added as consumed: today")

	_, version = row(t, st, "movie", "MOV-0001")
	given, _, err := st.Create("movie", version, map[string]string{"original_title": "Zodiac", "printed_title": "Zodiac", "formats": "DVD", "consumed": "true", "consumed_on": "2019", "created": "2026-12-01"})
	require.Nil(t, err)
	assert.Equal(t, "2019", given["consumed_on"], "a date given is kept")
	assert.Equal(t, "2026-12-01", given["created"])
}

func TestMarkingConsumedDatesItAndUnmarkingClearsIt(t *testing.T) {
	st := datedProject(t)
	it, version := row(t, st, "movie", "MOV-0001")
	require.Equal(t, "false", it["consumed"])
	marked, version, err := st.Update("movie", "MOV-0001", version, map[string]string{"consumed": "true"})
	require.Nil(t, err)
	assert.Equal(t, "2026-12-29", marked["consumed_on"], "marked: today")

	again, version, err := st.Update("movie", "MOV-0001", version, map[string]string{"consumed_on": "2025-06"})
	require.Nil(t, err)
	assert.Equal(t, "2025-06", again["consumed_on"], "set by hand, kept")
	still, version, err := st.Update("movie", "MOV-0001", version, map[string]string{"notes": "x"})
	require.Nil(t, err)
	assert.Equal(t, "2025-06", still["consumed_on"], "another change keeps it")

	unmarked, _, err := st.Update("movie", "MOV-0001", version, map[string]string{"consumed": "false"})
	require.Nil(t, err)
	assert.Equal(t, "", unmarked["consumed_on"], "unmarked: cleared")
}

func TestCreatedIsNeverChangedAfterwards(t *testing.T) {
	st := datedProject(t)
	_, version := row(t, st, "movie", "MOV-0001")
	item, version, err := st.Create("movie", version, map[string]string{"original_title": "Heat", "printed_title": "Heat", "formats": "DVD"})
	require.Nil(t, err)
	changed, version, err := st.Update("movie", item["id"], version, map[string]string{"created": "2001-01-01"})
	require.Nil(t, err)
	assert.Equal(t, "2026-12-29", changed["created"], "kept")
	// a row without one, as before the migration filled it, can be given one
	given, _, err := st.Update("movie", "MOV-0001", version, map[string]string{"created": "2026-11-16"})
	require.Nil(t, err)
	assert.Equal(t, "2026-11-16", given["created"])
}

func TestDatesWarnNeverBlock(t *testing.T) {
	st := datedProject(t)
	_, version := row(t, st, "movie", "MOV-0001")
	for _, changes := range []map[string]string{{"consumed_on": "2025-13"}, {"consumed_on": "29-12-2026"}, {"created": "yesterday"}} {
		item, v, err := st.Update("movie", "MOV-0002", version, changes)
		require.Nil(t, err, "%v: saved", changes)
		version = v
		for k, want := range changes {
			assert.Equal(t, want, item[k])
		}
	}
}
