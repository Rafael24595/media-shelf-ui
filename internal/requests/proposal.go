// Checking a proposal against the current data and applying the operations the owner
// selected (contract media-shelf-request/1: add_row, update_row, add_entry, update_entry,
// and add_wish, update_wish since media-shelf ADR-0020; ${ref} references, from/to
// conflicts).

package requests

import (
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"media-shelf-ui/internal/store"
	"media-shelf-ui/internal/validate"
)

var refPattern = regexp.MustCompile(`\$\{([A-Za-z0-9_-]+)\}`)

func refsIn(op Operation) []string {
	var out []string
	add := func(s string) {
		for _, m := range refPattern.FindAllStringSubmatch(s, -1) {
			out = append(out, m[1])
		}
	}
	add(op.ID)
	for _, v := range op.Fields {
		add(v)
	}
	for _, c := range op.Changes {
		add(c.To)
	}
	return out
}

func resolve(s string, ids map[string]string) string {
	return refPattern.ReplaceAllStringFunc(s, func(m string) string {
		if id, ok := ids[refPattern.FindStringSubmatch(m)[1]]; ok {
			return id
		}
		return m
	})
}

// shape reports what is structurally wrong with an operation ("" if nothing).
func shape(st *store.Store, op Operation) string {
	sch, err := st.Schema()
	if err != nil {
		return err.Error()
	}
	switch op.Op {
	case "add_row":
		if sch.MediaTypes[op.Media] == nil {
			return fmt.Sprintf("unknown media type %q", op.Media)
		}
		if len(op.Fields) == 0 {
			return "add_row without fields"
		}
	case "update_row":
		if sch.MediaTypes[op.Media] == nil {
			return fmt.Sprintf("unknown media type %q", op.Media)
		}
		// photos alone link them to the row without changing it (media-shelf ADR-0027)
		if op.ID == "" || len(op.Changes) == 0 && len(op.Photos) == 0 {
			return "update_row needs id and changes or photos"
		}
	case "add_entry":
		if len(op.Fields) == 0 {
			return "add_entry without fields"
		}
	case "update_entry":
		if op.ID == "" || len(op.Changes) == 0 {
			return "update_entry needs id and changes"
		}
	case "add_wish":
		if len(op.Fields) == 0 {
			return "add_wish without fields"
		}
	case "update_wish":
		if op.ID == "" || len(op.Changes) == 0 {
			return "update_wish needs id and changes"
		}
	default:
		return fmt.Sprintf("unknown operation %q", op.Op)
	}
	return ""
}

func findItem(items []store.Item, id string) store.Item {
	for _, it := range items {
		if it["id"] == id {
			return it
		}
	}
	return nil
}

// conflicts compares the "from" values of changes with the current item.
func conflicts(item store.Item, changes map[string]Change) string {
	var bad []string
	for f, c := range changes {
		if strings.TrimSpace(item[f]) != strings.TrimSpace(c.From) {
			bad = append(bad, fmt.Sprintf("%s is now %q (proposal expected %q)", f, item[f], c.From))
		}
	}
	sort.Strings(bad)
	return strings.Join(bad, "; ")
}

// CheckAll reports, for every operation of a proposal, whether it can still be applied
// (shape and "from" values; schema validation only happens when applying). An add_row that
// repeats a row already in the data, or one added earlier in the same proposal, is reported
// as "duplicate": the store refuses it (one row per title), so it is said before applying
// (ADR-0038).
func CheckAll(st *store.Store, p *Proposal) []Check {
	out := []Check{}
	if p == nil {
		return out
	}
	cols := map[string]*store.Collection{}
	// get reads a data file by media type, the review queue ("") or the wishlist (wishlistKey)
	get := func(media string) *store.Collection {
		if c, ok := cols[media]; ok {
			return c
		}
		var c *store.Collection
		switch media {
		case "":
			c, _ = st.Queue()
		case wishlistKey:
			c, _ = st.Wishlist()
		default:
			c, _ = st.List(media)
		}
		cols[media] = c
		return c
	}
	refs := map[string]bool{}
	type added struct {
		row   store.Item
		index int
	}
	adds := map[string][]added{} // media -> the rows this proposal adds before the current one
	duplicate := func(op Operation) string {
		row := store.Item(op.Fields)
		if c := get(op.Media); c != nil {
			if it := store.DuplicateOf(c.Items, row); it != nil {
				return store.DuplicateMessage(it)
			}
		}
		for _, a := range adds[op.Media] {
			if store.DuplicateOf([]store.Item{a.row}, row) != nil {
				return fmt.Sprintf("original_title: '%s' is added by operation %d of this proposal too (one row per title)", row["original_title"], a.index+1)
			}
		}
		return ""
	}
	for i, op := range p.Operations {
		ch := Check{Index: i, Status: "ok"}
		if msg := shape(st, op); msg != "" {
			ch.Status, ch.Message = "invalid", msg
		} else {
			for _, r := range refsIn(op) {
				if !refs[r] {
					ch.Status, ch.Message = "invalid", fmt.Sprintf("refers to ${%s}, not defined by an earlier operation", r)
				}
			}
		}
		if ch.Status == "ok" && (op.Op == "update_row" || op.Op == "update_entry" || op.Op == "update_wish") && !refPattern.MatchString(op.ID) {
			media := op.Media
			switch op.Op {
			case "update_entry":
				media = ""
			case "update_wish":
				media = wishlistKey
			}
			c := get(media)
			if c == nil {
				ch.Status, ch.Message = "invalid", "cannot read the data"
			} else if item := findItem(c.Items, op.ID); item == nil {
				ch.Status, ch.Message = "conflict", op.ID+" does not exist"
			} else if msg := conflicts(item, op.Changes); msg != "" {
				ch.Status, ch.Message = "conflict", msg
			}
		}
		if ch.Status == "ok" && (op.Op == "add_row" || op.Op == "update_row") && len(refsIn(op)) == 0 {
			if msg := rowProblems(st, op, get(op.Media)); msg != "" {
				ch.Status, ch.Message = "invalid", msg
			}
		}
		if ch.Status == "ok" && op.Op == "add_row" {
			if msg := duplicate(op); msg != "" {
				ch.Status, ch.Message = "duplicate", msg
			}
			adds[op.Media] = append(adds[op.Media], added{op.Fields, i})
		}
		if ch.Status == "ok" && (op.Op == "add_wish" || op.Op == "update_wish") && len(refsIn(op)) == 0 {
			if msg := wishProblems(st, op, get(wishlistKey)); msg != "" {
				ch.Status, ch.Message = "invalid", msg
			}
		}
		if op.Ref != "" {
			refs[op.Ref] = true
		}
		out = append(out, ch)
	}
	return out
}

// rowProblems validates the row an add_row or update_row would produce against the schema
// (errors only), so the owner sees them before applying.
func rowProblems(st *store.Store, op Operation, c *store.Collection) string {
	sch, err := st.Schema()
	if err != nil || c == nil {
		return ""
	}
	row := map[string]string{}
	if op.Op == "update_row" {
		item := findItem(c.Items, op.ID)
		if item == nil {
			return ""
		}
		for k, v := range item {
			row[k] = v
		}
		for k, ch := range op.Changes {
			row[k] = strings.TrimSpace(ch.To)
		}
	} else {
		for _, h := range sch.Header(op.Media) {
			row[h] = strings.TrimSpace(op.Fields[h])
		}
		if row["consumed"] == "" {
			row["consumed"] = "false"
		}
		row["id"] = sch.MediaTypes[op.Media].IDPrefix + "-9999"
	}
	row["reviewed"] = unreviewed // as applying leaves it
	msgs := []string{}
	for _, is := range validate.CheckRow(sch, op.Media, row, "", 0) {
		if is.Severity == validate.Error {
			msgs = append(msgs, is.Message)
		}
	}
	return strings.Join(msgs, "; ")
}

// wishlistKey names the wishlist among the collections CheckAll reads (media types and "",
// the review queue, are the others).
const wishlistKey = "#wishlist"

// wishProblems validates the wish an add_wish or update_wish would produce against the
// wishlist's rules (errors only), with the defaults and closing date the store would add.
func wishProblems(st *store.Store, op Operation, c *store.Collection) string {
	sch, err := st.Schema()
	if err != nil || c == nil {
		return ""
	}
	wish := map[string]string{}
	if op.Op == "update_wish" {
		item := findItem(c.Items, op.ID)
		if item == nil {
			return ""
		}
		for k, v := range item {
			wish[k] = v
		}
		for k, ch := range op.Changes {
			wish[k] = strings.TrimSpace(ch.To)
		}
	} else {
		for _, h := range sch.WishlistHeader() {
			wish[h] = strings.TrimSpace(op.Fields[h])
		}
		for k, v := range map[string]string{"status": "wanted", "priority": "normal", "created": time.Now().Format("2006-01-02")} {
			if wish[k] == "" {
				wish[k] = v
			}
		}
		wish["id"] = sch.Wishlist.IDPrefix + "-9999"
	}
	if wish["status"] == "wanted" {
		wish["closed"], wish["acquired_id"] = "", ""
	} else if wish["closed"] == "" {
		wish["closed"] = time.Now().Format("2006-01-02")
	}
	ids, err := st.DataIDs()
	if err != nil {
		return ""
	}
	msgs := []string{}
	for _, is := range validate.CheckWish(sch, wish, ids, "", 0) {
		if is.Severity == validate.Error {
			msgs = append(msgs, is.Message)
		}
	}
	return strings.Join(msgs, "; ")
}

// Apply applies the selected operations of a proposed request, in order, and marks it
// applied (operations not selected are recorded as not_selected). Each operation is
// validated by the store; a failing one does not stop the others, but operations that refer
// to a row it should have created are skipped.
func (b *Box) Apply(st *store.Store, id string, selected []int, note string, hooks Hooks) (*Request, error) {
	r, err := b.Get(id)
	if err != nil {
		return nil, err
	}
	if r.Problem != "" {
		return nil, &store.BadRequestError{Msg: r.Problem}
	}
	if r.Status != Proposed || r.Proposal == nil {
		return nil, &store.BadRequestError{Msg: "only proposed requests can be applied (status " + r.Status + ")"}
	}
	want := map[int]bool{}
	for _, i := range selected {
		want[i] = true
	}
	ids := map[string]string{}
	results := []Result{}
	for i, op := range r.Proposal.Operations {
		res := Result{Index: i}
		switch {
		case !want[i]:
			res.Status = "not_selected"
		case shape(st, op) != "":
			res.Status, res.Message = "invalid", shape(st, op)
		default:
			missing := ""
			for _, ref := range refsIn(op) {
				if _, ok := ids[ref]; !ok {
					missing = ref
				}
			}
			if missing != "" {
				res.Status, res.Message = "skipped", fmt.Sprintf("depends on ${%s}, which was not created", missing)
			} else {
				res = applyOne(st, op, ids, hooks)
				res.Index = i
				if res.Status == "applied" && (op.Op == "add_row" || op.Op == "update_row") && hooks.RowApplied != nil {
					hooks.RowApplied(op, res.ID)
				}
				if res.Status == "applied" && op.Ref != "" {
					ids[op.Ref] = res.ID
				}
			}
		}
		results = append(results, res)
	}
	review := Review{At: time.Now().Format(time.RFC3339), Note: note, Results: results}
	if err := b.update(id, map[string]any{"status": Applied, "review": review}); err != nil {
		return nil, err
	}
	return b.Get(id)
}

// unreviewed is what a proposal leaves in a row's reviewed mark: false, whatever it says. A
// row the owner did not change by hand has to be checked again (ADR-0036), and only the
// owner marks it reviewed.
const unreviewed = "false"

func applyOne(st *store.Store, op Operation, ids map[string]string, hooks Hooks) Result {
	fields := map[string]string{}
	for k, v := range op.Fields {
		fields[k] = resolve(v, ids)
	}
	changes := map[string]string{}
	for k, c := range op.Changes {
		changes[k] = resolve(c.To, ids)
	}
	switch op.Op {
	case "add_row":
		fields["reviewed"] = unreviewed
	case "update_row":
		if len(changes) > 0 {
			changes["reviewed"] = unreviewed
		}
	}
	target := resolve(op.ID, ids)
	fail := func(err error) Result {
		var ve *store.ValidationError
		var be *store.BadRequestError
		switch {
		case errors.As(err, &ve):
			msgs := []string{}
			for _, is := range ve.Issues {
				msgs = append(msgs, is.Message)
			}
			return Result{Status: "invalid", Message: strings.Join(msgs, "; ")}
		case errors.As(err, &be):
			return Result{Status: "invalid", Message: be.Msg}
		case errors.Is(err, store.ErrNotFound):
			return Result{Status: "conflict", Message: target + " does not exist"}
		default:
			return Result{Status: "invalid", Message: err.Error()}
		}
	}
	switch op.Op {
	case "add_row":
		c, err := st.List(op.Media)
		if err != nil {
			return fail(err)
		}
		item, _, err := st.Create(op.Media, c.Version, fields)
		if err != nil {
			return fail(err)
		}
		return Result{Status: "applied", ID: item["id"]}
	case "update_row":
		c, err := st.List(op.Media)
		if err != nil {
			return fail(err)
		}
		item := findItem(c.Items, target)
		if item == nil {
			return Result{Status: "conflict", Message: target + " does not exist"}
		}
		if !refPattern.MatchString(op.ID) {
			if msg := conflicts(item, op.Changes); msg != "" {
				return Result{Status: "conflict", Message: msg}
			}
		}
		// only photos: the row stays as it is, reviewed mark included; RowApplied links them
		// (media-shelf ADR-0027)
		if len(changes) == 0 {
			return Result{Status: "applied", ID: target}
		}
		if _, _, err := st.Update(op.Media, target, c.Version, changes); err != nil {
			return fail(err)
		}
		return Result{Status: "applied", ID: target}
	case "add_entry":
		q, err := st.Queue()
		if err != nil {
			return fail(err)
		}
		item, _, err := st.CreateQueue(q.Version, fields)
		if err != nil {
			return fail(err)
		}
		return Result{Status: "applied", ID: item["id"]}
	case "update_entry":
		q, err := st.Queue()
		if err != nil {
			return fail(err)
		}
		item := findItem(q.Items, target)
		if item == nil {
			return Result{Status: "conflict", Message: target + " does not exist"}
		}
		if !refPattern.MatchString(op.ID) {
			if msg := conflicts(item, op.Changes); msg != "" {
				return Result{Status: "conflict", Message: msg}
			}
		}
		updated, _, err := st.UpdateQueue(target, q.Version, changes)
		if err != nil {
			return fail(err)
		}
		if hooks.EntryUpdated != nil {
			hooks.EntryUpdated(updated)
		}
		return Result{Status: "applied", ID: target}
	case "add_wish":
		w, err := st.Wishlist()
		if err != nil {
			return fail(err)
		}
		item, _, err := st.CreateWish(w.Version, fields)
		if err != nil {
			return fail(err)
		}
		return Result{Status: "applied", ID: item["id"]}
	case "update_wish":
		w, err := st.Wishlist()
		if err != nil {
			return fail(err)
		}
		item := findItem(w.Items, target)
		if item == nil {
			return Result{Status: "conflict", Message: target + " does not exist"}
		}
		if !refPattern.MatchString(op.ID) {
			if msg := conflicts(item, op.Changes); msg != "" {
				return Result{Status: "conflict", Message: msg}
			}
		}
		if _, _, err := st.UpdateWish(target, w.Version, changes); err != nil {
			return fail(err)
		}
		return Result{Status: "applied", ID: target}
	}
	return Result{Status: "invalid", Message: "unknown operation " + op.Op}
}
