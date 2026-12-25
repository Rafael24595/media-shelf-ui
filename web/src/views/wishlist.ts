// Wishlist (/wishlist, ADR-0022): the wishes with their links and the items already owned,
// adding and editing them, buying one (the item form, filled in from the wish, which closes
// it on save) and discarding one; with a reviewer, asking it for a wish or to complete one
// (ADR-0023). The markup is in wishlist.html and wishlist-entry.html
// (ADR-0012); filters, order, drafts and duplicates are in core/wishlist.ts.

import { closeDrawer, hideDrawer, openDrawer } from '../components/drawer.js';
import { handleWriteError } from '../components/errors.js';
import { chipEditor, fieldControl } from '../components/fields.js';
import { loadReport } from '../components/status.js';
import { ApiError, api, loadWishlist } from '../core/api.js';
import type { AcquireResponse, Fields, Item, ItemResponse } from '../core/api-types.js';
import { $, el, list, toast, valueOf, year } from '../core/dom.js';
import { label, MEDIA_LABELS, MEDIA_SINGULAR } from '../core/labels.js';
import { canNotify, findItem, mediaKeys, schema, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { render, type Fragment } from '../core/template.js';
import { currentURL, itemHref, navigate, route, setURL } from '../core/urls.js';
import {
  acquirePrefill, changedWishFields, changeMedia, duplicatesOf, duplicateWarning, filterWishes, parseWishlist,
  PRIORITY_LABELS, readLink, siteOf, wantedEdition, wishDraft, wishlistQuery, wishMediaLabel, WISH_STATUS_LABELS,
} from '../core/wishlist.js';
import { openItem } from './item.js';
import { renderNav } from './nav.js';
import { requestForm } from './proposals.js';
import { shownTitle } from '../core/titles.js';

// options fills a select from [value, text] pairs, choosing selected
function options(fragment: Fragment, select: string, pairs: [value: string, text: string][], selected: string): void {
  for (const [value, text] of pairs) {
    fragment.add(select, 'option', (o) => o.attr('option', 'value', value).text('option', text).prop('option', 'selected', value === selected));
  }
}

// openInDrawer goes to a wish's address (or /wishlist/new), which opens its form.
const openInDrawer = (id: string) => navigate(`/wishlist/${id}${location.search}`, { histState: { drawer: true } });

export function renderWishlist(): void {
  const view = parseWishlist(new URLSearchParams(location.search));
  const page = render('views/wishlist').mount($('#view'));

  const reviewers = state.requests?.notifiers ?? [];
  page.prop('search', 'value', view.q).on('search', 'input', (e) => { view.q = valueOf(e); draw(); })
    .on('new', 'click', () => openInDrawer('new'))
    .text('ask', reviewers.length === 1 ? `Ask ${reviewers[0]}` : 'Ask a reviewer')
    .on('ask', 'click', () => requestForm({
      kind: 'wish', title: 'Ask for a wish', upload: 'wishlist',
      notePlaceholder: 'What you want, in any words, with the links you have: "the 4K steelbook of Dune Part Two, https://…"',
    }))
    .show('ask', canNotify());
  options(page, 'status', Object.entries(WISH_STATUS_LABELS), view.status);
  options(page, 'media', mediaKeys().map((k): [string, string] => [k, MEDIA_LABELS[k] || k]), view.media);
  options(page, 'priority', Object.entries(PRIORITY_LABELS), view.priority);
  for (const key of ['status', 'media', 'priority'] as const) page.on(key, 'change', (e) => { view[key] = valueOf(e); draw(); });

  function draw(): void {
    const id = location.pathname.split('/')[2];
    setURL(`/wishlist${id ? '/' + id : ''}` + wishlistQuery(view), false);
    const rows = filterWishes(wishlistFile().items, view);
    page.clear('wishes');
    if (!rows.length) page.add('wishes', 'empty', () => {});
    for (const w of rows) page.add('wishes', 'wish', (card) => fillCard(card, w));
  }

  function fillCard(card: Fragment, w: Item): void {
    const wanted = w.status === 'wanted';
    const owned = wanted ? wishlistFile().owned[w.id] ?? [] : [];
    const bought = w.acquired_id ? findItem(w.acquired_id) : null;
    const byline = [list(w.creator).join(', '), year(w.release_date)].filter(Boolean).join(' · ');
    card.attr('card', 'id', w.id)
      .text('id', w.id)
      .text('status', WISH_STATUS_LABELS[w.status ?? ''] || w.status).toggle('status', 'warn', wanted).toggle('status', 'ok', w.status === 'acquired')
      .text('priority', `${PRIORITY_LABELS[w.priority ?? ''] || w.priority} priority`).toggle('priority', 'err', w.priority === 'high')
      .text('media', wishMediaLabel(w.media_type))
      .text('dates', `noted ${w.created}${w.closed ? ' · closed ' + w.closed : ''}`)
      .on('edit', 'click', () => openInDrawer(w.id)).show('edit', wanted) // on() first: show() may remove it
      .text('title', w.original_title).text('byline', byline)
      .text('edition', wantedEdition(w)).show('edition-row', wantedEdition(w) !== '')
      .show('links-row', list(w.links).length > 0)
      .text('notes', w.notes).show('notes-row', Boolean(w.notes))
      .text('acquired', bought ? `${w.acquired_id} · ${shownTitle(bought.item, bought.media)}` : w.acquired_id)
      .href('acquired', bought ? itemHref(bought.media, bought.item.id) : '#')
      .show('acquired-row', Boolean(w.acquired_id));
    for (const link of list(w.links)) card.add('links', 'link', (l) => l.text('a', siteOf(link)).href('a', link).attr('a', 'title', link));
    for (const id of owned) {
      const found = findItem(id);
      card.add('owned', 'owned-item', (o) => o
        .text('link', found ? `${id} · ${shownTitle(found.item, found.media)}` : id).href('link', found ? itemHref(found.media, id) : '#')
        .on('close', 'click', () => {
          if (confirm(`Close ${w.id} as acquired with ${id}?`)) patchWish(w, { status: 'acquired', acquired_id: id }, `${w.id} closed with ${id}`);
        }));
    }
    card.on('complete', 'click', () => requestForm({
      kind: 'wish', entries: [w.id], title: `Ask to complete ${w.id}`, upload: 'wishlist',
      notePlaceholder: 'What to fill in or check: "find the year and the director", "the link is the 4K one"…',
    }))
      .show('complete', canNotify())
      .on('bought', 'click', () => buy(w))
      .on('discard', 'click', () => {
        if (confirm(`Discard ${w.id} (${w.original_title})? It is kept as discarded.`)) patchWish(w, { status: 'discarded' }, `${w.id} discarded`);
      })
      .show('owned', owned.length > 0)
      .show('tools', wanted);
  }

  draw();
}

// patchWish saves some fields of a wish and draws the list again.
async function patchWish(w: Item, fields: Fields, done: string): Promise<void> {
  try {
    const file = wishlistFile();
    const res = await api<ItemResponse>('PATCH', `/api/wishlist/${w.id}`, { fields }, file.version);
    file.version = res.version;
    Object.assign(w, res.item);
    if (w.status !== 'wanted') delete file.owned[w.id];
    toast(done);
    loadReport();
    state.stale = true;
    route();
  } catch (err) {
    const issues = await handleWriteError(err, loadWishlist);
    if (issues) toast(issues.map((i) => i.message).join(' · '), 'err');
  }
}

// buy opens the form of the new item, filled in from the wish. Saving it creates the item
// and closes the wish in one request (POST /api/wishlist/{id}/acquire).
function buy(w: Item): void {
  const media = w.media_type ?? '';
  if (!schema().media_types[media]) { toast(`${w.id} has an unknown type: ${media}`, 'err'); return; }
  openItem(media, null, {
    title: `(bought from ${w.id})`,
    prefill: acquirePrefill(w),
    create: async (fields, itemVersion) => {
      const file = wishlistFile();
      try {
        const res = await api<AcquireResponse>('POST', `/api/wishlist/${w.id}/acquire`, { fields, item_version: itemVersion }, file.version);
        file.version = res.wish_version;
        Object.assign(w, res.wish);
        delete file.owned[w.id];
        return { item: res.item, version: res.item_version };
      } catch (err) {
        // a stale wishlist is a conflict too: reload it with the items
        if (err instanceof ApiError && err.status === 409) await loadWishlist();
        throw err;
      }
    },
    onCreated: (item) => {
      toast(`${w.id} closed: bought as ${item.id}`);
      renderNav('wishlist');
    },
  });
}

// openWish opens the form of a wish (id 'new' for a new one), following the URL.
export function openWish(id: string): void {
  const file = wishlistFile();
  const original = id === 'new' ? null : file.items.find((w) => w.id === id) ?? null;
  if (id !== 'new' && (!original || original.status !== 'wanted')) {
    toast(original ? `${id} is closed: it cannot be edited here` : `${id} does not exist`, 'err');
    history.replaceState(null, '', `/wishlist${location.search}`);
    state.lastURL = currentURL();
    hideDrawer();
    return;
  }
  // a new wish starts with the type the list is filtered by
  const draft = wishDraft(original, parseWishlist(new URLSearchParams(location.search)).media);
  const initial = { ...draft };
  const saveBtn = el('button', { class: 'primary', onclick: () => save() }, original ? 'Save' : 'Add');
  openDrawer(original ? `Edit ${original.id}` : 'New wish', [], [saveBtn, el('button', { onclick: () => closeDrawer() }, 'Cancel')]);
  const form = render('views/wishlist-entry').mount($('#drawer .body'));
  const general = form.slot('general');
  state.drawerItem = `wishlist/${id}`;

  options(form, 'media_type', mediaKeys().map((m): [string, string] => [m, MEDIA_SINGULAR[m] || m]), draft.media_type ?? '');
  options(form, 'priority', Object.entries(PRIORITY_LABELS), draft.priority ?? 'normal');
  for (const k of ['original_title', 'release_date', 'edition', 'priority', 'notes']) {
    form.prop(k, 'value', draft[k] || '').on(k, k === 'priority' ? 'change' : 'input', (ev) => { draft[k] = valueOf(ev); });
  }
  form.replace('links', chipEditor(list(draft.links), {
    suggestions: [], show: siteOf, read: readLink, invalid: 'Not a web address: paste the whole link, https://…',
  }, (arr) => { draft.links = arr.join('|'); }));
  form.on('media_type', 'change', (ev) => {
    const dropped = changeMedia(draft, valueOf(ev));
    form.text('dropped', dropped.length ? `Removed what this type does not have: ${dropped.join(', ')}` : '');
    drawMediaFields();
  });

  // the creator, formats and platform depend on the media type
  const wcol = (name: string) => schema().wishlist.columns.find((c) => c.name === name) ?? { name, type: 'list' };
  const platformLabel = form.slot('platform-label');
  const platformRow = form.slot('platform-row');
  const holders = Object.fromEntries(['creator', 'formats', 'platform'].map((k) => [k, form.slot(k)]));
  function drawMediaFields(): void {
    const m = draft.media_type ?? '';
    form.text('creator-label', label(m, 'creator'));
    for (const [k, holder] of Object.entries(holders)) {
      holder.replaceChildren(fieldControl(m, wcol(k), draft[k], (v) => { draft[k] = v; }));
    }
    platformLabel.hidden = platformRow.hidden = m !== 'video_game';
  }
  drawMediaFields();
  state.drawerGuard = () => Object.keys(draft).some((k) => (draft[k] || '').trim() !== (initial[k] || '').trim());

  async function save(): Promise<void> {
    general.replaceChildren();
    const fields = changedWishFields(draft, original);
    if (original && !Object.keys(fields).length) { closeDrawer({ force: true }); return; }
    const warning = duplicateWarning(duplicatesOf(draft, original?.id));
    if (warning && (!original || 'original_title' in fields || 'media_type' in fields) && !confirm(warning)) return;
    saveBtn.disabled = true;
    try {
      const res = original
        ? await api<ItemResponse>('PATCH', `/api/wishlist/${original.id}`, { fields }, file.version)
        : await api<ItemResponse>('POST', '/api/wishlist', { fields }, file.version);
      // the owned matches come from the server: read the list again
      await loadWishlist();
      toast(original ? `${res.item.id} saved` : `${res.item.id} added`);
      state.stale = true;
      loadReport();
      closeDrawer({ force: true });
    } catch (err) {
      saveBtn.disabled = false;
      const issues = await handleWriteError(err, loadWishlist);
      if (issues) general.append(...issues.map((i) => el('div', { class: 'notice err' }, i.message)));
    }
  }
}
