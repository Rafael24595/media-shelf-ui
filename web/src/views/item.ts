// The item form in the drawer: view, edit and create rows (also from a review entry). The
// markup is in item.html (ADR-0012); the draft and what to send are in core/item.ts.

import { isFuture } from '../core/dates.js';
import { closeDrawer, openDrawer } from '../components/drawer.js';
import { handleWriteError } from '../components/errors.js';
import { copiesEditor } from '../components/copies.js';
import { itemImages } from '../components/images.js';
import { fieldControl } from '../components/fields.js';
import { loadReport } from '../components/status.js';
import { api, loadMedia } from '../core/api.js';
import type { Column, Fields, Item, ItemResponse } from '../core/api-types.js';
import { $, el, list, toast, todayISO } from '../core/dom.js';
import { changedItemFields, formSections, hasChanges, itemDraft, showsRequired } from '../core/item.js';
import { label, MEDIA_LABELS } from '../core/labels.js';
import { columns, copiesBy, loaded, openEntriesFor, vocab } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { currentURL, detailHref, slugOf } from '../core/urls.js';
import { shownTitle } from '../core/titles.js';

// openItem shows the form of an item, or an empty one when id is null. Options for new
// items: title (extra text for the title), prefill (initial values), onCreated(item) (awaited
// after the row is created, e.g. to link it to a review entry), again (adds a "create and
// add another" button, for box sets) and create (sends the new row instead of the usual
// POST, given the fields and the file version, e.g. buying a wish: ADR-0022).
export interface ItemOptions {
  title?: string;
  prefill?: Fields;
  onCreated?: (item: Item) => Promise<void> | void;
  again?: boolean;
  create?: (fields: Fields, version: string) => Promise<ItemResponse>;
}

// IMAGES_WAIT is how long an item's form waits for its images before showing without them.
const IMAGES_WAIT = 400;

export function openItem(media: string, id: string | null, opts: ItemOptions = {}): void {
  const data = loaded(media);
  const original = id ? data.items.find((x) => x.id === id) ?? null : null;
  if (id && !original) {
    toast(`${id} does not exist`, 'err');
    history.replaceState(null, '', `/${slugOf(media)}${location.search}`);
    state.lastURL = currentURL();
    return;
  }
  const draft = itemDraft(original, opts.prefill);
  const initial = { ...draft };
  const saveBtn = el('button', { class: 'primary', onclick: () => save(false) }, original ? 'Save' : 'Create');
  const againBtn = !original && opts.again ? el('button', { onclick: () => save(true) }, 'Create and add another') : null;
  // saving and marking the row reviewed at once, as one write, for the owner checking it
  // against the copy in hand; only while it is not reviewed (media-shelf ADR-0023)
  const reviewedBtn = original?.reviewed === 'true' ? null
    : el('button', { title: 'Save the changes and mark the row reviewed: checked against your copy', onclick: () => save(false, true) }, original ? 'Save as reviewed' : 'Create as reviewed');
  openDrawer(original ? `${original.id} · ${shownTitle(original, media)}` : `New · ${MEDIA_LABELS[media]}${opts.title ? ' ' + opts.title : ''}`,
    [],
    [saveBtn, reviewedBtn, againBtn, el('button', { onclick: () => closeDrawer() }, 'Cancel'), el('span', { class: 'spacer' }),
      original ? el('span', { class: 'sub' }, original.reviewed === 'true' ? '✓ reviewed' : 'not reviewed') : null,
      // its page (ADR-0054), unless the form is open over it
      original && location.pathname !== detailHref(media, original.id) ? el('a', { href: detailHref(media, original.id), class: 'drawer-view', title: "Open the item's page" }, 'View') : null]);
  const form = render('views/item').mount($('#drawer .body'));
  const general = form.slot('general');
  const errBoxes: Record<string, HTMLElement> = {};
  const copies = copiesEditor(media, draft, columns(media), vocab(columns(media).find((c) => c.name === 'formats')!, media) ?? []);
  const unitField = copiesBy(media);
  // what names the copies (the formats, or a game's platforms): removing those of a copy that
  // records something is confirmed first, and cancelling draws the control again with the
  // values it had (media-shelf ADR-0022, ADR-0024)
  const unitsControl = (col: Column, value: string | undefined): HTMLElement => {
    const control = fieldControl(media, col, value, (val) => {
      const warning = copies.removalWarning(list(val));
      if (warning && !confirm(warning)) { control.replaceWith(unitsControl(col, draft[unitField])); return; }
      draft[unitField] = val;
      copies.refresh();
    });
    return control;
  };
  for (const section of formSections(media)) {
    // the Copy section is the copies editor, with its own heading (media-shelf ADR-0022)
    if (section.title === 'Copy') {
      form.add('form', 'block', (b) => b.replace('body', copies.root));
      for (const col of section.columns) errBoxes[col.name] = copies.errors;
      continue;
    }
    form.add('form', 'section', (s) => s.text('title', section.title));
    for (const col of section.columns) {
      form.add('form', 'field', (f) => {
        errBoxes[col.name] = f.slot('error');
        f.text('label', label(media, col.name))
          .replace('control', col.name === unitField ? unitsControl(col, draft[unitField]) : fieldControl(media, col, draft[col.name], (val) => { draft[col.name] = val; }))
          .show('required', showsRequired(col))
          .show('help', col.name === 'reviewed');
      });
    }
  }
  const entries = original ? openEntriesFor(original.id) : [];
  form.text('queue-title', `Pending in the review queue (${entries.length}):`);
  for (const e of entries) form.add('queue', 'entry', (row) => row.text('link', e.id).href('link', `/queue?status=all&q=${e.id}`).text('question', e.question));
  form.show('queue', entries.length > 0);
  // images load on their own; the slot stays empty when there are none to offer. The section
  // goes above the fields: put in once they show, it would move them, and a list opened in
  // the meantime closes as its field moves. So the form shows once it is in, or after
  // IMAGES_WAIT when it takes longer.
  const imagesSlot = form.slot('images');
  if (original) {
    const body = $('#drawer .body');
    body.style.visibility = 'hidden';
    const show = () => { body.style.visibility = ''; };
    const late = setTimeout(show, IMAGES_WAIT);
    itemImages(media, original.id)
      .then((node) => { if (node && imagesSlot.isConnected) imagesSlot.replaceWith(node); })
      .finally(() => { clearTimeout(late); show(); });
  }
  state.drawerItem = original ? `${media}/${original.id}` : null;
  if (original) {
    state.current[media] = original.id;
    // its row, or its card in the grid of covers (ADR-0048), shows it is the one open
    document.querySelectorAll('.tablewrap .current').forEach((r) => r.classList.remove('current'));
    document.querySelector(`.tablewrap [data-id="${CSS.escape(original.id)}"]`)?.classList.add('current');
  }
  state.drawerGuard = () => hasChanges(media, draft, initial);

  async function save(again: boolean, reviewed = false): Promise<void> {
    Object.values(errBoxes).forEach((b) => (b.textContent = ''));
    general.replaceChildren();
    const wasReviewed = draft.reviewed;
    if (reviewed) draft.reviewed = 'true';
    const fields = changedItemFields(media, draft, original);
    if (original && Object.keys(fields).length === 0) { closeDrawer(); return; }
    // a day not yet come is no date it was consumed: not sent; the field says it (ADR-0077)
    if (isFuture((draft.consumed_on ?? '').trim(), todayISO())) {
      document.querySelector<HTMLElement>('#drawer .date-field input[aria-invalid="true"]')?.focus();
      if (reviewed) draft.reviewed = wasReviewed ?? '';
      return;
    }
    // unmarked, the date it was consumed goes with it: said first (ADR-0063)
    if (original?.consumed === 'true' && draft.consumed !== 'true' && original.consumed_on
      && !confirm(`${label(media, 'consumed_on')} ${original.consumed_on} will be cleared.`)) {
      if (reviewed) draft.reviewed = wasReviewed ?? '';
      return;
    }
    const buttons = [saveBtn, reviewedBtn, againBtn].filter((b): b is HTMLButtonElement => b !== null);
    buttons.forEach((b) => (b.disabled = true));
    try {
      const res = original
        ? await api<ItemResponse>('PATCH', `/api/items/${media}/${original.id}`, { fields }, data.version)
        : opts.create
          ? await opts.create(fields, data.version)
          : await api<ItemResponse>('POST', `/api/items/${media}`, { fields }, data.version);
      data.version = res.version;
      if (original) Object.assign(original, res.item);
      else data.items.push(res.item);
      toast(`${res.item.id} ${original ? 'saved' : 'created'}${reviewed ? ' and marked reviewed' : ''}`);
      state.stale = true;
      if (!original && opts.onCreated) await opts.onCreated(res.item);
      loadReport();
      if (again) { state.drawerGuard = null; openItem(media, null, opts); return; }
      closeDrawer({ force: true });
    } catch (err) {
      if (reviewed) draft.reviewed = wasReviewed ?? ''; // not saved: the form still says what it did
      buttons.forEach((b) => (b.disabled = false));
      const issues = await handleWriteError(err, () => loadMedia(media));
      if (issues) {
        for (const is of issues) {
          const box = is.field ? errBoxes[is.field] : undefined;
          if (box) box.textContent = is.message;
          else general.append(el('div', { class: 'notice err' }, is.message));
        }
        if (!general.childNodes.length) general.append(el('div', { class: 'notice err' }, 'Check the marked fields.'));
      }
    }
  }
}
