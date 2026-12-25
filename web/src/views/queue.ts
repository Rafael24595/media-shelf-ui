// Review queue (/queue): entries with their photos (one may be in several, ADR-0027),
// editing, adding rows from an entry, resolving, and photos in review/ not assigned yet. The markup is in queue.html and
// queue-entry.html (ADR-0012); filters, photo matching and the form's draft are in
// core/queue.ts.

import { closeDrawer, openDrawer } from '../components/drawer.js';
import { handleWriteError } from '../components/errors.js';
import { chipEditor } from '../components/fields.js';
import { dropTarget, photoPicker, photoStrip, uploadButton, uploadPhotos, type LightboxTools } from '../components/photos.js';
import { loadReport } from '../components/status.js';
import { api, loadMedia, loadPhotos, loadQueue } from '../core/api.js';
import type { Fields, Item, ItemResponse, ReviewedResponse } from '../core/api-types.js';
import { $, el, list, redrawInPlace, toast, valueOf } from '../core/dom.js';
import { forget, keep } from '../core/drafts.js';
import { MEDIA_LABELS, MEDIA_SINGULAR, plural, REASON_LABELS, STATUS_LABELS } from '../core/labels.js';
import { canNotify, loaded, mediaKeys, queueFile, schema } from '../core/model.js';
import {
  changedFields, entriesFor, entryDraft, entryOption, entryPhotos, filterEntries, focusEntry, freshPhotos, groupByMedia,
  othersPhotos, parseQueue, photosToUnbind, queueQuery, relatedRows, reviewAndResolveLabel, sharedMark, sharedWith, unassignedPhotos,
  unreviewedRelated, withPhoto,
} from '../core/queue.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';
import { itemHref, setURL } from '../core/urls.js';
import { openItem } from './item.js';
import { renderNav } from './nav.js';
import { requestForm } from './proposals.js';
import { shownTitle } from '../core/titles.js';

// ALSO_SHOWN is how many other entries of a photo the viewer's bar names before listing the
// rest apart (ADR-0027).
const ALSO_SHOWN = 3;

// options fills a select from [value, text] pairs, choosing selected
function options(fragment: Fragment, select: string, pairs: [value: string, text: string][], selected: string): void {
  for (const [value, text] of pairs) {
    fragment.add(select, 'option', (o) => o.attr('option', 'value', value).text('option', text).prop('option', 'selected', value === selected));
  }
}

export function renderQueue(): void {
  const items = queueFile().items;
  const qstate = parseQueue(new URLSearchParams(location.search));
  const focusId = focusEntry(qstate.q);
  const reasons = schema().review_queue.reasons;
  const page = render('views/queue').mount($('#view'));

  page.prop('search', 'value', qstate.q).on('search', 'input', (e) => { qstate.q = valueOf(e); draw(); })
    .on('new', 'click', () => entryForm(null));
  options(page, 'status', Object.entries(STATUS_LABELS), qstate.status);
  options(page, 'reason', Object.keys(reasons).map((k): [string, string] => [k, REASON_LABELS[k] || k]), qstate.reason);
  options(page, 'media', mediaKeys().map((k): [string, string] => [k, MEDIA_LABELS[k] || k]), qstate.media);
  for (const key of ['status', 'reason', 'media'] as const) page.on(key, 'change', (e) => { qstate[key] = valueOf(e); draw(); });

  // draw shows the entries again (after a filter, an edit, an upload), keeping the reader's
  // place: the scroll and the control they were using.
  function draw(): void {
    setURL('/queue' + queueQuery(qstate), false);
    redrawInPlace([page.slot('unassigned'), page.slot('entries')], () => {
      drawUnassigned();
      const rows = filterEntries(items, qstate);
      page.clear('entries');
      if (!rows.length) page.add('entries', 'empty', () => {});
      for (const e of rows) page.add('entries', 'entry', (card) => fillCard(card, e));
    });
  }

  function drawUnassigned(): void {
    const names = unassignedPhotos(items);
    page.clear('unassigned');
    if (!names.length) return;
    const open = items.filter((e) => e.status === 'open');
    page.add('unassigned', 'panel', (panel) => {
      panel.text('title', `Review photos not assigned (${names.length})`);
      for (const n of names) {
        panel.add('photos', 'photo', (photo) => {
          const pick = photo.slot<HTMLSelectElement>('entry');
          const strip = photoStrip([n], new Set(), { tools: photoTools('') });
          photo.replace('strip', ...(strip ? [strip] : [])).text('name', n).attr('entry', 'aria-label', 'Entry for ' + n);
          options(photo, 'entry', open.map((e): [string, string] => [e.id, entryOption(e)]), '');
          photo.on('assign', 'click', async () => {
            const e = items.find((x) => x.id === pick.value);
            if (!e) { toast('Choose the entry the photo belongs to.', 'err'); return; }
            if (await patchEntry(e, { photo: [...list(e.photo), n].join('|') })) toast(`${n} assigned to ${e.id}`);
          });
        });
      }
    });
  }

  function fillCard(card: Fragment, e: Item): void {
    const isOpen = e.status === 'open';
    const fresh = isOpen ? freshPhotos(e) : [];
    const related = relatedRows(e);
    const strip = photoStrip([...list(e.photo), ...fresh], new Set(fresh), {
      mark: (n) => sharedMark(sharedWith(n, items, e.id)),
      tools: photoTools(e.id),
    });
    card.attr('card', 'id', e.id)
      .text('id', e.id)
      .text('status', (e.status && STATUS_LABELS[e.status]) || e.status).toggle('status', isOpen ? 'warn' : 'ok', true)
      .text('reason', (e.reason && REASON_LABELS[e.reason]) || e.reason).attr('reason', 'title', (e.reason && reasons[e.reason]) ?? '')
      .text('media', (e.media_type && MEDIA_LABELS[e.media_type]) || e.media_type).show('media', Boolean(e.media_type))
      .text('dates', `created ${e.created}${e.resolved ? ' · closed ' + e.resolved : ''}`)
      .on('edit', 'click', () => entryForm(e)).show('edit', isOpen) // on() first: show() may remove it
      .text('description', e.description)
      .text('question', e.question)
      .text('candidates', list(e.candidates).join(' · ')).show('candidates-row', Boolean(e.candidates))
      .show('related-row', related.length > 0)
      .text('location', e.location).show('location-row', Boolean(e.location))
      .replace('strip', ...(strip ? [strip] : []))
      .text('notes', e.notes).show('notes-row', Boolean(e.notes))
      .text('resolution-text', e.resolution).show('resolution-row', !isOpen && Boolean(e.resolution));
    for (const { id, found } of related) {
      if (found) card.add('related', 'item', (a) => a.text('link', `${id} · ${shownTitle(found.item, found.media)}`).href('link', itemHref(found.media, id)).attr('link', 'title', found.item.printed_title ?? ''));
      else card.add('related', 'missing', (s) => s.text('id', id));
    }
    if (!isOpen) {
      card.on('reopen', 'click', () => updateEntry(e, { status: 'open' })).show('tools', false).show('resolution', false).show('close', false);
      return;
    }
    card.show('closed', false);

    // a picture already in review/ comes back under its own name: it is added to the entry
    const redrawAfterUpload = async (files: FileList) => {
      const got = (await uploadPhotos(files, { folder: 'review', entry: e.id })).map((p) => p.name);
      const added = got.filter((n) => !entryPhotos(e).includes(n));
      if (added.length) await patchEntry(e, { photo: [...entryPhotos(e), ...added].join('|') });
      else if (got.length) draw();
    };
    if (state.photos?.configured) dropTarget(card.slot('card'), redrawAfterUpload);
    const resolution = card.slot<HTMLTextAreaElement>('resolution');
    const unreviewed = unreviewedRelated(e);
    const canAdd = Boolean(e.media_type && schema().media_types[e.media_type]);
    card.replace('upload', ...(state.photos?.configured ? [uploadButton('Upload photos', redrawAfterUpload)] : []))
      .on('request', 'click', () => requestForm({
        kind: 'review', entries: [e.id], title: `Ask for a review of ${e.id}`,
        photos: [...list(e.photo), ...fresh].filter((n) => state.photos?.byName.has(n)),
      }))
      .text('add-row', `+ Add ${((e.media_type && MEDIA_SINGULAR[e.media_type]) || e.media_type || '').toLowerCase()}`)
      .on('add-row', 'click', () => addFromEntry(e))
      .text('review-resolve', reviewAndResolveLabel(unreviewed))
      .on('review-resolve', 'click', () => reviewAndResolve(e, unreviewed, resolution.value))
      .prop('resolution', 'value', e.resolution || '')
      .on('resolve', 'click', () => updateEntry(e, { status: 'resolved', resolution: resolution.value, photo: entryPhotos(e).join('|') }))
      .on('discard', 'click', () => {
        if (!confirm(`Discard ${e.id}? It is closed without changing any data (it can be reopened).`)) return;
        updateEntry(e, { status: 'discarded', resolution: resolution.value, photo: entryPhotos(e).join('|') });
      })
      // last: show() removes what is not shown
      .show('request', canNotify())
      .show('add-row', canAdd)
      .show('review-resolve', e.reason === 'needs_check' && unreviewed.length > 0);
    // what is being written survives drawing the list again
    keep(resolution, `${e.id}/resolution`);
  }

  // photoTools are the viewer's tools for a review photo (ADR-0027): the other open entries
  // that have it, each a link, and a chooser to add it to one more. from is the entry the
  // photo was opened from ('' for none).
  function photoTools(from: string): LightboxTools {
    return (name, viewer) => {
      if (!queueFile().items.some((e) => e.status === 'open')) return null;
      // drawn again in place once it is in the viewer (a template copy is empty once placed)
      const root = render('views/photo-tools').slot('tools');
      const tools = new Fragment(root);
      const toggle = tools.slot<HTMLButtonElement>('toggle');
      const panel = tools.slot('panel');
      const search = tools.slot<HTMLInputElement>('search');
      const also = sharedWith(name, queueFile().items, from);
      // a few links in the bar; past ALSO_SHOWN, the first ones and a list with the rest
      const inline = also.length > ALSO_SHOWN ? also.slice(0, ALSO_SHOWN - 1) : also;
      const rest = also.slice(inline.length);
      const link = (slot: string, text: (id: string) => string) => (id: string) => tools.add(slot, 'entry', (a) => a.text('link', text(id))
        .href('link', `/queue?q=${id}`).on('link', 'click', () => viewer.close()));
      inline.forEach(link('also', (id) => id));
      // in the list, with what each entry is about
      rest.forEach(link('more-panel', (id) => { const e = queueFile().items.find((x) => x.id === id); return e ? entryOption(e) : id; }));
      const moreOpen = popover(tools.slot('more'), tools.slot<HTMLButtonElement>('more-toggle'), tools.slot('more-panel'));
      tools.text('more-toggle', `+${rest.length} more`).on('more-toggle', 'click', () => moreOpen(Boolean(tools.slot('more-panel').hidden)));
      const choices = () => [...panel.querySelectorAll<HTMLButtonElement>('.pchoice')];
      function drawChoices(): void {
        tools.clear('list');
        const found = entriesFor(name, queueFile().items, search.value);
        if (!found.length) tools.add('list', 'none', () => {});
        for (const e of found) {
          tools.add('list', 'choice', (c) => c.text('id', e.id)
            .text('type', (e.media_type && MEDIA_LABELS[e.media_type]) || '').text('text', e.description ?? '')
            .attr('choice', 'title', `Add ${name} to ${e.id}`)
            .on('choice', 'click', async () => {
              if (await patchEntry(e, { photo: withPhoto(e, name) })) {
                toast(`${name} added to ${e.id}`);
                viewer.refresh();
              }
            }));
        }
      }
      const setOpen = popover(tools.slot('chooser'), toggle, panel, () => {
        search.value = '';
        drawChoices();
        search.focus();
      });
      tools.on('toggle', 'click', () => setOpen(Boolean(panel.hidden)))
        .on('search', 'input', drawChoices)
        .on('panel', 'keydown', (ev) => {
          const k = ev as KeyboardEvent;
          const list_ = choices();
          const at = list_.indexOf(document.activeElement as HTMLButtonElement);
          if (k.key === 'Enter' && document.activeElement === search) list_[0]?.click();
          else if (k.key === 'ArrowDown') (list_[at + 1] ?? list_[0])?.focus();
          else if (k.key === 'ArrowUp') (list_[at - 1] ?? search).focus();
          else return;
          k.preventDefault();
        })
        .show('more', rest.length > 0)
        .show('also', also.length > 0);
      return root;
    };
  }

  // popover makes panel open and close under its toggle inside box: while it is open, its
  // keys are its own (the viewer leaves them alone) and Esc closes it, focus back on the
  // toggle; a press outside box closes it too. It returns how to open or close it; onOpen
  // runs each time it opens (by default, focus goes to its first link).
  function popover(box: HTMLElement, toggle: HTMLButtonElement, panel: HTMLElement,
    onOpen = () => panel.querySelector<HTMLElement>('a, button, input')?.focus()): (open: boolean) => void {
    const outside = (ev: Event) => { if (!(ev.target instanceof Node && box.contains(ev.target))) setOpen(false); };
    function setOpen(open: boolean): void {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) box.dataset.keys = 'own';
      else delete box.dataset.keys;
      document.removeEventListener('pointerdown', outside, true);
      if (!open) return;
      document.addEventListener('pointerdown', outside, true);
      onOpen();
    }
    box.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || panel.hidden) return;
      ev.preventDefault();
      setOpen(false);
      toggle.focus();
    });
    return setOpen;
  }

  // patchEntry saves some fields of an entry and redraws; returns false when it failed.
  async function patchEntry(e: Item, fields: Fields): Promise<boolean> {
    try {
      const queue = queueFile();
      const res = await api<ItemResponse>('PATCH', `/api/queue/${e.id}`, { fields }, queue.version);
      queue.version = res.version;
      Object.assign(e, res.item);
      if (res.moved?.length) {
        await loadPhotos();
        toast(`${plural(res.moved.length, 'photo', 'photos')} moved to review/processed`);
      }
      renderNav('queue');
      draw();
      loadReport();
      return true;
    } catch (err) {
      const issues = await handleWriteError(err, loadQueue);
      if (issues) toast(issues.map((i) => i.message).join(' · '), 'err');
      return false;
    }
  }
  async function updateEntry(e: Item, fields: Fields): Promise<void> {
    if (fields.status && fields.status !== 'open' && !(fields.resolution ?? '').trim()) {
      toast('Write the resolution before closing the entry.', 'err');
      return;
    }
    if (await patchEntry(e, fields)) {
      if (e.status !== 'open') forget(e.id);
      toast(`${e.id}: ${(e.status && STATUS_LABELS[e.status]) || e.status}`);
    }
  }

  // addFromEntry opens an empty form of the entry's media type; every row created from it is
  // added to the entry's related_ids (several in a row for box sets).
  function addFromEntry(e: Item): void {
    openItem(e.media_type ?? '', null, {
      title: `(from ${e.id})`,
      again: true,
      onCreated: async (item) => {
        const ok = await patchEntry(e, { related_ids: [...list(e.related_ids), item.id].join('|') });
        if (ok) toast(`${item.id} created and linked to ${e.id}`);
        else toast(`${item.id} created, but it could not be linked to ${e.id}: add it with “Edit”.`, 'err');
      },
    });
  }

  async function reviewAndResolve(e: Item, ids: string[], text: string): Promise<void> {
    if (!text.trim()) { toast('Write the resolution (what you checked) before resolving.', 'err'); return; }
    if (!confirm(`Have you checked ${ids.join(', ')} against your copy? They will be marked as reviewed and ${e.id} will be resolved.`)) return;
    for (const [media, list_] of Object.entries(groupByMedia(ids))) {
      try {
        const file = loaded(media);
        const res = await api<ReviewedResponse>('POST', `/api/items/${media}/reviewed`, { ids: list_, value: true }, file.version);
        file.version = res.version;
        for (const it of file.items) if (list_.includes(it.id)) it.reviewed = 'true';
      } catch (err) {
        await handleWriteError(err, () => loadMedia(media));
        return;
      }
    }
    await updateEntry(e, { status: 'resolved', resolution: text, photo: entryPhotos(e).join('|') });
  }

  // entryForm creates an entry (e = null) or edits an open one.
  function entryForm(e: Item | null): void {
    const draft = entryDraft(e);
    const initial = { ...draft };
    openDrawer(e ? `Edit ${e.id}` : 'New review entry', [], [
      el('button', { class: 'primary', onclick: () => save() }, e ? 'Save' : 'Create'),
      el('button', { onclick: () => closeDrawer() }, 'Cancel')]);
    const form = render('views/queue-entry').mount($('#drawer .body'));
    const general = form.slot('general');
    options(form, 'reason', Object.keys(reasons).map((r): [string, string] => [r, REASON_LABELS[r] || r]), draft.reason ?? '');
    options(form, 'media_type', mediaKeys().map((m): [string, string] => [m, MEDIA_LABELS[m] || m]), draft.media_type ?? '');
    for (const k of ['reason', 'media_type', 'description', 'question', 'location', 'notes']) {
      form.prop(k, 'value', draft[k] || '').on(k, k === 'reason' || k === 'media_type' ? 'change' : 'input', (ev) => { draft[k] = valueOf(ev); });
    }
    for (const k of ['candidates', 'related_ids']) form.replace(k, chipEditor(list(draft[k]), { suggestions: [] }, (arr) => { draft[k] = arr.join('|'); }));
    form.replace('photo', photoPicker(list(draft.photo), (arr) => { draft.photo = arr.join('|'); },
      { entry: e?.id || '', others: othersPhotos(queueFile().items, e?.id || '') }));
    state.drawerGuard = () => Object.keys(draft).some((k) => draft[k] !== initial[k]);

    async function save(): Promise<void> {
      general.replaceChildren();
      try {
        if (e) {
          const changed = changedFields(draft, e);
          const unbind = photosToUnbind(e, draft.photo ?? '');
          if (Object.keys(changed).length || unbind.length) {
            const queue = queueFile();
            const res = await api<ItemResponse>('PATCH', `/api/queue/${e.id}`, { fields: changed, ...(unbind.length ? { unbind } : {}) }, queue.version);
            queue.version = res.version;
            Object.assign(e, res.item);
            toast(`${e.id} saved`);
            const renamed = Object.entries(res.unbound ?? {});
            if (renamed.length) {
              // other entries may list them under their new names
              await Promise.all([loadQueue(), loadPhotos()]);
              for (const [from, to] of renamed) {
                const still = sharedWith(to, queueFile().items);
                toast(`${from} is no longer ${e.id}'s: it is now ${to}, ${still.length ? `still in ${still.join(', ')}` : 'among the photos not assigned'}`);
              }
            }
          }
        } else {
          const queue = queueFile();
          const res = await api<ItemResponse>('POST', '/api/queue', { fields: draft }, queue.version);
          queue.version = res.version;
          queue.items.push(res.item);
          toast(`${res.item.id} created`);
        }
        state.stale = true;
        closeDrawer({ force: true });
      } catch (err) {
        const issues = await handleWriteError(err, loadQueue);
        if (issues) general.append(...issues.map((i) => el('div', { class: 'notice err' }, i.message)));
      }
    }
  }

  draw();
  if (focusId) document.getElementById(focusId)?.scrollIntoView({ block: 'center' });
}
