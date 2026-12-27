// Look up (ADR-0033): one collection at a time, or the wishlist, in the order chosen (by id,
// as on the computer, unless another is chosen) and narrowed by a search. The collection, the
// order and the search live in the address (?in=…&order=…&q=…), so Back comes back to them.

import type { Item } from '../core/api-types.js';
import { listThumbURL } from '../core/images.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { loaded, mediaKeys, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { browse, ORDERS, ordered, subtitle, title } from './show.js';

const PAGE = 100; // rows drawn at a time; "Show more" draws the next ones

const rowsOf = (key: string): Item[] => (key === 'wish' ? wishlistFile().items : loaded(key).items);

export function renderLookUp(view: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const keys = [...mediaKeys(), 'wish'];
  let query = params.get('q') || '';
  // the collection asked for, else the first one with something in it
  let shown = keys.includes(params.get('in') || '') ? params.get('in')! : keys.find((k) => rowsOf(k).length) ?? keys[0]!;
  let order = ORDERS.some((o) => o.key === params.get('order')) ? params.get('order')! : ORDERS[0]!.key;
  // the rows drawn: as many as when the page was left, when Back comes back to it
  let limit = Math.max(PAGE, Number(history.state?.rows) || 0);
  const page = render('phone/look-up').mount(view);
  const input = page.slot<HTMLInputElement>('query');
  input.value = query;

  const remember = () => {
    const q = new URLSearchParams({ in: shown });
    if (order !== ORDERS[0]!.key) q.set('order', order);
    if (query) q.set('q', query);
    history.replaceState(history.state, '', `/?${q}`);
  };
  // the chips are drawn once; choosing one only marks it, so the row keeps where it was
  // scrolled to and the chip chosen stays in sight
  const chips = new Map<string, HTMLElement>();
  const markChips = () => { for (const [key, chip] of chips) chip.classList.toggle('on', shown === key); };
  const drawChips = () => {
    page.clear('chips');
    for (const key of keys) {
      const name = key === 'wish' ? 'Wishlist' : MEDIA_LABELS[key] || key;
      page.add('chips', 'chip', (c) => {
        c.text('label', `${name} ${rowsOf(key).length}`).on('label', 'click', () => { shown = key; limit = PAGE; remember(); markChips(); drawRows(); });
        chips.set(key, c.slot('label'));
      });
    }
    markChips();
  };
  const drawRows = () => {
    history.replaceState({ ...history.state, rows: limit }, '');
    page.clear('results');
    const rows = ordered(browse(rowsOf(shown), query), order, shown === 'wish');
    page.text('hint', !rows.length ? (query ? 'Nothing found.' : 'Nothing here yet.')
      : query ? `${rows.length} found.` : '');
    for (const item of rows.slice(0, limit)) {
      const version = shown === 'wish' ? undefined : state.thumbs?.[item.id];
      page.add('results', 'result', (r) => {
        r.href('link', shown === 'wish' ? `/wish/${encodeURIComponent(item.id)}` : `/item/${encodeURIComponent(shown)}/${encodeURIComponent(item.id)}`)
          .text('title', title(item)).text('sub', subtitle(item));
        // the box shows what the item is while no cover is seen: none, or none offline (phone.css)
        r.attr('cover-box', 'data-media', shown === 'wish' ? item.media_type || '' : shown);
        if (version) r.attr('cover', 'src', listThumbURL(item.id, version));
      });
    }
    const more = page.slot<HTMLButtonElement>('more');
    more.hidden = rows.length <= limit;
    more.textContent = `Show more (${rows.length - limit} left)`;
  };
  const select = page.slot<HTMLSelectElement>('order');
  for (const o of ORDERS) page.add('order', 'option', (f) => f.text('name', o.name).prop('name', 'value', o.key));
  select.value = order;
  select.addEventListener('change', () => { order = select.value; limit = PAGE; remember(); drawRows(); });
  page.on('more', 'click', () => { limit += PAGE; drawRows(); });
  input.addEventListener('input', () => { query = input.value; limit = PAGE; remember(); drawRows(); });
  remember();
  drawChips();
  drawRows();
  page.slot('chips').querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
