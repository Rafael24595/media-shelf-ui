# ADR-0012: HTML templates for the views

- **Status:** Accepted
- **Date:** 2026-11-15

## Context

The views build their whole markup in JavaScript with `el(tag, attrs, ...children)`
(ADR-0009). It is safe (values only ever go in as text or attributes) and has no
dependencies, but reading a view means rebuilding its page in your head from nested calls:
the owner finds the structure much harder to follow than an HTML file he could open and
review.

## Decision

1. **A view or component keeps its static markup in a sibling `.html` file**
   (`views/home.html` next to `views/home.js`, `components/lightbox.html` next to
   `components/photos.js`); a part drawn on its own (a request card, an operation, a form in
   the drawer) has a file of its own. The file is plain HTML; `data-slot="name"` marks the places the script
   fills, and a `<template data-slot="item">` inside a slot is the markup repeated for each
   element of a list.
2. **`core/template.js`** is the only code that reads them:
   - `loadTemplates(...names)` fetches them once at start-up (`main.js`, together with the
     schema), so `render(name)` is synchronous and views render as before; a name is the
     file's path under `js/` without the extension (`'views/home'`);
   - `render(name)` returns a `Fragment` over a fresh copy, filled with `text`, `href`,
     `attr`, `prop` (the state of a control: `checked`, `value`, `disabled`, `hidden`),
     `toggle` (a class), `on` (a listener), `show` (removes the slot when false), `add` (one
     copy of an item template per element), `clear` (removes those copies, to draw the list
     again), `append` (nodes built elsewhere into a slot) and `replace` (nodes built
     elsewhere in place of a placeholder slot);
   - `mount(parent)` appends the page and keeps the fragment working on it, so parts that
     change (a table, a pager) are drawn again in place; `new Fragment(element)` does the
     same for an element already taken out of its copy (the lightbox appended to the body,
     a card whose proposal loads later, the photo picker inside a form);
   - `show(name, false)` removes the element, so it goes after the other calls on that slot
     (a listener set afterwards finds no slot and throws);
   - values go in **only** with `textContent`, `setAttribute` or a DOM property (`prop`
     refuses `innerHTML` and `outerHTML`). The template files are the only HTML parsed
     (`template.innerHTML`), and they are ours, embedded in the binary; text from the CSV
     files or from reviewers is never parsed as HTML.
   - copies go where the slot's first item template is, in the order they are added, so a
     list may mix kinds of item (`value` and `value-per-media` in the summary) and markup
     around the templates stays around the list (the fixed first and last columns of the
     table header).
3. **Mistakes fail loudly:** a slot or item template that does not exist throws, so a renamed
   slot shows up the first time the view is drawn, not as a silently empty box.
4. **Item copies are marked `data-item`**, and a fragment never looks inside the items
   within it: the same slot name may be used in the page and in its items (`reviewed` in the
   totals and in each collection card) without one filling the other.
5. **What stays in JavaScript with `el()`**: the form controls (`components/fields.js`) and
   the list filters, which depend on `state.schema` at runtime and have no fixed markup;
   and pieces with hardly any markup (the drawer's frame and footer buttons, toasts, error
   notices, the navigation bar, the upload button). They are put in place with `append` or
   `replace`.
6. **CSS must not count on children positions in a list slot**: its `<template>`s are
   children too, so `:last-child`, `:first-child`, `:nth-child` and `:empty` see them. Use
   `:last-of-type` and similar, or the `hidden` property instead of `:empty`.
7. **Every view uses templates**: summary, collection list, item drawer, review queue (and
   its entry form), proposals (request card, operation, request form), photos (strip,
   lightbox, picker) and validation. Their logic moved to `core/` modules with unit tests
   (ADR-0013). Each view was checked against the previous version in a browser, step by
   step: text, URL, control states and screenshots.

ADR-0001 still holds: no third-party code, no build step. This ADR amends the frontend
conventions of ADR-0009.

## Alternatives considered

- *Keep everything in `el()`*: no change, but the readability problem stays.
- *A small template library* (lit-html, Alpine, petite-vue…): richer (bindings, loops in the
  markup), but third-party code in the browser against ADR-0001, and logic inside attributes
  that is harder to review than plain JavaScript.
- *Tagged template literals with escaping* (`html\`<li>${name}</li>\``): markup readable in
  the `.js` file, but safety depends on an escaping function being right in every context
  (attributes, URLs), and it is still HTML inside JavaScript strings.
- *`<template>` elements inside `index.html`*: no fetch, but one ever-growing file holding
  every screen, far from the script that fills it.

## Consequences

- The structure of a view can be read and changed in its `.html` file; the `.js` file only
  says where data goes.
- A view is now two files that must agree on slot names; a mismatch throws when drawn.
- One more request per template at start-up (twenty-odd, local server, negligible); a
  template missing from `loadTemplates` throws when its view is rendered.
- Conditional parts are present in the template and removed with `show(…, false)`; there is
  no logic in the markup.
- `core/template.js` is a small library of our own that grows with the views; each method
  added must be needed by a view and keep the rule that values never go in as HTML.
- Controls that are not redrawn keep their focus (the page box of the pager after Enter),
  where building them again with `el()` lost it.
- Verified on the pilot: text, links and a full-page screenshot of the summary are identical
  to the previous `el()` version.
