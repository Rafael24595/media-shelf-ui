// The navigation bar (collections with counts, wishlist, queue, photos, proposals).

import { $, el } from '../core/dom.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { canNotify, mediaKeys, proposedCount, schema } from '../core/model.js';
import { state } from '../core/state.js';
import { listHref } from '../core/urls.js';

// renderNav draws the bar; active is the key of the entry shown as current.
export function renderNav(active: string): void {
  const nav = $('#nav');
  nav.replaceChildren();
  const link = (href: string, text: string, key: string, count?: number) =>
    el('a', { href, class: active === key ? 'active' : '' }, text, count !== undefined ? el('span', { class: 'count' }, count) : null);
  nav.append(link('/', 'Summary', 'home'));
  for (const m of mediaKeys()) {
    nav.append(link(listHref(m), MEDIA_LABELS[m] || schema().media_types[m]?.label || m, m, state.data[m]?.items.length));
  }
  const wanted = (state.wishlist?.items || []).filter((w) => w.status === 'wanted').length;
  nav.append(link('/wishlist', 'Wishlist', 'wishlist', wanted));
  const open = (state.queue?.items || []).filter((e) => e.status === 'open').length;
  nav.append(link('/queue', 'Review queue', 'queue', open));
  if (state.photos?.configured) {
    nav.append(link('/photos', 'Photos', 'photos', state.photos.list.filter((p) => p.folder === 'pending').length));
  }
  if (state.requests?.configured && (state.requests.list.length || canNotify())) {
    nav.append(link('/proposals', 'Proposals', 'proposals', proposedCount()));
  }
}
