package api

import (
	"net/http"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"

	"media-shelf-ui/internal/store"
)

func wishlistServer(t *testing.T) (http.Handler, *store.Store) {
	t.Helper()
	dataDir, schemaFile := copyTestProject(t)
	st, err := store.New(dataDir, schemaFile)
	require.Nil(t, err)
	return New(st, testPhotos(t, ""), fstest.MapFS{"index.html": {Data: []byte("x")}}, Info{}, Options{}).Handler(), st
}

func TestWishlistListsTheWishesAndWhatIsOwned(t *testing.T) {
	h, st := wishlistServer(t)
	w, _ := st.Wishlist()
	rec := do(t, h, "POST", "/api/wishlist", `"`+w.Version+`"`, map[string]any{
		"fields": map[string]string{"media_type": "movie", "original_title": "forrest gump"}})
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())

	rec = do(t, h, "GET", "/api/wishlist", "", nil)

	require.Equal(t, http.StatusOK, rec.Code)
	var got wishlistResponse
	decodeJSON(t, rec, &got)
	assert.Size(t, 5, got.Items)
	assert.Equal(t, `"`+got.Version+`"`, rec.Header().Get("ETag"))
	assert.DeepEqual(t, map[string][]string{"WSH-0005": {"MOV-0003"}}, got.Owned,
		"only wanted wishes; WSH-0003 is the acquired Forrest Gump")
}

func TestWishlistCreateAndUpdate(t *testing.T) {
	h, st := wishlistServer(t)
	w, _ := st.Wishlist()

	rec := do(t, h, "POST", "/api/wishlist", `"`+w.Version+`"`, map[string]any{
		"fields": map[string]string{"media_type": "movie", "original_title": "Alien", "links": "not a url"}})
	assert.Equal(t, http.StatusUnprocessableEntity, rec.Code)

	rec = do(t, h, "POST", "/api/wishlist", `"`+w.Version+`"`, map[string]any{
		"fields": map[string]string{"media_type": "movie", "original_title": "Alien", "priority": "high"}})
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	var created itemResponse
	decodeJSON(t, rec, &created)
	assert.Equal(t, "WSH-0005", created.Item["id"])

	rec = do(t, h, "PATCH", "/api/wishlist/WSH-0005", `"`+w.Version+`"`, map[string]any{
		"fields": map[string]string{"status": "discarded"}})
	assert.Equal(t, http.StatusConflict, rec.Code, "stale version")

	rec = do(t, h, "PATCH", "/api/wishlist/WSH-0005", `"`+created.Version+`"`, map[string]any{
		"fields": map[string]string{"status": "discarded"}})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var updated itemResponse
	decodeJSON(t, rec, &updated)
	assert.Equal(t, "discarded", updated.Item["status"])
	assert.NotEmpty(t, updated.Item["closed"])
}

func TestWishlistAcquire(t *testing.T) {
	h, st := wishlistServer(t)
	w, _ := st.Wishlist()
	movies, _ := st.List("movie")
	body := map[string]any{"item_version": movies.Version, "fields": map[string]string{
		"original_title": "Dune: Part Two", "edition_title": "Dune: Parte dos", "formats": "4K UHD"}}

	rec := do(t, h, "POST", "/api/wishlist/WSH-0001/acquire", `"`+w.Version+`"`, body)

	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	var got acquireResponse
	decodeJSON(t, rec, &got)
	assert.Equal(t, "MOV-0021", got.Item["id"])
	assert.Equal(t, "MOV-0021", got.Wish["acquired_id"])
	assert.Equal(t, `"`+got.WishVersion+`"`, rec.Header().Get("ETag"))

	rec = do(t, h, "POST", "/api/wishlist/WSH-0001/acquire", `"`+got.WishVersion+`"`,
		map[string]any{"item_version": got.ItemVersion, "fields": body["fields"]})
	assert.Equal(t, http.StatusUnprocessableEntity, rec.Code, "already acquired")

	rec = do(t, h, "POST", "/api/wishlist/WSH-0099/acquire", `"`+got.WishVersion+`"`,
		map[string]any{"item_version": got.ItemVersion, "fields": body["fields"]})
	assert.Equal(t, http.StatusNotFound, rec.Code)
}
