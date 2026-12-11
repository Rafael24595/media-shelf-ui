// Look up (ADR-0033): a search across the collections and the wishlist; the query and the
// media type chosen live in the address (?q=…&in=…), so Back comes back to the results.

import { thumbURL } from '../core/images.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { loaded, mediaKeys, wishlistFile } from '../core/model.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';
import { search, subtitle, title } from './show.js';

const SHOWN = 60;

export function renderLookUp(view: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  let query = params.get('q') || '';
  let only = params.get('in') || '';
  const page = render('phone/look-up').mount(view);
  const input = page.slot<HTMLInputElement>('query');
  input.value = query;

  const remember = () => {
    const q = new URLSearchParams();
    if (query) q.set('q', query);
    if (only) q.set('in', only);
    history.replaceState(null, '', q.size ? `/?${q}` : '/');
  };
  const drawChips = () => {
    page.clear('chips');
    const choices: [string, string][] = [['', 'All'], ...mediaKeys().map((m): [string, string] => [m, MEDIA_LABELS[m] || m]), ['wish', 'Wishlist']];
    for (const [key, name] of choices) {
      page.add('chips', 'chip', (c) => c.text('label', name).toggle('label', 'on', only === key)
        .on('label', 'click', () => { only = key; remember(); drawChips(); drawResults(); }));
    }
  };
  const drawResults = () => {
    page.clear('results');
    const collections = Object.fromEntries(mediaKeys().map((m) => [m, loaded(m).items]));
    const found = search(query, collections, wishlistFile().items, only);
    const owned = mediaKeys().reduce((n, m) => n + loaded(m).items.length, 0);
    page.text('hint', !query.trim() ? `Search ${owned} items and ${wishlistFile().items.length} wishes.`
      : !found.length ? 'Nothing found.'
        : found.length > SHOWN ? `${found.length} found; the first ${SHOWN} are shown: add a word to narrow it down.`
          : `${found.length} found.`);
    for (const f of found.slice(0, SHOWN)) {
      const version = f.media === 'wish' ? undefined : state.thumbs?.[f.item.id];
      page.add('results', 'result', (r) => {
        r.href('link', f.media === 'wish' ? `/wish/${encodeURIComponent(f.item.id)}` : `/item/${encodeURIComponent(f.media)}/${encodeURIComponent(f.item.id)}`)
          .text('title', title(f.item)).text('sub', subtitle(f));
        if (version) r.attr('cover', 'src', thumbURL(f.item.id, version));
      });
    }
  };
  input.addEventListener('input', () => { query = input.value; remember(); drawResults(); });
  drawChips();
  drawResults();
  if (!query) input.focus();
}
