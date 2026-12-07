// The wishlist (media-shelf ADR-0019, media-shelf-ui ADR-0022).

package store

import (
	"fmt"

	"media-shelf-ui/internal/validate"
)

// Wishlist returns every wish, closed ones included.
func (s *Store) Wishlist() (*Collection, error) { return s.listSide(wishlistFile) }

// CreateWish appends a new wish; status, priority and created default to wanted, normal
// and today.
func (s *Store) CreateWish(version string, fields map[string]string) (Item, string, error) {
	return s.createSide(wishlistFile, version, fields)
}

// UpdateWish changes some fields of a wish. Closing it fills in today's date; making it
// wanted again clears the date and the acquired id.
func (s *Store) UpdateWish(id, version string, changes map[string]string) (Item, string, error) {
	return s.updateSide(wishlistFile, id, version, changes)
}

// Acquired is the result of Acquire: the item created and the wish closed, with the new
// version of each file.
type Acquired struct {
	Item        Item
	ItemVersion string
	Wish        Item
	WishVersion string
}

// Acquire creates the item bought from a wanted wish and closes the wish as acquired with
// its id, in one step: both are checked before either file is written, so a rejected item
// or wish leaves both files unchanged. The item goes to the media type of the wish.
func (s *Store) Acquire(wishID, wishVersion, itemVersion string, fields map[string]string) (*Acquired, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, err
	}
	if err := s.writable(sch); err != nil {
		return nil, err
	}
	sf := s.side(sch, wishlistFile)
	f, wishes, err := load(sf.path, sf.header)
	if err != nil {
		return nil, err
	}
	if wishVersion != f.Version {
		return nil, ErrConflict
	}
	var wish Item
	for _, w := range wishes {
		if w["id"] == wishID {
			wish = w
		}
	}
	if wish == nil {
		return nil, ErrNotFound
	}
	if wish["status"] != "wanted" {
		return nil, &ValidationError{[]validate.Issue{{Severity: validate.Error, ID: wishID, Field: "status",
			Message: fmt.Sprintf("status: %s is %s, only a wanted wish can be bought", wishID, wish["status"])}}}
	}
	media := wish["media_type"]
	item, err := s.prepareCreate(sch, media, itemVersion, fields)
	if err != nil {
		return nil, err
	}
	newID := item.item["id"]
	closed, err := s.prepareSideUpdate(sch, wishlistFile, wishID, wishVersion,
		map[string]string{"status": "acquired", "closed": today(), "acquired_id": newID},
		map[string]string{newID: media})
	if err != nil {
		return nil, err
	}
	iv, err := item.save()
	if err != nil {
		return nil, err
	}
	wv, err := closed.save()
	if err != nil {
		return nil, fmt.Errorf("%s was created, but %s could not be closed: %w", newID, wishID, err)
	}
	return &Acquired{Item: item.item, ItemVersion: iv, Wish: closed.item, WishVersion: wv}, nil
}
