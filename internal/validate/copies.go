package validate

import (
	"fmt"
	"strings"

	"media-shelf-ui/internal/schema"
)

// Copies (media-shelf ADR-0022, ADR-0024): when a row has separate copies, every value of
// condition and missing_items is prefixed with its copy, the values naming the copy joined by
// "+" (DVD:3|Blu-ray+4K UHD:5; in video games, whose copies are their platforms, PS3:5).
// Without prefixes the values apply to the edition as a whole; edition_types, the kinds of
// edition, follow the same rule on their own. A second copy of the same values is numbered,
// in the prefixes only: PS3#2, DVD#2 (media-shelf ADR-0025).

// copyValue is a value of condition or missing_items with its copy, if any.
type copyValue struct {
	named bool   // written with a prefix
	copy  string // the prefix as written
	value string
}

// copyNumber splits a copy as written into its values and its number: "PS3#2" is "PS3" and 2,
// "PS3" is "PS3" and 1. ok is false when the number is not an integer from 2 without leading
// zeros.
func copyNumber(k string) (base string, n int, ok bool) {
	base, num, numbered := strings.Cut(k, "#")
	if !numbered {
		return k, 1, true
	}
	n = 0
	for i, c := range num {
		if c < '0' || c > '9' || (i == 0 && c == '0') {
			return base, 0, false
		}
		n = n*10 + int(c-'0')
		if n > 1000 {
			return base, 0, false
		}
	}
	return base, n, n >= 2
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

// checkCopies applies the rules of condition, missing_items and edition_types to a row, with or
// without copies, and in a media type whose copies are named by another column (platform,
// media-shelf ADR-0024), the rules of formats per copy.
func checkCopies(s *schema.Schema, mt *schema.MediaType, r map[string]string, add func(sev, field, msg string)) {
	byFormats := mt.CopiesByFormats()
	noun := "format"
	if !byFormats {
		noun = mt.CopiesBy
	}
	units := splitList(r[mt.CopiesBy]) // the values of the row that copies are made of
	formats := splitList(r["formats"])
	conds, missing := splitCopies(r["condition"]), splitCopies(r["missing_items"])
	example := "DVD:3"
	if !byFormats {
		example = "PS3:3"
	}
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
		add(Error, field, fmt.Sprintf("condition and missing_items: either every value names its copy (%s) or none does", example))
		return
	}

	// the copies of the row: each prefix names values of the row, once, and no value is in two
	// A numbered copy (PS3#2, ADR-0025) repeats values of the row, so it is not held to "no
	// value in two copies"; the numbers of each copy run from 2 without gaps.
	owner := map[string]string{} // value -> copy
	badCopy := map[string]bool{}
	numbered := map[string]map[int]bool{} // copy values -> their numbers from 2
	var numberedCopies []string           // as written, in the order first seen
	checkCopy := func(field, k string) bool {
		if badCopy[k] {
			return false
		}
		base, n, ok := copyNumber(k)
		if !ok {
			add(Error, field, fmt.Sprintf("%s: copy '%s' has a number that is not 2 or more", field, k))
			badCopy[k] = true
			return false
		}
		names := strings.Split(base, "+")
		seen := map[string]bool{}
		for _, f := range names {
			switch {
			case f == "" || f != strings.TrimSpace(f):
				add(Error, field, fmt.Sprintf("%s: copy '%s' has an empty %s or spaces around '+'", field, k, noun))
			case !contains(units, f):
				add(Error, field, fmt.Sprintf("%s: copy '%s' names '%s', which is not a %s of the row", field, k, f, noun))
			case seen[f]:
				add(Error, field, fmt.Sprintf("%s: copy '%s' names '%s' twice", field, k, f))
			case n == 1 && owner[f] != "" && owner[f] != k:
				add(Error, field, fmt.Sprintf("%s: '%s' is in copies '%s' and '%s'", field, f, owner[f], k))
			default:
				seen[f] = true
				if n == 1 {
					owner[f] = k
				}
				continue
			}
			badCopy[k] = true
			return false
		}
		if n > 1 {
			if numbered[base] == nil {
				numbered[base] = map[int]bool{}
			}
			if !numbered[base][n] {
				numberedCopies = append(numberedCopies, k)
			}
			numbered[base][n] = true
		}
		return true
	}
	// after every field: the numbers of a copy run from 2, and with formats per copy, every
	// numbered copy has its own
	formatsOf := map[string][]string{} // copy -> its formats, when prefixed
	defer func() {
		for _, k := range numberedCopies {
			base, n, _ := copyNumber(k)
			for m := 2; m < n; m++ {
				if !numbered[base][m] {
					add(Error, "condition", fmt.Sprintf("copies: '%s' without '%s#%d'; numbered copies run from 2 without gaps", k, base, m))
					break
				}
			}
			if !byFormats && len(formatsOf) > 0 && formatsOf[k] == nil {
				add(Error, "formats", fmt.Sprintf("formats: copy '%s' has no format; every copy needs one when they are prefixed", k))
			}
		}
	}()
	allDigital := func(fs []string) bool {
		for _, f := range fs {
			if !contains(s.Vocabularies.DigitalFormats, f) {
				return false
			}
		}
		return len(fs) > 0
	}

	// formats per copy, where formats do not name the copies (video games, ADR-0024): all
	// unprefixed (every copy) or all prefixed, every copy with its own
	if !byFormats {
		values := splitCopies(r["formats"])
		named := 0
		for _, v := range values {
			if v.named {
				named++
			}
		}
		switch {
		case named > 0 && named < len(values):
			add(Error, "formats", "formats: either every value names its copy (PS3:Physical) or none does")
		case named > 0:
			for _, v := range values {
				if !checkCopy("formats", v.copy) {
					continue
				}
				if _, twice := formatsOf[v.copy]; twice {
					add(Error, "formats", fmt.Sprintf("formats: copy '%s' is given twice; join its formats with '+'", v.copy))
					continue
				}
				fs := strings.Split(v.value, "+")
				seen := map[string]bool{}
				for _, f := range fs {
					switch {
					case !contains(mt.Formats, f):
						add(Error, "formats", fmt.Sprintf("formats: '%s' of copy '%s' not allowed in %s %s", f, v.copy, mt.File, pyList(mt.Formats)))
					case seen[f]:
						add(Error, "formats", fmt.Sprintf("formats: copy '%s' names '%s' twice", v.copy, f))
					}
					seen[f] = true
				}
				formatsOf[v.copy] = fs
			}
			for _, u := range units {
				if owner[u] == "" {
					add(Error, "formats", fmt.Sprintf("formats: %s '%s' has no format; every copy needs one when they are prefixed", noun, u))
				}
			}
		}
	}
	// copyFormats are what a copy is held in: its own formats, or every format of the row
	copyFormats := func(c copyValue) []string {
		switch {
		case byFormats && c.named:
			base, _, _ := copyNumber(c.copy)
			return strings.Split(base, "+")
		case !byFormats && c.named && formatsOf[c.copy] != nil:
			return formatsOf[c.copy]
		case !byFormats && len(formatsOf) > 0:
			return nil // the copy's own formats are not known: not judged
		}
		return formats
	}

	// digital tells an error when a value of field is on a copy held only digitally: nothing
	// physical wears or goes missing there (media-shelf ADR-0029)
	digital := func(field string, c copyValue) {
		if !allDigital(copyFormats(c)) {
			return
		}
		if !c.named {
			add(Error, field, fmt.Sprintf("%s: set on a digital-only item", field))
		} else {
			add(Error, field, fmt.Sprintf("%s: set on '%s', a digital-only copy", field, c.copy))
		}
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
		digital("condition", c)
	}

	// missing_items: from the vocabulary, not on digital-only copies; 'other' explained in notes
	other := false
	for _, m := range missing {
		if m.named && !checkCopy("missing_items", m.copy) {
			continue
		}
		digital("missing_items", m)
		applies, ok := s.Vocabularies.MissingItems[m.value]
		if !ok {
			add(Error, "missing_items", fmt.Sprintf("missing_items: '%s' not in vocabulary %s", m.value, pyList(keys(s.Vocabularies.MissingItems))))
		} else if !contains(applies, mt.Key) {
			add(Warning, "missing_items", fmt.Sprintf("missing_items: '%s' does not usually apply to %s", m.value, mt.Key))
		}
		other = other || m.value == "other"
	}
	if other && r["notes"] == "" {
		add(Error, "missing_items", "missing_items: 'other' requires an explanation in notes")
	}

	// edition_types: the kinds of edition, for the whole edition or prefixed with each copy (all
	// or none), from the vocabulary; 'other' explained in notes
	kinds := splitCopies(r["edition_types"])
	named := 0
	for _, k := range kinds {
		if k.named {
			named++
		}
	}
	if named > 0 && named < len(kinds) {
		add(Error, "edition_types", fmt.Sprintf("edition_types: either every value names its copy (%s:collectors) or none does", strings.SplitN(example, ":", 2)[0]))
		return
	}
	otherKind := false
	for _, k := range kinds {
		if k.named && !checkCopy("edition_types", k.copy) {
			continue
		}
		applies, ok := s.Vocabularies.EditionTypes[k.value]
		if !ok {
			add(Error, "edition_types", fmt.Sprintf("edition_types: '%s' not in vocabulary %s", k.value, pyList(keys(s.Vocabularies.EditionTypes))))
		} else if !contains(applies, mt.Key) {
			add(Warning, "edition_types", fmt.Sprintf("edition_types: '%s' does not usually apply to %s", k.value, mt.Key))
		}
		otherKind = otherKind || k.value == "other"
	}
	if otherKind && r["notes"] == "" {
		add(Error, "edition_types", "edition_types: 'other' requires an explanation in notes")
	}
}
