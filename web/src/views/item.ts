// The item form in the drawer: view, edit and create rows (also from a review entry). The
// markup is in item.html (ADR-0012); the draft and what to send are in core/item.ts.

import { closeDrawer, openDrawer } from '../components/drawer.js';
import { handleWriteError } from '../components/errors.js';
import { itemImages } from '../components/images.js';
import { fieldControl } from '../components/fields.js';
import { loadReport } from '../components/status.js';
import { api, loadMedia } from '../core/api.js';
import type { Fields, Item, ItemResponse } from '../core/api-types.js';
import { $, el, toast } from '../core/dom.js';
import { changedItemFields, hasChanges, itemDraft, showsRequired } from '../core/item.js';
import { label, MEDIA_LABELS } from '../core/labels.js';
import { columns, loaded, openEntriesFor } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { currentURL, slugOf } from '../core/urls.js';

// openItem shows the form of an item, or an empty one when id is null. Options for new
// items: title (extra text for the title), prefill (initial values), onCreated(item) (awaited
// after the row is created, e.g. to link it to a review entry) and again (adds a "create and
// add another" button, for box sets).
export interface ItemOptions {
  title?: string;
  prefill?: Fields;
  onCreated?: (item: Item) => Promise<void> | void;
  again?: boolean;
}

export function openItem(media: string, id: string | null, opts: ItemOptions = {}): void {
  const data = loaded(media);
  const original = id ? data.items.find((x) => x.id === id) ?? null : null;
  if (id && !original) {
    toast(`No existe ${id}`, 'err');
    history.replaceState(null, '', `/${slugOf(media)}${location.search}`);
    state.lastURL = currentURL();
    return;
  }
  const draft = itemDraft(original, opts.prefill);
  const initial = { ...draft };
  const saveBtn = el('button', { class: 'primary', onclick: () => save(false) }, original ? 'Guardar' : 'Crear');
  const againBtn = !original && opts.again ? el('button', { onclick: () => save(true) }, 'Crear y añadir otro') : null;
  openDrawer(original ? `${original.id} · ${original.edition_title}` : `Nuevo · ${MEDIA_LABELS[media]}${opts.title ? ' ' + opts.title : ''}`,
    [],
    [saveBtn, againBtn, el('button', { onclick: () => closeDrawer() }, 'Cancelar'), el('span', { class: 'spacer' }),
      original ? el('span', { class: 'sub' }, original.reviewed === 'true' ? '✓ revisado' : 'sin revisar') : null]);
  const form = render('views/item').mount($('#drawer .body'));
  const general = form.slot('general');
  const errBoxes: Record<string, HTMLElement> = {};
  for (const col of columns(media)) {
    form.add('form', 'field', (f) => {
      errBoxes[col.name] = f.slot('error');
      f.text('label', label(media, col.name))
        .replace('control', fieldControl(media, col, draft[col.name], (val) => { draft[col.name] = val; }))
        .show('required', showsRequired(col))
        .show('help', col.name === 'reviewed');
    });
  }
  const entries = original ? openEntriesFor(original.id) : [];
  form.text('queue-title', `Pendiente en la cola de revisión (${entries.length}):`);
  for (const e of entries) form.add('queue', 'entry', (row) => row.text('link', e.id).href('link', `/queue?status=all&q=${e.id}`).text('question', e.question));
  form.show('queue', entries.length > 0);
  // images load on their own; the slot stays empty when there are none to offer
  const imagesSlot = form.slot('images');
  if (original) {
    itemImages(media, original.id).then((node) => { if (node && imagesSlot.isConnected) imagesSlot.replaceWith(node); });
  }
  state.drawerItem = original ? `${media}/${original.id}` : null;
  if (original) {
    state.current[media] = original.id;
    document.querySelectorAll('.tablewrap tr.current').forEach((r) => r.classList.remove('current'));
    document.querySelector(`.tablewrap tr[data-id="${CSS.escape(original.id)}"]`)?.classList.add('current');
  }
  state.drawerGuard = () => hasChanges(media, draft, initial);

  async function save(again: boolean): Promise<void> {
    Object.values(errBoxes).forEach((b) => (b.textContent = ''));
    general.replaceChildren();
    const fields = changedItemFields(media, draft, original);
    if (original && Object.keys(fields).length === 0) { closeDrawer(); return; }
    saveBtn.disabled = true;
    if (againBtn) againBtn.disabled = true;
    try {
      const res = original
        ? await api<ItemResponse>('PATCH', `/api/items/${media}/${original.id}`, { fields }, data.version)
        : await api<ItemResponse>('POST', `/api/items/${media}`, { fields }, data.version);
      data.version = res.version;
      if (original) Object.assign(original, res.item);
      else data.items.push(res.item);
      toast(original ? `${res.item.id} guardado` : `${res.item.id} creado`);
      state.stale = true;
      if (!original && opts.onCreated) await opts.onCreated(res.item);
      loadReport();
      if (again) { state.drawerGuard = null; openItem(media, null, opts); return; }
      closeDrawer({ force: true });
    } catch (err) {
      saveBtn.disabled = false;
      if (againBtn) againBtn.disabled = false;
      const issues = await handleWriteError(err, () => loadMedia(media));
      if (issues) {
        for (const is of issues) {
          const box = is.field ? errBoxes[is.field] : undefined;
          if (box) box.textContent = is.message;
          else general.append(el('div', { class: 'notice err' }, is.message));
        }
        if (!general.childNodes.length) general.append(el('div', { class: 'notice err' }, 'Revisa los campos marcados.'));
      }
    }
  }
}
