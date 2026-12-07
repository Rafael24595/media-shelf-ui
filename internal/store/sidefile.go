// Side files: files with their own definition in the schema that are not media types, the
// review queue and the wishlist (media-shelf ADR-0019). Both are read, created and updated
// the same way; what differs is described by a sideFile.

package store

import (
	"path/filepath"
	"strings"
	"time"

	"media-shelf-ui/internal/schema"
	"media-shelf-ui/internal/validate"
)

type sideKind int

const (
	queueFile sideKind = iota
	wishlistFile
)

// sideFile describes one side file for the generic functions below.
type sideFile struct {
	path     string
	header   []string
	prefix   string
	readOnly []string          // fields an update cannot change
	defaults map[string]string // values given to empty fields of a new entry
	// settle derives fields from the others after a create or update (the closing date).
	settle func(e Item, today string)
	check  func(e Item, dataIDs map[string]string, file string, line int) []validate.Issue
}

func (s *Store) side(sch *schema.Schema, kind sideKind) sideFile {
	switch kind {
	case wishlistFile:
		w := sch.Wishlist
		return sideFile{
			path:     filepath.Join(s.DataDir, w.File),
			header:   sch.WishlistHeader(),
			prefix:   w.IDPrefix,
			readOnly: []string{"id", "created"},
			defaults: map[string]string{"status": "wanted", "priority": "normal"},
			settle: func(e Item, today string) {
				if e["status"] == "wanted" {
					e["closed"], e["acquired_id"] = "", ""
				} else if e["closed"] == "" {
					e["closed"] = today
				}
			},
			check: func(e Item, ids map[string]string, file string, line int) []validate.Issue {
				return validate.CheckWish(sch, e, ids, file, line)
			},
		}
	default:
		q := sch.ReviewQueue
		return sideFile{
			path:     filepath.Join(s.DataDir, q.File),
			header:   sch.QueueHeader(),
			prefix:   q.IDPrefix,
			readOnly: []string{"id", "created"},
			defaults: map[string]string{"status": "open"},
			settle: func(e Item, today string) {
				if e["status"] == "open" {
					e["resolved"] = ""
				} else if e["resolved"] == "" {
					e["resolved"] = today
				}
			},
			check: func(e Item, ids map[string]string, file string, line int) []validate.Issue {
				exists := make(map[string]bool, len(ids))
				for id := range ids {
					exists[id] = true
				}
				return validate.CheckQueueEntry(sch, e, exists, file, line)
			},
		}
	}
}

func today() string { return time.Now().Format("2006-01-02") }

// DataIDs maps the id of every row of every data file to its media type.
func (s *Store) DataIDs() (map[string]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, err
	}
	return s.dataIDs(sch)
}

// dataIDs maps the id of every row of every data file to its media type.
func (s *Store) dataIDs(sch *schema.Schema) (map[string]string, error) {
	ids := map[string]string{}
	for _, media := range sch.MediaTypeKeys() {
		path, _ := s.mediaPath(sch, media)
		_, items, err := load(path, sch.Header(media))
		if err != nil {
			return nil, err
		}
		for _, it := range items {
			ids[it["id"]] = media
		}
	}
	return ids, nil
}

func (s *Store) listSide(kind sideKind) (*Collection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, err
	}
	sf := s.side(sch, kind)
	f, items, err := load(sf.path, sf.header)
	if err != nil {
		return nil, err
	}
	return &Collection{File: filepath.Base(sf.path), Version: f.Version, Items: items}, nil
}

func (s *Store) createSide(kind sideKind, version string, fields map[string]string) (Item, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, "", err
	}
	if err := s.writable(sch); err != nil {
		return nil, "", err
	}
	sf := s.side(sch, kind)
	if err := checkFields(sf.header, fields, "id"); err != nil {
		return nil, "", err
	}
	f, items, err := load(sf.path, sf.header)
	if err != nil {
		return nil, "", err
	}
	if version != f.Version {
		return nil, "", ErrConflict
	}
	item := Item{}
	for _, h := range sf.header {
		item[h] = strings.TrimSpace(fields[h])
	}
	for k, v := range sf.defaults {
		if item[k] == "" {
			item[k] = v
		}
	}
	if item["created"] == "" {
		item["created"] = today()
	}
	item["id"] = nextID(items, sf.prefix)
	sf.settle(item, today())
	ids, err := s.dataIDs(sch)
	if err != nil {
		return nil, "", err
	}
	if issues := errorsOnly(sf.check(item, ids, filepath.Base(sf.path), len(items)+2)); len(issues) > 0 {
		return nil, "", &ValidationError{issues}
	}
	v, err := save(sf.path, sf.header, append(items, item))
	if err != nil {
		return nil, "", err
	}
	return item, v, nil
}

func (s *Store) updateSide(kind sideKind, id, version string, changes map[string]string) (Item, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sch, err := s.Schema()
	if err != nil {
		return nil, "", err
	}
	if err := s.writable(sch); err != nil {
		return nil, "", err
	}
	w, err := s.prepareSideUpdate(sch, kind, id, version, changes, nil)
	if err != nil {
		return nil, "", err
	}
	v, err := w.save()
	if err != nil {
		return nil, "", err
	}
	return w.item, v, nil
}

// prepareSideUpdate checks the changes to an entry and returns the file with them applied,
// without writing it. extraIDs are data ids that do not exist yet but will be written with
// it (an item being created). The caller holds the lock.
func (s *Store) prepareSideUpdate(sch *schema.Schema, kind sideKind, id, version string, changes map[string]string,
	extraIDs map[string]string) (*pendingWrite, error) {
	sf := s.side(sch, kind)
	if err := checkFields(sf.header, changes, sf.readOnly...); err != nil {
		return nil, err
	}
	f, items, err := load(sf.path, sf.header)
	if err != nil {
		return nil, err
	}
	if version != f.Version {
		return nil, ErrConflict
	}
	idx := -1
	for i, it := range items {
		if it["id"] == id {
			idx = i
		}
	}
	if idx < 0 {
		return nil, ErrNotFound
	}
	updated := Item{}
	for k, v := range items[idx] {
		updated[k] = v
	}
	for k, v := range changes {
		updated[k] = strings.TrimSpace(v)
	}
	sf.settle(updated, today())
	ids, err := s.dataIDs(sch)
	if err != nil {
		return nil, err
	}
	for k, v := range extraIDs {
		ids[k] = v
	}
	if issues := errorsOnly(sf.check(updated, ids, filepath.Base(sf.path), idx+2)); len(issues) > 0 {
		return nil, &ValidationError{issues}
	}
	items[idx] = updated
	return &pendingWrite{path: sf.path, header: sf.header, items: items, item: updated}, nil
}

// Queue returns all review queue entries.
func (s *Store) Queue() (*Collection, error) { return s.listSide(queueFile) }

// CreateQueue appends a new open review queue entry.
func (s *Store) CreateQueue(version string, fields map[string]string) (Item, string, error) {
	return s.createSide(queueFile, version, fields)
}

// UpdateQueue changes some fields of a review queue entry. Closing an entry without a
// resolved date fills in today's date; reopening it clears the date.
func (s *Store) UpdateQueue(id, version string, changes map[string]string) (Item, string, error) {
	return s.updateSide(queueFile, id, version, changes)
}
