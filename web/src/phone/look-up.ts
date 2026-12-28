// Look up (ADR-0033): one collection at a time, or the wishlist, sorted as the computer's list
// can be (by id unless another column is chosen, either way), narrowed by a search, as a list
// or a grid of covers, the favourites starred (ADR-0061). The collection, the sort, the
// search and the layout live in the address (?in=…&sort=…&order=desc&q=…&view=covers), so
// Back comes back to them; the layout chosen last is also the next one's.

import type { Item } from '../core/api-types.js';
import { listThumbURL } from '../core/images.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { loaded, mediaKeys, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { browse, ordered, sorts, subtitle, title } from './show.js';

const PAGE = 100; // rows drawn at a time; "Show more" draws the next ones
const LAYOUT = 'media-shelf-phone-layout'; // where the layout chosen last is remembered

const rowsOf = (key: string): Item[] => (key === 'wish' ? wishlistFile().items : loaded(key).items);

type Layout = 'list' | 'covers';

// lastLayout is the layout chosen last on this phone; the list without one, or no storage.
function lastLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT) === 'covers' ? 'covers' : 'list';
  } catch {
    return 'list';
  }
}

function keepLayout(layout: Layout): void {
  try {
    localStorage.setItem(LAYOUT, layout);
  } catch {
    // not remembered: the address still has it
  }
}

export function renderLookUp(view: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const keys = [...mediaKeys(), 'wish'];
  let query = params.get('q') || '';
  // the collection asked for, else the first one with something in it
  let shown = keys.includes(params.get('in') || '') ? params.get('in')! : keys.find((k) => rowsOf(k).length) ?? keys[0]!;
  // the sort: a column of the computer's list (?sort=), and its direction (?order=desc)
  const sortOf = (key: string, asked: string | null) => (sorts(key).some(([c]) => c === asked) ? asked! : 'id');
  let sort = sortOf(shown, params.get('sort'));
  let dir: 1 | -1 = params.get('order') === 'desc' ? -1 : 1;
  let layout: Layout = params.get('view') === 'covers' ? 'covers' : params.get('view') === 'list' ? 'list' : lastLayout();
  // the rows drawn: as many as when the page was left, when Back comes back to it
  let limit = Math.max(PAGE, Number(history.state?.rows) || 0);
  const page = render('phone/look-up').mount(view);
  const input = page.slot<HTMLInputElement>('query');
  input.value = query;

  const remember = () => {
    const q = new URLSearchParams({ in: shown });
    if (sort !== 'id') q.set('sort', sort);
    if (dir < 0) q.set('order', 'desc');
    if (query) q.set('q', query);
    if (layout === 'covers') q.set('view', 'covers');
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
        c.text('label', `${name} ${rowsOf(key).length}`).on('label', 'click', () => {
          shown = key;
          sort = sortOf(key, sort); // the wishlist sorts by fewer columns
          limit = PAGE;
          remember();
          markChips();
          drawSorts();
          drawRows();
        });
        chips.set(key, c.slot('label'));
      });
    }
    markChips();
  };
  const drawRows = () => {
    history.replaceState({ ...history.state, rows: limit }, '');
    page.clear('results');
    page.clear('tiles');
    const rows = ordered(browse(rowsOf(shown), query), sort, dir, shown === 'wish');
    page.text('hint', !rows.length ? (query ? 'Nothing found.' : 'Nothing here yet.')
      : query ? `${rows.length} found.` : '');
    const grid = layout === 'covers';
    for (const item of rows.slice(0, limit)) {
      const version = shown === 'wish' ? undefined : state.thumbs?.[item.id];
      page.add(grid ? 'tiles' : 'results', grid ? 'tile' : 'result', (r) => {
        r.href('link', shown === 'wish' ? `/wish/${encodeURIComponent(item.id)}` : `/item/${encodeURIComponent(shown)}/${encodeURIComponent(item.id)}`)
          .text('title', title(item)).show('star', item.favorite === 'true');
        if (!grid) r.text('sub', subtitle(item));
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
  const drawSorts = () => {
    page.clear('order');
    for (const [column, name] of sorts(shown)) page.add('order', 'option', (f) => f.text('name', name).prop('name', 'value', column));
    select.value = sort;
  };
  select.addEventListener('change', () => { sort = select.value; limit = PAGE; remember(); drawRows(); });
  const drawTools = () => {
    page.text('dir', dir > 0 ? '↑' : '↓').attr('dir', 'aria-label', dir > 0 ? 'Ascending: tap for descending' : 'Descending: tap for ascending');
    // the icon of the layout a tap goes to (show() would remove it for good)
    page.slot('to-grid').toggleAttribute('hidden', layout !== 'list');
    page.slot('to-list').toggleAttribute('hidden', layout !== 'covers');
    page.attr('layout', 'aria-label', layout === 'list' ? 'Show as covers' : 'Show as a list');
    page.slot('results').hidden = layout !== 'list';
    page.slot('tiles').hidden = layout !== 'covers';
  };
  page.on('dir', 'click', () => { dir = dir > 0 ? -1 : 1; remember(); drawTools(); drawRows(); });
  page.on('layout', 'click', () => {
    layout = layout === 'list' ? 'covers' : 'list';
    keepLayout(layout);
    remember();
    drawTools();
    drawRows();
  });
  page.on('more', 'click', () => { limit += PAGE; drawRows(); });
  input.addEventListener('input', () => { query = input.value; limit = PAGE; remember(); drawRows(); });
  remember();
  drawChips();
  drawSorts();
  drawTools();
  drawRows();
  page.slot('chips').querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
