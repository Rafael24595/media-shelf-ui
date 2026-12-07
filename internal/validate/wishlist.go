// Checks of the wishlist (media-shelf ADR-0019).

package validate

import (
	"fmt"
	"net/url"
	"sort"
	"strings"

	"media-shelf-ui/internal/schema"
)

// CheckWish validates one wishlist entry. dataIDs maps every data id to its media type; it
// may be nil to skip the acquired_id existence check.
func CheckWish(s *schema.Schema, r map[string]string, dataIDs map[string]string, file string, line int) []Issue {
	var out []Issue
	id := r["id"]
	add := func(sev, field, msg string) {
		out = append(out, Issue{Severity: sev, File: file, Line: line, ID: id, Field: field, Message: msg})
	}
	w := s.Wishlist
	for _, c := range w.Columns {
		v := r[c.Name]
		if v != strings.TrimSpace(v) {
			add(Error, c.Name, c.Name+": leading/trailing whitespace")
		}
		if c.Required && strings.TrimSpace(v) == "" {
			add(Error, c.Name, c.Name+": required field is empty")
		}
		if c.Type == "list" && v != "" {
			for _, it := range strings.Split(v, "|") {
				if it == "" || it != strings.TrimSpace(it) {
					add(Error, c.Name, fmt.Sprintf("%s: empty item or spaces around '|' in '%s'", c.Name, v))
					break
				}
			}
		}
	}
	if n, ok := idNumber(id, w.IDPrefix); !ok || n == 0 {
		add(Error, "id", fmt.Sprintf("id: '%s' must be %s-NNNN", id, w.IDPrefix))
	}
	if v := r["status"]; v != "" && !contains(w.Statuses, v) {
		add(Error, "status", fmt.Sprintf("status: '%s' not in %s", v, pyList(w.Statuses)))
	}
	if v := r["priority"]; v != "" && !contains(w.Priorities, v) {
		add(Error, "priority", fmt.Sprintf("priority: '%s' not in %s", v, pyList(w.Priorities)))
	}
	media := r["media_type"]
	mt, known := s.MediaTypes[media]
	if media != "" && !known {
		add(Error, "media_type", fmt.Sprintf("media_type: '%s' not in %s", media, pyList(keys(s.MediaTypes))))
	}
	if d := r["release_date"]; d != "" {
		if !dateRe.MatchString(d) {
			add(Error, "release_date", fmt.Sprintf("release_date: '%s' is not YYYY-MM-DD or YYYY", d))
		} else if len(d) == 10 && !validDate(d) {
			add(Error, "release_date", fmt.Sprintf("release_date: '%s' is not a real date", d))
		}
	}
	if known {
		for _, f := range splitList(r["formats"]) {
			if !contains(mt.Formats, f) {
				add(Error, "formats", fmt.Sprintf("formats: '%s' is not a format of %s %s", f, media, pyList(mt.Formats)))
			}
		}
	}
	if platforms := splitList(r["platform"]); len(platforms) > 0 {
		if media != "video_game" {
			add(Error, "platform", "platform: only for video games")
		}
		for _, p := range platforms {
			if !contains(s.Vocabularies.Platforms, p) {
				add(Error, "platform", fmt.Sprintf("platform: '%s' not in the platform vocabulary (see docs/csv-schema.md)", p))
			}
		}
	}
	for _, l := range splitList(r["links"]) {
		if !isWebURL(l) {
			add(Error, "links", fmt.Sprintf("links: '%s' is not an absolute http:// or https:// URL", l))
		}
	}
	for _, field := range []string{"created", "closed"} {
		if v := r[field]; v != "" && (!fullDateRe.MatchString(v) || !validDate(v)) {
			add(Error, field, fmt.Sprintf("%s: '%s' is not a valid YYYY-MM-DD date", field, v))
		}
	}
	status, acquired := r["status"], r["acquired_id"]
	switch status {
	case "wanted":
		if r["closed"] != "" {
			add(Error, "closed", "closed: must be empty while the wish is wanted")
		}
	case "acquired", "discarded":
		if r["closed"] == "" {
			add(Error, "closed", "closed: required when status is not 'wanted'")
		}
	}
	if status == "acquired" && acquired == "" {
		add(Error, "acquired_id", "acquired_id: required when status is 'acquired'")
	}
	if status != "acquired" && status != "" && acquired != "" {
		add(Error, "acquired_id", "acquired_id: only for an acquired wish")
	}
	if acquired != "" && dataIDs != nil {
		switch got, ok := dataIDs[acquired]; {
		case !ok:
			add(Error, "acquired_id", fmt.Sprintf("acquired_id: '%s' does not exist in the data files", acquired))
		case known && got != media:
			add(Error, "acquired_id", fmt.Sprintf("acquired_id: '%s' is not a %s (it is in %s)", acquired, media, s.MediaTypes[got].File))
		}
	}
	return out
}

// isWebURL reports whether v is an absolute http(s) URL with a host and no spaces.
func isWebURL(v string) bool {
	if strings.ContainsAny(v, " \t") {
		return false
	}
	u, err := url.Parse(v)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

// TitleKey is what two titles of the same media type are compared by to find duplicates
// between wishes and items: the media type and the title, ignoring case and surrounding
// spaces (media-shelf ADR-0019).
func TitleKey(media, title string) string {
	return media + "|" + strings.ToLower(strings.TrimSpace(title))
}

// OwnedMatches returns, for each wanted wish that matches an owned item, the ids of the
// items it matches. owned maps a TitleKey to the ids of the items with that key.
func OwnedMatches(wishes []map[string]string, owned map[string][]string) map[string][]string {
	out := map[string][]string{}
	for _, w := range wishes {
		if w["status"] != "wanted" {
			continue
		}
		if ids := owned[TitleKey(w["media_type"], w["original_title"])]; len(ids) > 0 {
			out[w["id"]] = ids
		}
	}
	return out
}

// wishDuplicates reports the wanted wishes that match an owned item or another wanted wish.
func wishDuplicates(wishes []map[string]string, lines map[string]int, owned map[string][]string, file string) []Issue {
	var out []Issue
	for id, ids := range OwnedMatches(wishes, owned) {
		out = append(out, Issue{Severity: Warning, File: file, Line: lines[id], ID: id, Field: "original_title",
			Message: fmt.Sprintf("original_title: already owned as %s; close the wish if it was bought", strings.Join(ids, ", "))})
	}
	first := map[string]string{}
	for _, w := range wishes {
		if w["status"] != "wanted" {
			continue
		}
		key := TitleKey(w["media_type"], w["original_title"])
		if prev, dup := first[key]; dup {
			out = append(out, Issue{Severity: Warning, File: file, Line: lines[w["id"]], ID: w["id"], Field: "original_title",
				Message: fmt.Sprintf("original_title: also wanted as %s", prev)})
			continue
		}
		first[key] = w["id"]
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Line < out[j].Line })
	return out
}
