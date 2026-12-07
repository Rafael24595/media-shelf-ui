package requests

import (
	"os"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/store"
)

// writeWishProposal writes a proposed request whose operations are given as JSON.
func writeWishProposal(t *testing.T, b *Box, id, kind, operations string) {
	t.Helper()
	body := `{
  "contract": "media-shelf-request/1", "id": "` + id + `", "kind": "` + kind + `", "status": "proposed",
  "created": "2026-12-07T16:00:00+01:00", "photos": [], "entries": [],
  "proposal": {"by": "test", "summary": "s", "operations": [` + operations + `]}
}`
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body), 0o644))
}

func wishByID(t *testing.T, st *store.Store, id string) store.Item {
	t.Helper()
	w, err := st.Wishlist()
	require.Nil(t, err)
	return findItem(w.Items, id)
}

func TestWishOperationsAreCheckedAndApplied(t *testing.T) {
	st := testStore(t)
	b := New(t.TempDir())
	id := "REQ-20261207-160000"
	writeWishProposal(t, b, id, "wish", `
    {"op": "add_wish", "ref": "w1", "fields": {"media_type": "movie", "original_title": "Alien", "creator": "Ridley Scott",
     "release_date": "1979", "formats": "4K UHD", "links": "https://www.example.com/alien"}},
    {"op": "update_wish", "id": "WSH-0002", "changes": {"priority": {"from": "normal", "to": "high"}, "platform": {"from": "PS5", "to": "PS5|PC"}}},
    {"op": "update_wish", "id": "WSH-0001", "changes": {"priority": {"from": "low", "to": "high"}}},
    {"op": "add_wish", "fields": {"media_type": "movie", "original_title": "Alien", "links": "not a link"}},
    {"op": "update_wish", "id": "WSH-0099", "changes": {"priority": {"from": "low", "to": "high"}}},
    {"op": "add_wish", "fields": {}},
    {"op": "update_wish", "id": "${w1}", "changes": {"notes": {"from": "", "to": "the original cut"}}}`)

	r, err := b.Get(id)
	require.Nil(t, err)
	checks := CheckAll(st, r.Proposal)
	var got []string
	for _, c := range checks {
		got = append(got, c.Status+" "+c.Message)
	}
	assert.DeepEqual(t, []string{
		"ok ",
		"ok ",
		`conflict priority is now "high" (proposal expected "low")`,
		"invalid links: 'not a link' is not an absolute http:// or https:// URL",
		"conflict WSH-0099 does not exist",
		"invalid add_wish without fields",
		"ok ",
	}, got)

	r, err = b.Apply(st, id, []int{0, 1, 6}, "", Hooks{})
	require.Nil(t, err)
	assert.Equal(t, "applied", r.Review.Results[0].Status)
	assert.Equal(t, "WSH-0005", r.Review.Results[0].ID)
	assert.Equal(t, "applied", r.Review.Results[1].Status)
	assert.Equal(t, "applied", r.Review.Results[6].Status)

	added := wishByID(t, st, "WSH-0005")
	assert.Equal(t, "wanted", added["status"])
	assert.Equal(t, "normal", added["priority"])
	assert.Equal(t, time.Now().Format("2006-01-02"), added["created"])
	assert.Equal(t, "the original cut", added["notes"], "the ref names the wish added earlier")
	assert.Equal(t, "PS5|PC", wishByID(t, st, "WSH-0002")["platform"])
}

func TestACatalogProposalClosesTheWishOfItsRow(t *testing.T) {
	st := testStore(t)
	b := New(t.TempDir())
	id := "REQ-20261207-160001"
	writeWishProposal(t, b, id, "catalog", `
    {"op": "add_row", "media": "movie", "ref": "t1", "fields": {"original_title": "Dune: Part Two", "edition_title": "Dune: Parte dos",
     "formats": "4K UHD", "consumed": "false", "reviewed": "false"}},
    {"op": "update_wish", "id": "WSH-0001", "changes": {"status": {"from": "wanted", "to": "acquired"}, "acquired_id": {"from": "", "to": "${t1}"}}},
    {"op": "update_wish", "id": "WSH-0002", "changes": {"status": {"from": "wanted", "to": "acquired"}, "acquired_id": {"from": "", "to": "MOV-0999"}}}`)

	r, err := b.Get(id)
	require.Nil(t, err)
	checks := CheckAll(st, r.Proposal)
	assert.Equal(t, "ok", checks[1].Status, "the ref is checked when applied")
	assert.Equal(t, "invalid", checks[2].Status)
	assert.Equal(t, "acquired_id: 'MOV-0999' does not exist in the data files", checks[2].Message)

	r, err = b.Apply(st, id, []int{0, 1}, "", Hooks{})
	require.Nil(t, err)
	movie := r.Review.Results[0].ID
	assert.Equal(t, "applied", r.Review.Results[1].Status, r.Review.Results[1].Message)
	w := wishByID(t, st, "WSH-0001")
	assert.Equal(t, "acquired", w["status"])
	assert.Equal(t, movie, w["acquired_id"])
	assert.Equal(t, time.Now().Format("2006-01-02"), w["closed"], "the store fills in the closing date")
}

func TestWishRequestsCanBeCreated(t *testing.T) {
	b := New(t.TempDir())
	r, err := b.Create("wish", []string{"IMG_1.jpg"}, []string{"WSH-0001"}, "the steelbook", "test", "ADR-0019")
	require.Nil(t, err)
	assert.Equal(t, "wish", r.Kind)
	_, err = b.Create("wishes", nil, nil, "x", "test", "ADR-0019")
	assert.NotNil(t, err)
}
