package validate

import (
	"fmt"
	"strings"

	"media-shelf-ui/internal/schema"
)

// Copies (media-shelf ADR-0022): when the formats of a row are separate copies, every value of
// condition and missing_items is prefixed with its copy, the copy's formats joined by "+"
// (DVD:3|Blu-ray+4K UHD:5). Without prefixes the values apply to the edition as a whole.

// copyValue is a value of condition or missing_items with its copy, if any.
type copyValue struct {
	named bool   // written with a prefix
	copy  string // the prefix as written
	value string
}

// splitCopies reads a condition or missing_items field into its values.
func splitCopies(v string) []copyValue {
	var out []copyValue
	for _, it := range splitList(v) {
		if k, val, ok := strings.Cut(it, ":"); ok {
			out = append(out, copyValue{named: true, copy: k, value: val})
		} else {
			out = append(out, copyValue{value: it})
		}
	}
	return out
}

// checkCopies applies the rules of condition and missing_items to a row, with or without copies.
func checkCopies(s *schema.Schema, media string, r map[string]string, formats []string, add func(sev, field, msg string)) {
	conds, missing := splitCopies(r["condition"]), splitCopies(r["missing_items"])
	prefixed, plain := 0, 0
	for _, v := range append(append([]copyValue{}, conds...), missing...) {
		if v.named {
			prefixed++
		} else {
			plain++
		}
	}
	if prefixed > 0 && plain > 0 {
		field := "condition"
		if r["condition"] == "" {
			field = "missing_items"
		}
		add(Error, field, "condition and missing_items: either every value names its copy (DVD:3) or none does")
		return
	}

	// the copies of the row: each prefix names formats of the row, once, and no format is in two
	owner := map[string]string{} // format -> copy
	badCopy := map[string]bool{}
	checkCopy := func(field, k string) bool {
		if badCopy[k] {
			return false
		}
		names := strings.Split(k, "+")
		seen := map[string]bool{}
		for _, f := range names {
			switch {
			case f == "" || f != strings.TrimSpace(f):
				add(Error, field, fmt.Sprintf("%s: copy '%s' has an empty format or spaces around '+'", field, k))
			case !contains(formats, f):
				add(Error, field, fmt.Sprintf("%s: copy '%s' names '%s', which is not a format of the row", field, k, f))
			case seen[f]:
				add(Error, field, fmt.Sprintf("%s: copy '%s' names '%s' twice", field, k, f))
			case owner[f] != "" && owner[f] != k:
				add(Error, field, fmt.Sprintf("%s: '%s' is in copies '%s' and '%s'", field, f, owner[f], k))
			default:
				seen[f] = true
				owner[f] = k
				continue
			}
			badCopy[k] = true
			return false
		}
		return true
	}
	allDigital := func(fs []string) bool {
		for _, f := range fs {
			if !contains(s.Vocabularies.DigitalFormats, f) {
				return false
			}
		}
		return len(fs) > 0
	}

	// condition: one per copy, on the scale, not on digital-only copies
	condOf := map[string]bool{}
	for _, c := range conds {
		where := "condition"
		if c.named {
			if !checkCopy("condition", c.copy) {
				continue
			}
			where = fmt.Sprintf("condition of '%s'", c.copy)
			if condOf[c.copy] {
				add(Error, "condition", fmt.Sprintf("condition: copy '%s' has more than one condition", c.copy))
				continue
			}
			condOf[c.copy] = true
		} else if len(conds) > 1 {
			add(Error, "condition", fmt.Sprintf("condition: '%s' must be an integer 1-5", r["condition"]))
			break
		}
		if !contains([]string{"1", "2", "3", "4", "5"}, c.value) {
			add(Error, "condition", fmt.Sprintf("%s: '%s' must be an integer 1-5", where, c.value))
			continue
		}
		copyFormats := formats
		if c.named {
			copyFormats = strings.Split(c.copy, "+")
		}
		if allDigital(copyFormats) {
			if !c.named {
				add(Warning, "condition", "condition: set on a digital-only item")
			} else {
				add(Warning, "condition", fmt.Sprintf("condition: set on '%s', a digital-only copy", c.copy))
			}
		}
	}

	// missing_items: from the vocabulary; 'other' explained in notes
	other := false
	for _, m := range missing {
		if m.named && !checkCopy("missing_items", m.copy) {
			continue
		}
		applies, ok := s.Vocabularies.MissingItems[m.value]
		if !ok {
			add(Error, "missing_items", fmt.Sprintf("missing_items: '%s' not in vocabulary %s", m.value, pyList(keys(s.Vocabularies.MissingItems))))
		} else if !contains(applies, media) {
			add(Warning, "missing_items", fmt.Sprintf("missing_items: '%s' does not usually apply to %s", m.value, media))
		}
		other = other || m.value == "other"
	}
	if other && r["notes"] == "" {
		add(Error, "missing_items", "missing_items: 'other' requires an explanation in notes")
	}
}
