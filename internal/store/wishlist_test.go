package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func openTestStore(t *testing.T) (*Store, string) {
	t.Helper()
	root := testProject(t)
	st, err := New(filepath.Join(root, "data"), filepath.Join(root, "schema", "schema.json"))
	require.Nil(t, err)
	return st, root
}

func TestSideFilesRoundTripIsByteIdentical(t *testing.T) {
	st, _ := openTestStore(t)
	sch, _ := st.Schema()
	for _, kind := range []sideKind{queueFile, wishlistFile} {
		sf := st.side(sch, kind)
		before, err := os.ReadFile(sf.path)
		require.Nil(t, err)
		_, items, err := load(sf.path, sf.header)
		require.Nil(t, err)
		_, err = save(sf.path, sf.header, items)
		require.Nil(t, err)
		after, _ := os.ReadFile(sf.path)
		assert.Equal(t, string(before), string(after), filepath.Base(sf.path))
	}
}

func TestCreateWishFillsDefaults(t *testing.T) {
	st, _ := openTestStore(t)
	w, err := st.Wishlist()
	require.Nil(t, err)

	got, _, err := st.CreateWish(w.Version, map[string]string{"media_type": "series", "original_title": " Severance "})

	require.Nil(t, err)
	assert.Equal(t, "WSH-0005", got["id"])
	assert.Equal(t, "Severance", got["original_title"])
	assert.Equal(t, "wanted", got["status"])
	assert.Equal(t, "normal", got["priority"])
	assert.Equal(t, time.Now().Format("2006-01-02"), got["created"])
	assert.Equal(t, "", got["closed"])
}

func TestCreateWishIsValidated(t *testing.T) {
	st, _ := openTestStore(t)
	w, _ := st.Wishlist()

	_, _, err := st.CreateWish(w.Version, map[string]string{"media_type": "movie", "original_title": "Alien", "links": "www.example.com"})
	assert.ErrorType[*ValidationError](t, err)

	_, _, err = st.CreateWish(w.Version, map[string]string{"media_type": "movie", "original_title": "Alien", "id": "WSH-0100"})
	assert.ErrorType[*BadRequestError](t, err, "the id is assigned by the store")

	_, _, err = st.CreateWish("stale", map[string]string{"media_type": "movie", "original_title": "Alien"})
	assert.ErrorIs(t, ErrConflict, err)
}

func TestUpdateWishSettlesTheClosingFields(t *testing.T) {
	st, _ := openTestStore(t)
	w, _ := st.Wishlist()

	closed, v, err := st.UpdateWish("WSH-0001", w.Version, map[string]string{"status": "discarded"})
	require.Nil(t, err)
	assert.Equal(t, time.Now().Format("2006-01-02"), closed["closed"])

	reopened, v, err := st.UpdateWish("WSH-0001", v, map[string]string{"status": "wanted"})
	require.Nil(t, err)
	assert.Equal(t, "", reopened["closed"])

	again, v, err := st.UpdateWish("WSH-0003", v, map[string]string{"status": "wanted"})
	require.Nil(t, err)
	assert.Equal(t, "", again["acquired_id"], "making an acquired wish wanted again clears its acquired id")

	_, _, err = st.UpdateWish("WSH-0001", v, map[string]string{"created": "2020-01-01"})
	assert.ErrorType[*BadRequestError](t, err, "created is read-only")
	_, _, err = st.UpdateWish("WSH-0099", v, map[string]string{"priority": "low"})
	assert.ErrorIs(t, ErrNotFound, err)
}

func TestAcquireCreatesTheItemAndClosesTheWish(t *testing.T) {
	st, _ := openTestStore(t)
	w, _ := st.Wishlist()
	movies, _ := st.List("movie")

	got, err := st.Acquire("WSH-0001", w.Version, movies.Version, map[string]string{
		"original_title": "Dune: Part Two", "edition_title": "Dune: Parte dos", "formats": "4K UHD", "release_date": "2024",
	})

	require.Nil(t, err)
	assert.Equal(t, "MOV-0021", got.Item["id"])
	assert.Equal(t, "acquired", got.Wish["status"])
	assert.Equal(t, "MOV-0021", got.Wish["acquired_id"])
	assert.Equal(t, time.Now().Format("2006-01-02"), got.Wish["closed"])
	after, _ := st.List("movie")
	assert.Equal(t, got.ItemVersion, after.Version)
	wishes, _ := st.Wishlist()
	assert.Equal(t, got.WishVersion, wishes.Version)
}

func TestAcquireWritesNothingWhenSomethingIsRejected(t *testing.T) {
	st, root := openTestStore(t)
	w, _ := st.Wishlist()
	movies, _ := st.List("movie")
	files := []string{filepath.Join(root, "data", "movies.csv"), filepath.Join(root, "data", "wishlist.csv")}
	snapshot := func() []string {
		var out []string
		for _, f := range files {
			b, _ := os.ReadFile(f)
			out = append(out, string(b))
		}
		return out
	}
	before := snapshot()

	_, err := st.Acquire("WSH-0001", w.Version, movies.Version, map[string]string{"original_title": "Dune: Part Two", "formats": "4K UHD"})
	assert.ErrorType[*ValidationError](t, err, "edition_title is required for an item")

	_, err = st.Acquire("WSH-0003", w.Version, movies.Version, map[string]string{"original_title": "X", "edition_title": "X", "formats": "DVD"})
	assert.ErrorType[*ValidationError](t, err, "an acquired wish cannot be bought again")

	_, err = st.Acquire("WSH-0001", w.Version, "stale", map[string]string{"original_title": "X", "edition_title": "X", "formats": "DVD"})
	assert.ErrorIs(t, ErrConflict, err)
	_, err = st.Acquire("WSH-0001", "stale", movies.Version, map[string]string{"original_title": "X", "edition_title": "X", "formats": "DVD"})
	assert.ErrorIs(t, ErrConflict, err)
	_, err = st.Acquire("WSH-0099", w.Version, movies.Version, map[string]string{"original_title": "X", "edition_title": "X", "formats": "DVD"})
	assert.ErrorIs(t, ErrNotFound, err)

	assert.DeepEqual(t, before, snapshot())
}

func TestAcquireUsesTheMediaTypeOfTheWish(t *testing.T) {
	st, _ := openTestStore(t)
	w, _ := st.Wishlist()
	games, _ := st.List("video_game")

	got, err := st.Acquire("WSH-0002", w.Version, games.Version, map[string]string{
		"original_title": "Elden Ring", "edition_title": "Elden Ring", "formats": "Physical", "platform": "PS5",
	})

	require.Nil(t, err)
	assert.Equal(t, "GAM-0021", got.Item["id"])
}
