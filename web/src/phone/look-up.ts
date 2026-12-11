// Look up (ADR-0033): one collection at a time, or the wishlist, listed by title and narrowed
// by a search. The collection and the search live in the address (?in=…&q=…), so Back comes
// back to them.

import type { Item } from '../core/api-types.js';
import { thumbURL } from '../core/images.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { loaded, mediaKeys, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { browse, subtitle, title } from './show.js';

const PAGE = 100; // rows drawn at a time; "Show more" draws the next ones

const rowsOf = (key: string): Item[] => (key === 'wish' ? wishlistFile().items : loaded(key).items);

export function renderLookUp(view: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const keys = [...mediaKeys(), 'wish'];
  let query = params.get('q') || '';
  // the collection asked for, else the first one with something in it
  let shown = keys.includes(params.get('in') || '') ? params.get('in')! : keys.find((k) => rowsOf(k).length) ?? keys[0]!;
  let limit = PAGE;
  const page = render('phone/look-up').mount(view);
  const input = page.slot<HTMLInputElement>('query');
  input.value = query;

  const remember = () => {
    const q = new URLSearchParams({ in: shown });
    if (query) q.set('q', query);
    history.replaceState(history.state, '', `/?${q}`);
  };
  const drawChips = () => {
    page.clear('chips');
    for (const key of keys) {
      const name = key === 'wish' ? 'Wishlist' : MEDIA_LABELS[key] || key;
      page.add('chips', 'chip', (c) => c.text('label', `${name} ${rowsOf(key).length}`).toggle('label', 'on', shown === key)
        .on('label', 'click', () => { shown = key; limit = PAGE; remember(); drawChips(); drawRows(); }));
    }
  };
  const drawRows = () => {
    page.clear('results');
    const rows = browse(rowsOf(shown), query);
    page.text('hint', !rows.length ? (query ? 'Nothing found.' : 'Nothing here yet.')
      : query ? `${rows.length} found.` : '');
    for (const item of rows.slice(0, limit)) {
      const version = shown === 'wish' ? undefined : state.thumbs?.[item.id];
      page.add('results', 'result', (r) => {
        r.href('link', shown === 'wish' ? `/wish/${encodeURIComponent(item.id)}` : `/item/${encodeURIComponent(shown)}/${encodeURIComponent(item.id)}`)
          .text('title', title(item)).text('sub', subtitle(item));
        if (version) r.attr('cover', 'src', thumbURL(item.id, version));
      });
    }
    const more = page.slot<HTMLButtonElement>('more');
    more.hidden = rows.length <= limit;
    more.textContent = `Show more (${rows.length - limit} left)`;
  };
  page.on('more', 'click', () => { limit += PAGE; drawRows(); });
  input.addEventListener('input', () => { query = input.value; limit = PAGE; remember(); drawRows(); });
  remember();
  drawChips();
  drawRows();
  page.slot('chips').querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
