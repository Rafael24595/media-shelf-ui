// Command adr_0051_image_names renames the images of the items that keep the name they were
// uploaded or downloaded with, or that a replaced cover was given (former-cover.<ext>), to the
// names the application gives them since ADR-0051: <id>-<n>.<ext>.
//
//	go run . [-n] <images folder>
//
// With -n it only lists the renames. It leaves alone the covers (cover.<ext>), the images
// already named so, the photos linked from the photo folder (a hard link: their name tells
// which photo they are; not a former cover, whose name no longer does) and the removed images
// (.deleted). The numbers follow on from the
// highest an item has, in its folder or its trash, in the order the images were modified.
//
// Stop the application first: it is not told of the renames. On its next start it makes the
// thumbnails of the new names and removes those of the old ones. Nothing is overwritten: a
// name already taken stops the migration before anything is renamed.
package main

import (
	"cmp"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

const (
	coverBase     = "cover"
	deletedFolder = ".deleted"
)

var (
	idPattern     = regexp.MustCompile(`^[A-Z]+-[0-9]+$`)
	formerPattern = regexp.MustCompile(`(?i)^former-cover(-[0-9]+)*\.[a-z0-9]+$`)
)

// rename is one image to rename, in an item's folder.
type rename struct {
	dir, from, to string
}

func main() {
	dryRun := flag.Bool("n", false, "only list the renames")
	flag.Parse()
	if flag.NArg() != 1 {
		fmt.Fprintln(os.Stderr, "usage: adr_0051_image_names [-n] <images folder>")
		os.Exit(2)
	}
	renames, err := plan(flag.Arg(0))
	if err == nil && !*dryRun {
		err = apply(renames)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
	for _, r := range renames {
		fmt.Printf("%s/%s -> %s\n", filepath.Base(r.dir), r.from, r.to)
	}
	verb := "renamed"
	if *dryRun {
		verb = "to rename"
	}
	fmt.Printf("%d image(s) %s\n", len(renames), verb)
}

// plan lists the renames of every item's folder under root, checking that none would take a
// name in use.
func plan(root string) ([]rename, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}
	var all []rename
	for _, e := range entries {
		if !e.IsDir() || !idPattern.MatchString(e.Name()) {
			continue
		}
		renames, err := planItem(root, e.Name())
		if err != nil {
			return nil, fmt.Errorf("%s: %w", e.Name(), err)
		}
		all = append(all, renames...)
	}
	return all, nil
}

type candidate struct {
	name     string
	modified int64
}

func planItem(root, id string) ([]rename, error) {
	dir := filepath.Join(root, id)
	numbered := regexp.MustCompile(`(?i)^` + regexp.QuoteMeta(id) + `-([0-9]+)(-[0-9]+)?\.[a-z0-9]+$`)
	last := 0
	used := map[string]bool{}
	var todo []candidate
	for _, folder := range []string{dir, filepath.Join(root, deletedFolder, id)} {
		entries, err := os.ReadDir(folder)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
		for _, e := range entries {
			name := e.Name()
			if m := numbered.FindStringSubmatch(name); m != nil {
				if n, err := strconv.Atoi(m[1]); err == nil && n > last {
					last = n
				}
				continue
			}
			if folder != dir {
				continue // the trash: only its numbers count
			}
			used[strings.ToLower(name)] = true
			if !e.Type().IsRegular() || strings.HasPrefix(name, ".") || isCover(name) {
				continue
			}
			links, err := linkCount(filepath.Join(dir, name))
			if err != nil {
				return nil, err
			}
			if links > 1 && !formerPattern.MatchString(name) {
				continue // a photo linked from the photo folder, by its name
			}
			info, err := e.Info()
			if err != nil {
				return nil, err
			}
			todo = append(todo, candidate{name, info.ModTime().UnixNano()})
		}
	}
	slices.SortFunc(todo, func(a, b candidate) int {
		return cmp.Or(cmp.Compare(a.modified, b.modified), strings.Compare(strings.ToLower(a.name), strings.ToLower(b.name)))
	})
	var out []rename
	for _, c := range todo {
		last++
		ext := strings.ToLower(filepath.Ext(c.name))
		if ext == ".jpeg" {
			ext = ".jpg"
		}
		to := fmt.Sprintf("%s-%03d%s", id, last, ext)
		if used[strings.ToLower(to)] {
			return nil, fmt.Errorf("%s is taken", to)
		}
		out = append(out, rename{dir: dir, from: c.name, to: to})
	}
	return out, nil
}

// apply renames, checking again that no name is taken in any case, as on Windows: os.Rename
// would replace it. It checks them all before renaming any.
func apply(renames []rename) error {
	taken := map[string]bool{}
	for _, r := range renames {
		entries, err := os.ReadDir(r.dir)
		if err != nil {
			return err
		}
		for _, e := range entries {
			taken[strings.ToLower(filepath.Join(r.dir, e.Name()))] = true
		}
	}
	for _, r := range renames {
		if dst := filepath.Join(r.dir, r.to); taken[strings.ToLower(dst)] {
			return fmt.Errorf("%s is taken", dst)
		}
	}
	for _, r := range renames {
		if err := os.Rename(filepath.Join(r.dir, r.from), filepath.Join(r.dir, r.to)); err != nil {
			return err
		}
	}
	return nil
}

func isCover(name string) bool {
	return strings.EqualFold(strings.TrimSuffix(name, filepath.Ext(name)), coverBase)
}
