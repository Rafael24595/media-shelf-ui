package requests

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/store"
)

func testStore(t *testing.T) *store.Store {
	t.Helper()
	root := t.TempDir()
	src := filepath.Join("..", "..", "testdata", "project")
	require.Nil(t, os.CopyFS(root, os.DirFS(src)))
	st, err := store.New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	return st
}

func writeProposal(t *testing.T, b *Box, id string, extra string) {
	t.Helper()
	body := `{
  "contract": "media-shelf-request/1", "id": "` + id + `", "kind": "review", "status": "proposed",
  "created": "2026-11-10T16:00:00+01:00", "photos": [], "entries": ["REV-0003"],
  "x_reviewer_data": {"keep": "me"},
  "proposal": {"by": "test", "summary": "s", "operations": [
    {"op": "add_row", "media": "movie", "ref": "t1",
     "fields": {"original_title": "Tremors 2: Aftershocks", "printed_title": "Temblores 2", "formats": "DVD", "consumed": "false", "reviewed": "false"},
     "why": "on the back"},
    {"op": "update_entry", "id": "REV-0003", "changes": {
       "status": {"from": "open", "to": "resolved"},
       "resolution": {"from": "", "to": "Added ${t1}."},
       "related_ids": {"from": "", "to": "${t1}"}}},
    {"op": "update_row", "media": "movie", "id": "MOV-0001", "changes": {"notes": {"from": "something else", "to": "x"}}},
    {"op": "add_row", "media": "spaceship", "fields": {"a": "b"}},
    {"op": "add_row", "media": "movie", "ref": "bad", "fields": {"original_title": "No formats", "printed_title": "No formats", "consumed": "false", "reviewed": "false"}},
    {"op": "update_row", "media": "movie", "id": "${bad}", "changes": {"notes": {"from": "", "to": "never"}}}
    ` + extra + `
  ]}
}`
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body), 0o644))
}

func TestCheckAndApply(t *testing.T) {
	st := testStore(t)
	b := New(t.TempDir())
	id := "REQ-20261110-160000"
	writeProposal(t, b, id, "")

	r, err := b.Get(id)
	require.Nil(t, err)
	assert.Equal(t, "", r.Problem)

	checks := CheckAll(st, r.Proposal)
	want := []string{"ok", "ok", "conflict", "invalid", "invalid", "ok"}
	require.Size(t, len(want), checks)
	for i, c := range checks {
		assert.Equal(t, want[i], c.Status, "check %d (%s)", i, c.Message)
	}

	var hooked []string
	r, err = b.Apply(st, id, []int{0, 1, 2, 3, 4, 5}, "ok", Hooks{EntryUpdated: func(e store.Item) { hooked = append(hooked, e["id"]) }})
	require.Nil(t, err)
	assert.Equal(t, Applied, r.Status)

	got := map[int]Result{}
	for _, res := range r.Review.Results {
		got[res.Index] = res
	}
	assert.Equal(t, "applied", got[0].Status, "add_row")
	assert.True(t, strings.HasPrefix(got[0].ID, "MOV-"), "add_row must return the new id, got %q", got[0].ID)
	assert.Equal(t, "applied", got[1].Status, "update_entry")
	assert.Size(t, 1, hooked, "the entry hook must run once")
	for i, status := range map[int]string{2: "conflict", 3: "invalid", 4: "invalid", 5: "skipped"} {
		assert.Equal(t, status, got[i].Status, "result %d", i)
	}

	q, err := st.Queue()
	require.Nil(t, err)
	var entry store.Item
	for _, e := range q.Items {
		if e["id"] == "REV-0003" {
			entry = e
		}
	}
	assert.NotNil(t, entry, "REV-0003 not found")
	assert.Equal(t, "resolved", entry["status"])
	assert.Equal(t, got[0].ID, entry["related_ids"], "the ref must be replaced by the new id")
	assert.Equal(t, "Added "+got[0].ID+".", entry["resolution"])

	// unknown fields are kept
	raw, err := os.ReadFile(b.Path(id))
	require.Nil(t, err)
	var m map[string]json.RawMessage
	require.Nil(t, json.Unmarshal(raw, &m))
	assert.NotEmpty(t, m["x_reviewer_data"], "unknown field lost")

	// final: cannot apply twice
	_, err = b.Apply(st, id, []int{0}, "", Hooks{})
	assert.NotNil(t, err, "applying twice must fail")
}

func TestNotSelectedAndReject(t *testing.T) {
	st := testStore(t)
	b := New(t.TempDir())
	id := "REQ-20261110-160001"
	writeProposal(t, b, id, "")

	r, err := b.Apply(st, id, []int{1}, "", Hooks{})
	require.Nil(t, err)
	assert.Equal(t, "not_selected", r.Review.Results[0].Status)
	assert.Equal(t, "skipped", r.Review.Results[1].Status, "an operation that refers to an unselected row must be skipped")

	id2 := "REQ-20261110-160002"
	writeProposal(t, b, id2, "")
	r, err = b.Reject(id2, "wrong box")
	require.Nil(t, err)
	assert.Equal(t, Rejected, r.Status)
	assert.Equal(t, "wrong box", r.Review.Note)
}

func TestCreateListAndProblems(t *testing.T) {
	b := New(t.TempDir())
	r1, err := b.Create("catalog", []string{"a.jpg"}, nil, "shelf", "media-shelf-ui", "ADR-0008")
	require.Nil(t, err)
	r2, err := b.Create("catalog", nil, nil, "", "media-shelf-ui", "ADR-0008")
	require.Nil(t, err)
	assert.NotEqual(t, r1.ID, r2.ID, "ids must be unique")
	assert.Equal(t, Pending, r1.Status)
	assert.Equal(t, Contract, r1.Contract)

	_, err = b.Create("bogus", nil, nil, "", "", "")
	assert.NotNil(t, err, "bad kind accepted")

	require.Nil(t, os.WriteFile(b.Path("REQ-20200101-000000"), []byte("{not json"), 0o644))
	require.Nil(t, os.WriteFile(b.Path("REQ-20200101-000001"), []byte(`{"contract":"other/9","id":"REQ-20200101-000001"}`), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(b.dir, "notes.json"), []byte(`{}`), 0o644))

	list, err := b.List()
	require.Nil(t, err)
	assert.Size(t, 4, list, "files that are not requests must be ignored")
	problems := 0
	for _, r := range list {
		if r.Problem != "" {
			problems++
		}
	}
	assert.Equal(t, 2, problems, "broken and foreign files must be listed as problems")

	_, err = b.Get("../../etc/passwd")
	assert.ErrorIs(t, ErrNotFound, err, "path traversal")
	assert.False(t, New("").Configured(), "an empty folder must be unconfigured")
}

func TestDelete(t *testing.T) {
	b := New(t.TempDir())
	open, err := b.Create("catalog", nil, nil, "", "t", "")
	require.Nil(t, err)
	assert.NotNil(t, b.Delete(open.ID), "a pending request must not be deletable")

	id := "REQ-20261110-170000"
	writeProposal(t, b, id, "")
	assert.NotNil(t, b.Delete(id), "a proposed request must not be deletable")

	_, err = b.Reject(id, "")
	require.Nil(t, err)
	err = b.Delete(id)
	assert.Nil(t, err, "rejected: %v", err)
	_, err = b.Get(id)
	assert.ErrorIs(t, ErrNotFound, err, "file still there")

	require.Nil(t, os.WriteFile(b.Path("REQ-20200101-000000"), []byte("{broken"), 0o644))
	err = b.Delete("REQ-20200101-000000")
	assert.Nil(t, err, "unreadable: %v", err)
	assert.ErrorIs(t, ErrNotFound, b.Delete("../../x"), "traversal")
}

// On Windows a file cannot be opened while it is being replaced: reading a request while a
// notification is recorded in it failed now and then ("used by another process").
func TestARequestCanBeReadWhileItIsUpdated(t *testing.T) {
	b := New(t.TempDir())
	r, err := b.Create("review", nil, []string{"REV-0003"}, "n", "test", "1")
	require.Nil(t, err)
	const n = 100
	done := make(chan error, 1)
	go func() {
		for range n {
			if err := b.AddNotification(r.ID, Notification{Notifier: "Hook", OK: true}); err != nil {
				done <- err
				return
			}
		}
		done <- nil
	}()
	for range n {
		_, err := b.Get(r.ID)
		require.Nil(t, err)
	}
	require.Nil(t, <-done)
	got, err := b.Get(r.ID)
	require.Nil(t, err)
	assert.Equal(t, n, len(got.Notifications))
}

// writeStatus writes a request with its reviewer: in progress since claimed (or pending
// since created when claimed is "").
func writeStatus(t *testing.T, b *Box, id, status, created, claimed, beat string) {
	t.Helper()
	body := `{"contract": "media-shelf-request/1", "id": "` + id + `", "kind": "review", "status": "` + status +
		`", "created": "` + created + `", "photos": [], "entries": ["REV-0003"]`
	if claimed != "" {
		body += `, "claimed_by": "claude-review", "claimed_at": "` + claimed + `"`
	}
	if beat != "" {
		body += `, "heartbeat_at": "` + beat + `"`
	}
	require.Nil(t, os.MkdirAll(filepath.Dir(b.Path(id)), 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body+"}"), 0o644))
}

func TestAStalledRequestCanBeAbandoned(t *testing.T) {
	now, _ := time.Parse(time.RFC3339, "2026-12-02T22:00:00+01:00")
	cases := map[string]struct {
		status, created, claimed, beat string
		limit                          time.Duration
		refused                        string // "" when abandoned
		why                            string
	}{
		"in progress past the limit":   {InProgress, "2026-12-02T20:00:00+01:00", "2026-12-02T20:55:44+01:00", "", time.Hour, "", "the notifiers' time limit (1h0m0s)"},
		"pending past the limit":       {Pending, "2026-12-02T20:55:44+01:00", "", "", time.Hour, "", "the notifiers' time limit (1h0m0s)"},
		"in progress within the limit": {InProgress, "2026-12-02T20:00:00+01:00", "2026-12-02T21:30:00+01:00", "", time.Hour, "may still answer", ""},
		"exactly at the limit":         {InProgress, "2026-12-02T20:00:00+01:00", "2026-12-02T21:00:00+01:00", "", time.Hour, "may still answer", ""},
		"counted from the claim":       {InProgress, "2026-12-02T09:00:00+01:00", "2026-12-02T21:30:00+01:00", "", time.Hour, "may still answer", ""},
		"no limit":                     {InProgress, "2026-12-02T20:00:00+01:00", "2026-12-02T20:00:00+01:00", "", 0, "no notifier runs a command", ""},
		"proposed":                     {Proposed, "2026-12-01T20:00:00+01:00", "", "", time.Hour, "only pending or in-progress", ""},
		"no valid date":                {Pending, "yesterday", "", "", time.Hour, "only pending or in-progress", ""},
		// a reviewer that beats is watched by its heartbeat, whatever the notifiers' limit
		"beating, past the limit": {InProgress, "2026-12-02T17:00:00+01:00", "2026-12-02T17:00:00+01:00", "2026-12-02T21:58:00+01:00", time.Hour, "may still answer: last heartbeat at 2026-12-02T21:58:00+01:00, within 5m0s", ""},
		"beating, no limit":       {InProgress, "2026-12-02T17:00:00+01:00", "2026-12-02T17:00:00+01:00", "2026-12-02T21:50:00+01:00", 0, "", "no heartbeat from the reviewer since 2026-12-02T21:50:00+01:00, longer than 5m0s"},
		"silent for the grace":    {InProgress, "2026-12-02T21:40:00+01:00", "2026-12-02T21:40:00+01:00", "2026-12-02T21:55:00+01:00", time.Hour, "may still answer", ""},
		"silent past the grace":   {InProgress, "2026-12-02T21:40:00+01:00", "2026-12-02T21:40:00+01:00", "2026-12-02T21:54:59+01:00", time.Hour, "", "no heartbeat"},
		"a bad beat is ignored":   {InProgress, "2026-12-02T20:00:00+01:00", "2026-12-02T20:00:00+01:00", "soon", time.Hour, "", "the notifiers' time limit"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			b := New(t.TempDir())
			id := "REQ-20261202-205543"
			writeStatus(t, b, id, c.status, c.created, c.claimed, c.beat)
			r, err := b.Abandon(id, c.limit, now)
			if c.refused != "" {
				require.NotNil(t, err)
				assert.Inside(t, c.refused, err.Error())
				after, _ := b.Get(id)
				assert.Equal(t, c.status, after.Status, "left as it was")
				return
			}
			require.Nil(t, err)
			assert.Equal(t, Failed, r.Status)
			assert.Inside(t, "Abandoned by the owner", r.Failure)
			assert.Inside(t, c.why, r.Failure)
			assert.Equal(t, c.claimed, r.ClaimedAt, "who had it is kept")
			assert.Nil(t, b.Delete(id), "a failed request can be deleted")
		})
	}
	assert.ErrorIs(t, ErrNotFound, func() error { _, err := New(t.TempDir()).Abandon("REQ-20261202-000000", time.Hour, now); return err }())
}

// TestAProposalLeavesRowsUnreviewed: a row a proposal adds or changes is left
// reviewed=false, whatever the proposal says; only the owner marks it (ADR-0036).
func TestAProposalLeavesRowsUnreviewed(t *testing.T) {
	st := testStore(t)
	c, err := st.List("movie")
	require.Nil(t, err)
	_, _, err = st.SetReviewed("movie", c.Version, []string{"MOV-0002", "MOV-0004"}, true)
	require.Nil(t, err)

	b := New(t.TempDir())
	id := "REQ-20261212-130000"
	body := `{
  "contract": "media-shelf-request/1", "id": "` + id + `", "kind": "review", "status": "proposed",
  "created": "2026-12-12T13:00:00+01:00", "photos": [], "entries": [],
  "proposal": {"by": "test", "summary": "s", "operations": [
    {"op": "add_row", "media": "movie", "fields": {"original_title": "Tremors", "printed_title": "Temblores", "formats": "DVD", "consumed": "false", "reviewed": "true"}},
    {"op": "update_row", "media": "movie", "id": "MOV-0002", "changes": {"notes": {"from": "", "to": "A new detail"}}},
    {"op": "update_row", "media": "movie", "id": "MOV-0004", "changes": {"reviewed": {"from": "true", "to": "true"}, "notes": {"from": "", "to": "x"}}}
  ]}
}`
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body), 0o644))

	r, err := b.Get(id)
	require.Nil(t, err)
	for i, check := range CheckAll(st, r.Proposal) {
		assert.Equal(t, "ok", check.Status, "check %d (%s)", i, check.Message)
	}
	r, err = b.Apply(st, id, []int{0, 1, 2}, "", Hooks{})
	require.Nil(t, err)
	added := ""
	for _, res := range r.Review.Results {
		require.Equal(t, "applied", res.Status, "operation %d: %s", res.Index, res.Message)
		if res.Index == 0 {
			added = res.ID
		}
	}

	c, err = st.List("movie")
	require.Nil(t, err)
	reviewed := map[string]string{}
	for _, it := range c.Items {
		reviewed[it["id"]] = it["reviewed"]
	}
	assert.Equal(t, "false", reviewed[added], "a new row, though the proposal said true")
	assert.Equal(t, "false", reviewed["MOV-0002"], "a reviewed row changed by a proposal")
	assert.Equal(t, "false", reviewed["MOV-0004"], "a proposal cannot mark it reviewed")
}

// A catalog request for photos, or a review request for entries, that an active request of
// the same kind already has is refused, even when two are sent at once (ADR-0038).
func TestABusyRequestIsRefused(t *testing.T) {
	b := New(t.TempDir())
	first, err := b.Create("catalog", []string{"a.jpg"}, nil, "", "t", "")
	require.Nil(t, err)

	_, err = b.Create("catalog", []string{"b.jpg", "a.jpg"}, nil, "", "t", "")
	var busy *BusyError
	require.True(t, errors.As(err, &busy), "a photo in a pending catalog request: %v", err)
	assert.Equal(t, first.ID, busy.Busy["a.jpg"].ID)
	assert.Size(t, 1, busy.Busy, "only the photo already asked for")
	assert.True(t, strings.Contains(err.Error(), "a.jpg is already in "+first.ID+" (pending)"), err.Error())

	_, err = b.Create("catalog", []string{"b.jpg"}, nil, "", "t", "")
	assert.Nil(t, err, "other photos")
	_, err = b.Create("review", []string{"a.jpg"}, []string{"REV-0001"}, "", "t", "")
	assert.Nil(t, err, "another kind looks at the photo for something else")
	_, err = b.Create("review", nil, []string{"REV-0001"}, "", "t", "")
	assert.True(t, errors.As(err, &busy), "an entry in a pending review request")

	_, err = b.Reject(first.ID, "")
	require.Nil(t, err)
	_, err = b.Create("catalog", []string{"a.jpg"}, nil, "", "t", "")
	assert.Nil(t, err, "once the first is closed it can be asked again")
}

func TestTwoRequestsSentTogether(t *testing.T) {
	b := New(t.TempDir())
	errs := make(chan error, 2)
	for range 2 {
		go func() {
			_, err := b.Create("catalog", []string{"a.jpg"}, nil, "", "t", "")
			errs <- err
		}()
	}
	failed := 0
	for range 2 {
		if <-errs != nil {
			failed++
		}
	}
	assert.Equal(t, 1, failed, "one of two requests sent together must be refused")
}

func TestBusyCountsOnlyActiveRequests(t *testing.T) {
	list := []*Request{
		{ID: "REQ-1", Kind: "catalog", Status: Applied, Photos: []string{"a.jpg"}},
		{ID: "REQ-2", Kind: "catalog", Status: Failed, Photos: []string{"a.jpg"}},
		{ID: "REQ-3", Kind: "catalog", Status: Proposed, Photos: []string{"b.jpg"}},
		{ID: "REQ-4", Kind: "catalog", Status: InProgress, Photos: []string{"c.jpg"}, Problem: "unreadable"},
	}
	busy := Busy(list, "catalog", []string{"a.jpg", "b.jpg", "c.jpg"}, nil)
	assert.Size(t, 1, busy)
	assert.Equal(t, "REQ-3", busy["b.jpg"].ID, "a proposal not yet applied or rejected")
	assert.Size(t, 0, Busy(list, "wish", []string{"b.jpg"}, nil), "wishes are never busy")
}

// An add_row that repeats a row of the data, or an earlier add_row of the proposal, is
// reported as duplicate before applying, by the store's own rule (ADR-0038).
func TestDuplicateRowsAreReported(t *testing.T) {
	st := testStore(t)
	row := func(title, date string) string {
		return `{"op": "add_row", "media": "movie", "fields": {"original_title": "` + title + `", "printed_title": "x", "formats": "DVD", "release_date": "` + date + `", "consumed": "false", "reviewed": "false"}}`
	}
	b := New(t.TempDir())
	id := "REQ-20261213-190000"
	body := `{"contract": "media-shelf-request/1", "id": "` + id + `", "kind": "catalog", "status": "proposed",
  "created": "2026-12-13T19:00:00+01:00", "photos": [], "entries": [],
  "proposal": {"by": "test", "summary": "s", "operations": [` +
		row("forrest gump!", "1994") + `,` + row("Forrest Gump", "2031") + `,` +
		row("Dune", "1984") + `,` + row("Dune", "2021") + `,` + row("Dúne", "1984-12-14") + `]}}`
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body), 0o644))
	r, err := b.Get(id)
	require.Nil(t, err)

	checks := CheckAll(st, r.Proposal)
	want := []string{"duplicate", "ok", "ok", "ok", "duplicate"}
	require.Size(t, len(want), checks)
	for i, c := range checks {
		assert.Equal(t, want[i], c.Status, "check %d (%s)", i, c.Message)
	}
	assert.Equal(t, "original_title: 'Forrest Gump' already exists as MOV-0003; add the new format to that row instead (one row per title)", checks[0].Message)
	assert.Equal(t, "original_title: 'Dúne' is added by operation 3 of this proposal too (one row per title)", checks[4].Message, "a remake of another year is not one")

	// what the check says is what applying finds
	r, err = b.Apply(st, id, []int{0, 1, 2, 3, 4}, "", Hooks{})
	require.Nil(t, err)
	for i, w := range []string{"invalid", "applied", "applied", "applied", "invalid"} {
		assert.Equal(t, w, r.Review.Results[i].Status, "result %d: %s", i, r.Review.Results[i].Message)
	}
}

// An update_row with photos and no changes links the photos to the row and leaves the row as
// it is, reviewed mark included (media-shelf ADR-0027); with neither it is invalid.
func TestUpdateRowWithOnlyPhotos(t *testing.T) {
	st := testStore(t)
	before, err := st.List("movie")
	require.Nil(t, err)
	b := New(t.TempDir())
	id := "REQ-20261214-002154"
	body := `{"contract": "media-shelf-request/1", "id": "` + id + `", "kind": "review", "status": "proposed",
  "created": "2026-12-14T00:21:54+01:00", "photos": ["close.jpg"], "entries": [],
  "proposal": {"by": "test", "summary": "s", "operations": [
    {"op": "update_row", "media": "movie", "id": "MOV-0003", "changes": {}, "photos": ["close.jpg"]},
    {"op": "update_row", "media": "movie", "id": "MOV-0003", "changes": {}},
    {"op": "update_row", "media": "movie", "id": "MOV-9999", "photos": ["close.jpg"]}]}}`
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	require.Nil(t, os.WriteFile(b.Path(id), []byte(body), 0o644))
	r, err := b.Get(id)
	require.Nil(t, err)

	checks := CheckAll(st, r.Proposal)
	assert.Equal(t, "ok", checks[0].Status, checks[0].Message)
	assert.Equal(t, "invalid", checks[1].Status)
	assert.Equal(t, "update_row needs id and changes or photos", checks[1].Message)
	assert.Equal(t, "conflict", checks[2].Status, "a row that does not exist")

	var linked []string
	r, err = b.Apply(st, id, []int{0}, "", Hooks{RowApplied: func(op Operation, rowID string) {
		linked = append(linked, rowID+":"+strings.Join(op.Photos, ","))
	}})
	require.Nil(t, err)
	assert.Equal(t, "applied", r.Review.Results[0].Status, r.Review.Results[0].Message)
	assert.Equal(t, "MOV-0003:close.jpg", strings.Join(linked, " "), "the photos are linked")
	after, err := st.List("movie")
	require.Nil(t, err)
	assert.Equal(t, before.Version, after.Version, "the data is not written")
	assert.Equal(t, fmt.Sprint(findItem(before.Items, "MOV-0003")), fmt.Sprint(findItem(after.Items, "MOV-0003")), "the row, reviewed mark included, is as it was")
}

// A file that cannot be read says on which line it stops, and can be read as it is; evidence
// written as one string is read as a list of one (ADR-0042).
func TestUnreadableFileAndEvidence(t *testing.T) {
	b := New(t.TempDir())
	require.Nil(t, os.MkdirAll(b.dir, 0o755))
	broken := "{\n  \"contract\": \"media-shelf-request/1\",\n  \"id\": \"REQ-20200101-000000\",,\n  \"status\": \"pending\"\n}\n"
	require.Nil(t, os.WriteFile(b.Path("REQ-20200101-000000"), []byte(broken), 0o644))
	typed := "{\n  \"contract\": \"media-shelf-request/1\",\n  \"id\": \"REQ-20200101-000001\",\n  \"photos\": \"one.jpg\"\n}\n"
	require.Nil(t, os.WriteFile(b.Path("REQ-20200101-000001"), []byte(typed), 0o644))

	list, err := b.List()
	require.Nil(t, err)
	lines := map[string]int{}
	for _, r := range list {
		assert.True(t, r.Problem != "", r.ID)
		lines[r.ID] = r.ProblemLine
	}
	assert.Equal(t, 3, lines["REQ-20200101-000000"], "the stray comma")
	assert.Equal(t, 4, lines["REQ-20200101-000001"], "photos must be a list")

	raw, err := b.Raw("REQ-20200101-000000")
	require.Nil(t, err)
	assert.Equal(t, broken, string(raw))
	_, err = b.Raw("REQ-20200101-000009")
	assert.Equal(t, ErrNotFound, err)
	_, err = b.Raw("../x")
	assert.Equal(t, ErrNotFound, err)

	var op Operation
	require.Nil(t, json.Unmarshal([]byte(`{"op":"add_row","evidence":"IMG_1.jpg, top left"}`), &op))
	assert.Equal(t, "IMG_1.jpg, top left", strings.Join(op.Evidence, ";"))
	require.Nil(t, json.Unmarshal([]byte(`{"op":"add_row","evidence":["a","b"]}`), &op))
	assert.Equal(t, "a;b", strings.Join(op.Evidence, ";"))
	assert.NotNil(t, json.Unmarshal([]byte(`{"op":"add_row","evidence":3}`), &op))
}
