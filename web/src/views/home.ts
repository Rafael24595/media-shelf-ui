// Summary: totals per collection, queue reasons, wishlist, missing pieces and genres; every
// figure links to its filtered view. The markup is in home.html (ADR-0012), the figures come
// from core/summary.ts and core/wishlist.ts.

import { $, pct } from '../core/dom.js';
import { CONSUMED_LABEL, MEDIA_LABELS, MISSING_LABELS, REASON_LABELS } from '../core/labels.js';
import { parseView, viewQuery, type ListView } from '../core/listview.js';
import { summary, type CollectionSummary, type CrossCount } from '../core/summary.js';
import { render, type Fragment } from '../core/template.js';
import { slugOf } from '../core/urls.js';
import { PRIORITY_LABELS, wishSummary } from '../core/wishlist.js';

// Every figure links to its view with only that filter (ADR-0005 URLs), discarding the
// filters used before in that collection.
const to = (m: string, params: Partial<ListView> = {}): string => `/${slugOf(m)}${viewQuery(m, Object.assign(parseView(m, new URLSearchParams()), params))}`;
const listFilter = (m: string, field: string, value: string): string => to(m, { lists: { [field]: { values: new Set([value]), all: false } } });

export function renderHome(): void {
  const s = summary();
  const page = render('views/home');

  for (const c of s.collections) page.add('collections', 'collection', (card) => fillCollection(card, c));
  page.text('total', s.total).text('reviewed', `${pct(s.reviewed, s.total)}%`);

  page.text('queue-count', s.queue.open);
  for (const { reason, count } of s.queue.reasons) {
    page.add('reasons', 'reason', (row) => row.text('label', REASON_LABELS[reason] || reason)
      .href('label', `/queue?reason=${encodeURIComponent(reason)}`).text('count', count));
  }

  const wishes = wishSummary();
  page.text('wishlist-count', wishes.wanted);
  for (const { priority, count } of wishes.byPriority) {
    page.add('priorities', 'priority', (row) => row.text('label', `${PRIORITY_LABELS[priority] || priority} priority`)
      .href('label', `/wishlist?priority=${encodeURIComponent(priority)}`).text('count', count));
  }

  page.show('missing', s.missing.length > 0).show('missing-empty', s.missing.length === 0);
  if (s.missing.length) crossRows(page, 'missing', 'missing_items', s.missing, (k) => MISSING_LABELS[k] || k);
  crossRows(page, 'genres', 'genre', s.genres, (k) => k);

  page.show('photos', s.photos !== null);
  if (s.photos) page.text('photos-pending', s.photos.pending).text('photos-review', s.photos.review);

  page.show('proposals', s.proposals > 0);
  if (s.proposals) page.text('proposals-count', s.proposals);

  page.mount($('#view'));
}

function fillCollection(card: Fragment, c: CollectionSummary): void {
  const m = c.media;
  card.text('name', MEDIA_LABELS[m] || m).href('name', to(m))
    .text('count', c.total).href('count', to(m))
    .href('consumed', to(m, { consumed: 'true' }))
    .text('consumed-label', CONSUMED_LABEL[m] || 'Consumed')
    .text('consumed-value', `${c.consumed} (${pct(c.consumed, c.total)}%)`)
    .href('reviewed', to(m, { reviewed: 'true' }))
    .text('reviewed-value', `${c.reviewed} (${pct(c.reviewed, c.total)}%)`)
    .href('incomplete', to(m, { incomplete: true }))
    .text('incomplete-value', c.incomplete)
    .attr('reviewed-bar', 'style', `width:${pct(c.reviewed, c.total)}%`)
    .show('formats', c.formats.length > 0)
    .show('empty', c.formats.length === 0);
  for (const { value, count } of c.formats) {
    card.add('formats', 'format', (row) => row.text('label', value).href('label', listFilter(m, c.formatField, value)).text('count', count));
  }
}

// crossRows lists values counted across media types: one link when a value appears in one
// type, else one link per type.
function crossRows(page: Fragment, list: string, field: string, values: CrossCount[], label: (value: string) => string): void {
  for (const { value, total, perMedia } of values) {
    if (perMedia.length === 1) {
      const only = perMedia[0]?.media ?? '';
      page.add(list, 'value', (row) => row.text('label', label(value)).href('label', listFilter(only, field, value)).text('count', total));
      continue;
    }
    page.add(list, 'value-per-media', (row) => {
      row.text('label', label(value)).text('count', total);
      for (const { media, count } of perMedia) {
        row.add('media', 'media-link', (link) => link.text('link', `${MEDIA_LABELS[media]} ${count}`).href('link', listFilter(media, field, value)));
      }
    });
  }
}
