// Handlers for the wishlist (ADR-0022; media-shelf ADR-0019).

package api

import (
	"net/http"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/validate"
)

func (s *server) wishlist(w http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	c, err := s.st.Wishlist()
	if err != nil {
		return failure(err)
	}
	owned, err := s.ownedTitles()
	if err != nil {
		return failure(err)
	}
	withVersion(w, c.Version)
	return result.JsonOk(wishlistResponse{File: c.File, Version: c.Version, Items: c.Items,
		Owned: validate.OwnedMatches(c.Items, owned)})
}

// ownedTitles indexes every item by validate.TitleKey, to find wishes already owned.
func (s *server) ownedTitles() (map[string][]string, error) {
	sch, err := s.st.Schema()
	if err != nil {
		return nil, err
	}
	owned := map[string][]string{}
	for _, media := range sch.MediaTypeKeys() {
		c, err := s.st.List(media)
		if err != nil {
			return nil, err
		}
		for _, it := range c.Items {
			key := validate.TitleKey(media, it["original_title"])
			owned[key] = append(owned[key], it["id"])
		}
	}
	return owned, nil
}

func (s *server) createWish(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.CreateWish(ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOks(http.StatusCreated, itemResponse{Item: item, Version: v})
}

func (s *server) updateWish(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.UpdateWish(r.PathValue("id"), ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOk(itemResponse{Item: item, Version: v})
}

func (s *server) acquireWish(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body acquireBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	got, err := s.st.Acquire(r.PathValue("id"), ifMatch(r), body.ItemVersion, body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, got.WishVersion)
	return result.JsonOks(http.StatusCreated, acquireResponse{Item: got.Item, ItemVersion: got.ItemVersion,
		Wish: got.Wish, WishVersion: got.WishVersion})
}
