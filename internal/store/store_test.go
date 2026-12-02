package store

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/csvio"
)

// testProject copies the schema and a small data set into a temp folder.
// MEDIA_SHELF_TEST_PROJECT may point to a real project to also test round-trips on real data.
func testProject(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	require.Nil(t, os.MkdirAll(filepath.Join(root, "schema"), 0o755))
	require.Nil(t, os.MkdirAll(filepath.Join(root, "data"), 0o755))
	src := os.Getenv("MEDIA_SHELF_TEST_PROJECT")
	if src == "" {
		src = filepath.Join("..", "..", "testdata", "project")
	}
	copyFile(t, filepath.Join(src, "schema", "schema.json"), filepath.Join(root, "schema", "schema.json"))
	for _, f := range []string{"movies.csv", "video_games.csv", "books.csv", "series.csv", "review_queue.csv", "shelf.json"} {
		copyFile(t, filepath.Join(src, "data", f), filepath.Join(root, "data", f))
	}
	return root
}

func copyFile(t *testing.T, from, to string) {
	t.Helper()
	b, err := os.ReadFile(from)
	require.Nil(t, err)
	require.Nil(t, os.WriteFile(to, b, 0o644))
}

func TestRoundTripIsByteIdentical(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	sch, _ := st.Schema()
	for _, media := range sch.MediaTypeKeys() {
		path := filepath.Join(root, "data", sch.MediaTypes[media].File)
		before, _ := os.ReadFile(path)
		_, items, err := load(path, sch.Header(media))
		require.Nil(t, err)
		_, err = save(path, sch.Header(media), items)
		require.Nil(t, err)
		after, _ := os.ReadFile(path)
		assert.True(t, bytes.Equal(before, after), "%s: rewriting unchanged rows changed the file", media)
	}
}

func TestUpdateConflictAndValidation(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	c, err := st.List("movie")
	require.Nil(t, err)
	if len(c.Items) == 0 {
		t.Skip("no movies in test data")
	}
	id := c.Items[0]["id"]

	// stale version -> conflict, nothing written
	_, _, err = st.Update("movie", id, "stale", map[string]string{"rating": "8"})
	assert.ErrorIs(t, ErrConflict, err)
	// invalid value -> validation error
	_, _, err = st.Update("movie", id, c.Version, map[string]string{"condition": "9"})
	assert.ErrorType[*ValidationError](t, err)
	// read-only id
	_, _, err = st.Update("movie", id, c.Version, map[string]string{"id": "MOV-9999"})
	assert.ErrorType[*BadRequestError](t, err)
	// valid update changes only that row
	item, v, err := st.Update("movie", id, c.Version, map[string]string{"consumed": "true", "rating": "8"})
	require.Nil(t, err)
	assert.Equal(t, "8", item["rating"])
	assert.NotEqual(t, c.Version, v, "the version must change")
	c2, err := st.List("movie")
	require.Nil(t, err)
	require.Size(t, len(c.Items), c2.Items)
	assert.DeepEqual(t, c.Items[1:], c2.Items[1:], "only the edited row may change")
	// a change made by another tool after the client read the file -> conflict
	path := filepath.Join(root, "data", "movies.csv")
	require.Nil(t, os.Chtimes(path, time.Now().Add(time.Hour), time.Now().Add(time.Hour)))
	_, _, err = st.Update("movie", id, v, map[string]string{"rating": "9"})
	assert.ErrorIs(t, ErrConflict, err, "external change not detected")
	nv, _ := csvio.Version(path)
	_, _, err = st.Update("movie", id, nv, map[string]string{"rating": "9"})
	assert.Nil(t, err, "update with fresh version failed: %v", err)
}

func TestCreateAssignsNextIDAndRejectsDuplicates(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	c, err := st.List("book")
	require.Nil(t, err)
	fields := map[string]string{"original_title": "Dune", "edition_title": "Dune", "formats": "Paperback", "release_date": "1965"}
	item, v, err := st.Create("book", c.Version, fields)
	require.Nil(t, err)
	want := nextID(c.Items, "BOK")
	assert.Equal(t, want, item["id"])
	assert.Equal(t, "false", item["reviewed"])
	assert.Equal(t, "false", item["consumed"])
	_, _, err = st.Create("book", v, map[string]string{"original_title": "dune", "edition_title": "Dune", "formats": "Hardcover", "release_date": "1965-08-01"})
	assert.ErrorType[*ValidationError](t, err, "duplicate title accepted")
}

func TestSetReviewedAndQueue(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	c, err := st.List("movie")
	require.Nil(t, err)
	if len(c.Items) < 2 {
		t.Skip("not enough movies")
	}
	n, _, err := st.SetReviewed("movie", c.Version, []string{c.Items[0]["id"], c.Items[1]["id"]}, true)
	require.Nil(t, err)
	assert.Equal(t, 2, n)
	q, err := st.Queue()
	require.Nil(t, err)
	e, v, err := st.CreateQueue(q.Version, map[string]string{"reason": "needs_check", "description": "d", "question": "q", "related_ids": c.Items[0]["id"]})
	require.Nil(t, err)
	_, _, err = st.UpdateQueue(e["id"], v, map[string]string{"status": "resolved"})
	assert.ErrorType[*ValidationError](t, err, "closing without resolution must fail")
	e2, _, err := st.UpdateQueue(e["id"], v, map[string]string{"status": "resolved", "resolution": "checked"})
	require.Nil(t, err)
	assert.NotEmpty(t, e2["resolved"], "resolved date not filled")
}

func TestFold(t *testing.T) {
	assert.Equal(t, fold("el ultimo samurai"), fold("El Último Samurái"), "fold should ignore case and accents")
}

func TestWritesRefusedWhenManifestDoesNotMatch(t *testing.T) {
	root := testProject(t)
	copyFile(t, filepath.Join("..", "..", "testdata", "project", "data", "shelf.json"), filepath.Join(root, "data", "shelf.json"))
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	c, err := st.List("movie")
	require.Nil(t, err)
	if len(c.Items) == 0 {
		t.Skip("no movies")
	}
	require.Nil(t, os.WriteFile(filepath.Join(root, "data", "shelf.json"), []byte(`{"schema_version":"ADR-0001"}`), 0o644))
	_, _, err = st.Update("movie", c.Items[0]["id"], c.Version, map[string]string{"rating": "7", "consumed": "true"})
	assert.ErrorType[*IncompatibleError](t, err)
	require.Nil(t, os.Remove(filepath.Join(root, "data", "shelf.json")))
	_, _, err = st.Update("movie", c.Items[0]["id"], c.Version, map[string]string{"rating": "7", "consumed": "true"})
	assert.ErrorType[*IncompatibleError](t, err, "missing manifest must block writes")
}

func TestHoldWritesRefusesWritesUntilReleased(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	c, err := st.List("movie")
	require.Nil(t, err)
	q, err := st.Queue()
	require.Nil(t, err)

	release := st.HoldWrites()
	_, err = st.List("movie")
	assert.Nil(t, err, "reads go on while writes are held")
	_, _, err = st.Create("movie", c.Version, map[string]string{"original_title": "X", "edition_title": "X", "consumed": "false", "reviewed": "false"})
	assert.ErrorIs(t, ErrSyncing, err)
	_, _, err = st.CreateQueue(q.Version, map[string]string{"reason": "needs_check", "description": "d", "question": "q"})
	assert.ErrorIs(t, ErrSyncing, err)
	if len(c.Items) > 0 {
		_, _, err = st.SetReviewed("movie", c.Version, []string{c.Items[0]["id"]}, true)
		assert.ErrorIs(t, ErrSyncing, err)
	}

	release()
	_, _, err = st.CreateQueue(q.Version, map[string]string{"reason": "needs_check", "description": "d", "question": "q"})
	assert.Nil(t, err, "writes work again once released")
}

func TestExclusiveMakesReadsWait(t *testing.T) {
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	inside := make(chan struct{})
	done := make(chan struct{})
	go func() {
		_ = st.Exclusive(func() error {
			close(inside)
			time.Sleep(100 * time.Millisecond)
			return nil
		})
	}()
	<-inside
	start := time.Now()
	go func() {
		_, _ = st.List("movie")
		close(done)
	}()
	<-done
	assert.True(t, time.Since(start) >= 50*time.Millisecond, "a read waited for the exclusive section")
}
