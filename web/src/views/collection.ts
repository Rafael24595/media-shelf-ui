// A collection's list (/movies, /video-games…): filters, search, sort and paging kept in the
// URL, bulk review, the sticky header and pager. The markup is in collection.html
// (ADR-0012); the list state, filtering and paging are in core/listview.ts.

import { handleWriteError } from '../components/errors.js';
import { multiSelect } from '../components/fields.js';
import { loadReport } from '../components/status.js';
import { coverPreview, hidePreview } from '../components/cover-preview.js';
import { api, loadCovers, loadMedia, loadThumbs } from '../core/api.js';
import type { Item, ItemResponse, ReviewedResponse } from '../core/api-types.js';
import { $, checkedOf, countBy, list, sameSet, toast, valueOf, year } from '../core/dom.js';
import { copyFree } from '../core/copies.js';
import { countryOption } from '../core/countries.js';
import { CONSUMED_LABEL, FIELD_LABELS, label, MEDIA_LABELS, plural, valueLabel } from '../core/labels.js';
import {
  activeFilters, clearFilters, coverClass, coverSize, filtered, hasFavorites, IN_PANEL, titleHead, titleLast, listFields, moreInUse, pageOf, pageSizes, paging,
  parseView, searchedFields, searchFields, searchPlaceholder, selection, sortColumns, tableColumns, viewQuery, viewState, type CoverClass, type Layout, type ListFilter,
} from '../core/listview.js';
import { thumbURL } from '../core/images.js';
import { formatField, loaded, openEntriesFor } from '../core/model.js';
import { state } from '../core/state.js';
import { render, type Fragment } from '../core/template.js';
import { shownTitle, titleBelow } from '../core/titles.js';
import { navigate, openHref, type OpenMode, route, setURL } from '../core/urls.js';
import { openItem } from './item.js';

// renderCollection draws a collection. With focusId (an item URL reached from elsewhere,
// e.g. a related id in the review queue) the list moves to the page holding that item and
// scrolls to its row, which stays highlighted.
export function renderCollection(media: string, focusId: string | null = null): void {
  hidePreview();
  const params = new URLSearchParams(location.search);
  const vs = parseView(media, params);
  // without view= in the address, the collection is shown as it was last time (ADR-0048)
  if (!params.has('view')) vs.layout = rememberedLayout(media);
  state.view[media] = vs;
  const sel = selection(media);
  const items = loaded(media).items;
  const format = formatField(media);
  const page = render('views/collection').mount($('#view'));
  // the order offers the table's columns, by their full names where a head is cut short
  // ("Rev.") (ADR-0050), and the dates, which have no head (ADR-0063)
  page.slot<HTMLSelectElement>('sort-by').replaceChildren(...sortColumns(media).map(([key, title]) => new Option(title.endsWith('.') ? FIELD_LABELS[key] ?? title : title, key)));
  let pages = 1;

  // apply re-renders the whole view from the URL (used when the controls must reflect a change
  // made outside them, e.g. removing a filter chip).
  const apply = () => { vs.page = 0; setURL(location.pathname + viewQuery(media, vs), false); state.stale = true; route(); };

  // filters, search, order and page size replace the current history entry; page changes add
  // one (ADR-0005)
  const refresh = () => { vs.page = 0; drawMore(); drawTable(); };

  const consumedLabel = CONSUMED_LABEL[media] || 'Consumed';
  page.text('title', MEDIA_LABELS[media] || media)
    .prop('search', 'value', vs.q).on('search', 'input', (e) => { vs.q = valueOf(e); refresh(); })
    .attr('consumed', 'aria-label', consumedLabel).text('consumed-label', consumedLabel)
    .prop('incomplete', 'checked', vs.incomplete).on('incomplete', 'change', (e) => { vs.incomplete = checkedOf(e); refresh(); })
    .prop('no-condition', 'checked', vs.noCondition).on('no-condition', 'change', (e) => { vs.noCondition = checkedOf(e); refresh(); })
    .prop('queued', 'checked', vs.queued).on('queued', 'change', (e) => { vs.queued = checkedOf(e); refresh(); })
    .on('add', 'click', () => openItem(media, null))
    .on('sort-by', 'change', (e) => { vs.sort = (e.target as HTMLSelectElement).value; drawTable(); })
    .on('sort-dir', 'click', () => { vs.dir = vs.dir === 1 ? -1 : 1; drawTable(); })
    .on('as-list', 'click', () => setLayout('list'))
    .on('as-covers', 'click', () => setLayout('covers'))
    .on('open-edit', 'click', () => setOpen('edit'))
    .on('open-view', 'click', () => setOpen('view'));

  // what a click on an item opens (ADR-0054), remembered for the collection
  let open = rememberedOpen(media);
  function setOpen(mode: OpenMode): void {
    if (open === mode) return;
    open = mode;
    rememberOpen(media, mode);
    drawTable();
  }
  // follow goes where a click on an item leads: its form over the list, a step Back closes;
  // or its page
  const follow = (href: string) => navigate(href, { histState: open === 'edit' ? { drawer: true } : null });

  // setLayout draws the list another way, remembered for the collection (ADR-0048); the page
  // and the filters stay
  function setLayout(layout: Layout): void {
    if (vs.layout === layout) return;
    vs.layout = layout;
    rememberLayout(media, layout);
    drawTable(true);
  }
  // only the favourites (ADR-0040); data without the column have none to show
  const favorites = hasFavorites(media);
  page.show('favs', favorites);
  if (favorites) {
    page.attr('favs', 'aria-pressed', String(vs.favorite)).toggle('favs', 'on', vs.favorite).on('favs', 'click', () => {
      vs.favorite = !vs.favorite;
      page.attr('favs', 'aria-pressed', String(vs.favorite)).toggle('favs', 'on', vs.favorite);
      refresh();
    });
  }
  // the Cover filter needs every cover's size, read once (ADR-0039)
  page.prop('cover', 'value', vs.cover).toggle('cover', 'on', vs.cover).on('cover', 'change', (e) => {
    const value = valueOf(e) as CoverClass | '';
    vs.cover = value;
    page.toggle('cover', 'on', value);
    if (value && state.covers === null) void loadCovers().then(refresh); else refresh();
  });
  for (const key of ['consumed', 'reviewed'] as const) {
    const select = page.slot<HTMLSelectElement>(key);
    page.prop(key, 'value', vs[key]).toggle(key, 'on', vs[key]).on(key, 'change', () => {
      const value = select.value;
      vs[key] = value === 'true' || value === 'false' ? value : '';
      select.classList.toggle('on', !!value);
      refresh();
    });
  }
  // where the search looks: the list shows the fields in use, the usual ones when none was
  // chosen; choosing exactly those keeps the URL without in=
  const usual = new Set(searchedFields(media, { ...vs, searchIn: new Set() }));
  const searching: ListFilter = { values: new Set(searchedFields(media, vs)), all: false };
  const onSearchIn = () => {
    vs.searchIn.clear();
    if (!sameSet(searching.values, usual)) for (const f of searchFields(media)) if (searching.values.has(f)) vs.searchIn.add(f);
    page.attr('search', 'placeholder', searchPlaceholder(media, vs));
    refresh();
  };
  const searchIn = multiSelect('Search in', searchFields(media).map((f): [string, ''] => [f, '']), searching, onSearchIn,
    (f) => label(media, f), { modes: false, selectAll: true, defaults: usual });
  page.attr('search', 'placeholder', searchPlaceholder(media, vs));
  page.replace('search-in', searchIn);
  const multi = ([field, text]: [string, string]): HTMLElement[] => {
    const filter = vs.lists[field];
    if (!filter) return [];
    // values without their copies: a missing item, a game's format (media-shelf ADR-0022, ADR-0024)
    const opts = countBy(items.map((it) => ({ ...it, [field]: copyFree(field, it[field]).join('|') })), field);
    // values in the URL that no row has still get an option, so they can be unticked
    for (const v of filter.values) if (!opts.some(([o]) => o === v)) opts.push([v, 0]);
    if (!opts.length) return [];
    // countries are listed with their code too, so either can be typed to find one (ADR-0020)
    return [multiSelect(text, opts, filter, refresh, field === 'countries' ? countryOption : (v) => valueLabel(field, v))];
  };
  page.replace('multis', ...listFields(media).filter(([f]) => !IN_PANEL.has(f)).flatMap(multi));
  page.replace('more-multis', ...listFields(media).filter(([f]) => IN_PANEL.has(f)).flatMap(multi));
  morePanel(page.slot('more-btn'), page.slot('more-panel'));

  // drawMore shows on the More filters button how many of its filters are in use
  function drawMore(): void {
    const n = moreInUse(vs);
    // hidden, not left out (show): the count is drawn again on every change
    page.text('more-n', n || '').prop('more-n', 'hidden', n === 0).toggle('more-btn', 'on', n > 0);
  }
  drawMore();

  const goPage = (p: number) => {
    const np = Math.min(Math.max(0, p), pages - 1);
    if (np === vs.page) return;
    vs.page = np;
    drawTable(true);
    page.slot('table-wrap').scrollIntoView({ block: 'start' });
  };
  const typedPage = (e: Event) => goPage(parseInt(valueOf(e), 10) - 1 || 0);
  page.on('size', 'change', (e) => { vs.size = +valueOf(e); vs.page = 0; drawTable(); })
    .on('first', 'click', () => goPage(0))
    .on('previous', 'click', () => goPage(vs.page - 1))
    .on('next', 'click', () => goPage(vs.page + 1))
    .on('last', 'click', () => goPage(pages - 1))
    .on('page', 'keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') typedPage(e); })
    .on('page', 'change', typedPage);

  function drawActive(): void {
    const chips = activeFilters(media, vs);
    page.clear('active').prop('active', 'hidden', chips.length === 0);
    if (!chips.length) return;
    for (const { text, clear } of chips) {
      page.add('active', 'chip', (chip) => chip.text('text', text)
        .attr('remove', 'aria-label', 'Remove filter ' + text)
        .on('remove', 'click', () => { clear(); apply(); }));
    }
    page.add('active', 'clear-all', (b) => b.on('clear', 'click', () => { clearFilters(vs); apply(); }));
  }

  function drawSelection(): void {
    page.clear('selbar').prop('selbar', 'hidden', sel.size === 0);
    if (!sel.size) return;
    page.add('selbar', 'selection', (s) => s.text('count', `${sel.size} selected`)
      .on('mark', 'click', () => bulkReviewed(media, true))
      .on('unmark', 'click', () => bulkReviewed(media, false))
      .on('unselect', 'click', () => { sel.clear(); drawTable(); }));
  }

  // drawCoversLoading shows, beside the count, that the covers are still being read: the
  // thumbnails' versions (the pictures and icons) and, when a filter or the grid needs them, their
  // sizes (ADR-0049)
  function drawCoversLoading(): void {
    const waiting = state.thumbs === null || ((vs.cover !== '' || vs.layout === 'covers') && state.covers === null);
    page.prop('covers-loading', 'hidden', !waiting);
  }

  function drawPager(total: number, p: ReturnType<typeof paging>): void {
    drawCoversLoading();
    page.text('total', total === items.length ? `${total} in total` : `${total} of ${items.length}`)
      .text('range', total ? ` · ${p.from}–${p.to}` : '')
      .clear('size');
    for (const n of pageSizes(vs.size)) {
      page.add('size', 'size-option', (o) => o.text('option', n).attr('option', 'value', String(n)).prop('option', 'selected', vs.size === n));
    }
    page.prop('first', 'disabled', vs.page === 0).prop('previous', 'disabled', vs.page === 0)
      .prop('next', 'disabled', vs.page >= pages - 1).prop('last', 'disabled', vs.page >= pages - 1)
      .attr('page', 'max', String(pages)).prop('page', 'value', vs.page + 1)
      .text('pages', pages);
  }

  function drawRow(row: Fragment, it: Item, query: string): void {
    const queued = openEntriesFor(it.id).length;
    const href = openHref(media, it.id, open, query);
    const shown = shownTitle(it, media), under = titleBelow(it, media);
    const tr = row.slot('tr');
    row.attr('tr', 'data-id', it.id)
      .toggle('tr', 'selected', sel.has(it.id)).toggle('tr', 'current', state.current[media] === it.id)
      .on('tr', 'click', (e) => {
        hidePreview();
        if ((e.target as Element).closest('a')) return; // the link handles it (also ctrl/middle click)
        follow(href);
      })
      .on('check-cell', 'click', (e) => e.stopPropagation())
      .prop('check', 'checked', sel.has(it.id))
      .on('check', 'change', (e) => {
        const on = checkedOf(e);
        if (on) sel.add(it.id); else sel.delete(it.id);
        tr.classList.toggle('selected', on);
        drawSelection();
      })
      .text('id', it.id).href('id', href)
      // the last word goes with the cover icon, so the icon never wraps onto a line of its own
      // under the title, the original one; or, when the copies carry different titles and the
      // row goes by its original one, theirs (media-shelf ADR-0030)
      .text('title', titleHead(shown)).text('title-last', titleLast(shown)).text('orig', under).show('orig', Boolean(under))
      .prop('cover-icon', 'hidden', !hasCover(it.id)).attr('cover-icon', 'title', coverTitle(it.id))
      .text('creator', list(it.creator).join(', '))
      .text('year', year(it.release_date))
      .show('consumed-yes', it.consumed === 'true').show('consumed-no', it.consumed !== 'true')
      .show('reviewed-yes', it.reviewed === 'true').show('reviewed-no', it.reviewed !== 'true')
      .attr('incomplete', 'title', missingTitle(it))
      .show('incomplete', Boolean(it.missing_items))
      .text('queue', `queue ${queued}`).show('queue', queued > 0);
    for (const f of list(it[format])) row.add('formats', 'format', (chip) => chip.text('value', f));
    if (!favorites) row.slot('fav-cell').remove();
    else {
      const star = row.slot<HTMLButtonElement>('fav');
      drawStar(star, it);
      star.addEventListener('click', (e) => { e.stopPropagation(); void toggleFavorite(media, star, it); });
    }
    // the cover preview (ADR-0017): over the title, or on reaching the row's link by keyboard
    coverPreview(row.slot('title-box'), it.id, shown);
    coverPreview(row.slot('id'), it.id, shown, { hover: false, focus: true });
  }

  // drawCard draws an item of the grid of covers (ADR-0048): its cover's thumbnail (or what it
  // is, without one), its title and year, a star for a favourite and, for the covers' review, a
  // mark on a low-resolution cover. A click opens it as a row's does: its form or its page (ADR-0054).
  function drawCard(card: Fragment, it: Item, query: string): void {
    const href = openHref(media, it.id, open, query);
    const version = state.thumbs?.[it.id];
    card.href('card-link', href).attr('card-link', 'data-id', it.id)
      .toggle('card-link', 'current', state.current[media] === it.id)
      .attr('card-link', 'title', [shownTitle(it, media), titleBelow(it, media), hasCover(it.id) ? coverTitle(it.id) : 'No cover'].filter(Boolean).join('\n'))
      .text('title', shownTitle(it, media)).text('year', year(it.release_date))
      .prop('missing', 'hidden', !it.missing_items).attr('missing', 'title', missingTitle(it)).attr('missing', 'aria-label', missingTitle(it))
      .prop('low', 'hidden', !state.covers || coverClass(state.covers.covers[it.id], state.covers.low_below) !== 'low')
      .on('card-link', 'click', (e) => {
        const m = e as MouseEvent;
        if (m.ctrlKey || m.metaKey || m.shiftKey || m.button !== 0) return; // a new tab, as any link
        e.preventDefault();
        follow(href);
      });
    // the star marks and unmarks a favourite there and then, as the table's does (ADR-0040); it
    // sits over the cover, beside the link, not in it
    if (!favorites) card.slot('star').remove();
    else {
      const star = card.slot<HTMLButtonElement>('star');
      drawStar(star, it);
      star.addEventListener('click', () => void toggleFavorite(media, star, it));
    }
    if (version) card.attr('img', 'src', thumbURL(it.id, version)).prop('img', 'hidden', false);
    else {
      // what the item is, and, while the covers are not known yet, breathing: it may still get one
      card.attr('box', 'data-media', media).toggle('box', 'pending', state.thumbs === null);
    }
  }

  // drawLayout marks which way the list is drawn, List or Covers, and, for the grid, which has
  // no column heads, shows its order: the field and the direction (ADR-0050).
  function drawLayout(): void {
    page.attr('as-list', 'aria-pressed', String(vs.layout === 'list')).attr('as-covers', 'aria-pressed', String(vs.layout === 'covers'))
      .attr('open-edit', 'aria-pressed', String(open === 'edit')).attr('open-view', 'aria-pressed', String(open === 'view'))
      .prop('grid-sort', 'hidden', false); // the list too: its dates have no head (ADR-0063)
    const by = page.slot<HTMLSelectElement>('sort-by');
    by.value = vs.sort;
    const down = vs.dir < 0;
    page.toggle('sort-dir', 'down', down)
      .attr('sort-dir', 'title', down ? 'Descending' : 'Ascending').attr('sort-dir', 'aria-label', down ? 'Descending: click for ascending' : 'Ascending: click for descending');
  }

  function drawHead(table: Fragment, pageRows: Item[]): void {
    if (!favorites) table.slot('fav-head').remove();
    table.prop('all', 'checked', pageRows.length > 0 && pageRows.every((r) => sel.has(r.id)))
      .on('all', 'change', (e) => {
        const on = checkedOf(e);
        for (const r of pageRows) { if (on) sel.add(r.id); else sel.delete(r.id); }
        drawTable();
      });
    for (const [key, title] of tableColumns(media)) {
      table.add('head', 'column', (th) => th.text('title', title)
        .on('th', 'click', () => { vs.dir = vs.sort === key ? (vs.dir === 1 ? -1 : 1) : 1; vs.sort = key; drawTable(); })
        .text('arrow', vs.dir > 0 ? ' ▲' : ' ▼').show('arrow', vs.sort === key));
    }
  }

  // drawTable draws the rows and writes the (normalized) state to the URL; push adds a
  // history entry.
  function drawTable(push = false): void {
    if (vs.cover && state.covers === null) {
      // the rows depend on the covers, still loading (followCovers draws them when they come):
      // without them every row would count as having none
      page.clear('table-wrap').add('table-wrap', 'empty', (e) => e.text('message', 'Loading the covers…'));
      drawPager(0, paging(0, 1, vs.size));
      drawSelection();
      drawActive();
      return;
    }
    const rows = filtered(media);
    const p = paging(rows.length, vs.page, vs.size);
    pages = p.pages;
    vs.page = p.page;
    const query = viewQuery(media, vs);
    state.lastQuery[media] = query;
    setURL(location.pathname + query, push);
    const pageRows = rows.slice(p.from - 1, p.from - 1 + vs.size);
    page.clear('table-wrap');
    drawLayout();
    if (rows.length && vs.layout === 'covers') {
      page.add('table-wrap', 'grid', (grid) => {
        for (const it of pageRows) grid.add('cards', 'card', (card) => drawCard(card, it, query));
      });
    } else if (rows.length) {
      page.add('table-wrap', 'table', (table) => {
        drawHead(table, pageRows);
        for (const it of pageRows) table.add('rows', 'row', (row) => drawRow(row, it, query));
      });
    } else {
      page.add('table-wrap', 'empty', (e) => e.text('message', items.length
        ? 'Nothing matches the filters.'
        : 'Nothing here yet. Use “+ Add”.'));
    }
    drawPager(rows.length, p);
    drawSelection();
    drawActive();
  }

  if (focusId) {
    const at = pageOf(filtered(media), focusId, vs.size);
    if (at >= 0) {
      vs.page = at;
      state.current[media] = focusId;
    }
  }
  // the cover icons need the covers' list and the previews the thumbnails' one, each loaded
  // once and kept up to date
  // either may arrive once the page was left: then nothing is drawn
  const wrap = page.slot('table-wrap');
  if (state.thumbs === null) loadThumbs().then(() => { if (!wrap.isConnected) return; if (vs.layout === 'covers') drawTable(); else { markCovers(); drawCoversLoading(); } });
  // with a cover filter the rows themselves depend on the covers, and the grid shows them:
  // drawn again
  const followCovers = () => { if (!wrap.isConnected) return; if (vs.cover || vs.layout === 'covers') drawTable(); else { markCovers(); drawCoversLoading(); } };
  coversChanged = followCovers;
  if (state.covers === null) loadCovers().then(followCovers);
  drawTable();
  if (focusId) page.slot('table-wrap').querySelector(`tr[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: 'center' });
}

// drawStar shows whether an item is a favourite: ★ when it is; ☆, seen on hovering over its
// row, when it is not (ADR-0040).
function drawStar(star: HTMLButtonElement, it: Item): void {
  const on = it.favorite === 'true';
  star.textContent = on ? '★' : '☆';
  star.classList.toggle('on', on);
  star.setAttribute('aria-pressed', String(on));
  const what = on ? 'Remove from the favourites' : 'Add to the favourites';
  star.title = what;
  star.setAttribute('aria-label', `${what}: ${shownTitle(it)}`);
}

// toggleFavorite marks or unmarks an item as a favourite at once, as the owner's own change:
// it keeps the row reviewed (media-shelf ADR-0023, ADR-0028). With the Favourites filter on,
// an item no longer a favourite leaves the list.
async function toggleFavorite(media: string, star: HTMLButtonElement, it: Item): Promise<void> {
  if (star.disabled) return;
  star.disabled = true;
  try {
    const file = loaded(media);
    const value = it.favorite === 'true' ? '' : 'true';
    const res = await api<ItemResponse>('PATCH', `/api/items/${media}/${encodeURIComponent(it.id)}`, { fields: { favorite: value } }, file.version);
    file.version = res.version;
    Object.assign(it, res.item);
    drawStar(star, it);
    loadReport();
    if (viewState(media).favorite && value === '') { state.stale = true; route(); }
  } catch (err) {
    await handleWriteError(err, () => loadMedia(media));
  } finally {
    star.disabled = false;
  }
}

export async function bulkReviewed(media: string, value: boolean): Promise<void> {
  const sel = selection(media);
  const ids = [...sel];
  if (value && !confirm(`Have you checked the data of ${plural(ids.length, 'item', 'items')} against your copies?`)) return;
  try {
    const file = loaded(media);
    const res = await api<ReviewedResponse>('POST', `/api/items/${media}/reviewed`, { ids, value }, file.version);
    file.version = res.version;
    for (const it of file.items) if (sel.has(it.id)) it.reviewed = String(value);
    sel.clear();
    toast(`${plural(res.changed, 'item', 'items')} updated`);
    state.stale = true;
    route();
    loadReport();
  } catch (err) {
    await handleWriteError(err, () => loadMedia(media));
  }
}

// hasCover tells whether an item has a cover: by the covers' list, WebP ones included
// (ADR-0039), or by the thumbnails' until it has loaded.
const hasCover = (id: string): boolean => Boolean(state.covers ? state.covers.covers[id] : state.thumbs?.[id]);

// coverTitle is the cover icon's tooltip: the cover's size, once the covers' list is loaded.
const coverTitle = (id: string): string => {
  const size = coverSize(state.covers?.covers[id]);
  return size ? `Cover, ${size}` : 'Has a cover';
};

// markCovers shows the cover icon on the rows on the page whose item has a cover.
function markCovers(): void {
  for (const tr of document.querySelectorAll<HTMLElement>('#view tr[data-id]')) {
    const icon = tr.querySelector<HTMLElement>('.cover-icon');
    if (!icon) continue;
    icon.hidden = !hasCover(tr.dataset.id ?? '');
    icon.title = coverTitle(tr.dataset.id ?? '');
  }
}

// coversChanged follows a change of covers on the list drawn last: its icons, or its rows
// when it is filtered by cover; nothing once another page is drawn.
let coversChanged = (): void => {};

// a cover changed in an item's drawer: the lists of covers and thumbnails follow, then the list
window.addEventListener('covers-changed', () => { void Promise.all([loadThumbs(), loadCovers()]).then(() => coversChanged()); });

// the More filters panel open, if any: one at a time, closed by a click outside it or Escape
let openMore: { btn: HTMLElement; panel: HTMLElement } | null = null;

function setMore(btn: HTMLElement, panel: HTMLElement, open: boolean): void {
  if (openMore && openMore.panel !== panel) setMore(openMore.btn, openMore.panel, false);
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  openMore = open ? { btn, panel } : null;
}

// morePanel makes btn open and close panel. The listeners of the page are added once (below),
// so drawing the list again does not add more.
function morePanel(btn: HTMLElement, panel: HTMLElement): void {
  btn.addEventListener('click', () => setMore(btn, panel, panel.hidden === true));
}

document.addEventListener('mousedown', (e) => {
  if (!openMore || !openMore.btn.isConnected) { openMore = null; return; }
  const t = e.target as Node;
  if (!openMore.panel.contains(t) && !openMore.btn.contains(t)) setMore(openMore.btn, openMore.panel, false);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !openMore) return;
  const { btn, panel } = openMore;
  const inside = panel.contains(document.activeElement);
  setMore(btn, panel, false);
  if (inside) btn.focus();
});

// the layout each collection was last shown in (ADR-0048), kept in the browser; it is a
// convenience, so a browser that keeps nothing shows the table
const LAYOUT_KEY = 'media-shelf.layout.';
function rememberedLayout(media: string): Layout {
  try { return localStorage.getItem(LAYOUT_KEY + media) === 'covers' ? 'covers' : 'list'; } catch { return 'list'; }
}
function rememberLayout(media: string, layout: Layout): void {
  try { localStorage.setItem(LAYOUT_KEY + media, layout); } catch { /* not kept: fine */ }
}

// what a click on an item opens in each collection (ADR-0054), kept in the browser as the
// layout is; a browser that keeps nothing opens the form, as before
const OPEN_KEY = 'media-shelf.open.';
function rememberedOpen(media: string): OpenMode {
  try { return localStorage.getItem(OPEN_KEY + media) === 'view' ? 'view' : 'edit'; } catch { return 'edit'; }
}
function rememberOpen(media: string, mode: OpenMode): void {
  try { localStorage.setItem(OPEN_KEY + media, mode); } catch { /* not kept: fine */ }
}

// missingTitle says what an item lacks, for the incomplete chip and the grid's mark.
function missingTitle(it: Item): string {
  return 'Missing: ' + list(it.missing_items).map((x) => valueLabel('missing_items', x)).join(', ');
}
