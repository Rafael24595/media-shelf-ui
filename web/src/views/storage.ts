// Storage: what the data takes on disk (data files, item images, photos, trash and thumbnail
// caches, ADR-0045), reached from the settings menu. The figures come from GET /api/stats,
// measured when asked; core/stats.ts turns them into cards.

import { api } from '../core/api.js';
import type { StatsResponse } from '../core/api-types.js';
import { $ } from '../core/dom.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { mediaKeys, schema } from '../core/model.js';
import { computedText, storageCards, type StatCard } from '../core/stats.js';
import { type Fragment, render } from '../core/template.js';
import { detailHref, slugOf } from '../core/urls.js';

export function renderStorage(): void {
  const page = render('views/storage').mount($('#view'));
  void draw(page);
}

// draw measures the folders and draws the cards, unless the page was left meanwhile (its
// cards are no longer on the page).
async function draw(page: Fragment): Promise<void> {
  const here = page.slot('cards');
  let stats: StatsResponse;
  try {
    stats = await api<StatsResponse>('GET', '/api/stats');
  } catch (err) {
    if (here.isConnected) page.show('spinner', false).text('note', 'The folders could not be measured: ' + (err instanceof Error ? err.message : String(err)));
    return;
  }
  if (!here.isConnected) return;
  // a largest image leads to its item's page, read only (ADR-0054), as any page leads to
  // another: Back comes back here. Not to its form in the drawer, which opens over the item's
  // list and, closed by a click on that list, came back here instead.
  const media = mediaKeys().map((m) => ({ media: m, label: MEDIA_LABELS[m] || m, prefix: schema().media_types[m]!.id_prefix, list: `/${slugOf(m)}`, item: (id: string) => detailHref(m, id) }));
  page.show('spinner', false).text('note', computedText(stats));
  for (const c of storageCards(stats, media)) page.add('cards', 'card', (card) => fillCard(card, c));
}

function fillCard(card: Fragment, c: StatCard): void {
  card.text('title', c.title).text('big', c.big).text('sub', c.sub).show('rows', c.rows.length > 0);
  if (c.href) card.href('title', c.href);
  for (const r of c.rows) {
    card.add('rows', 'row', (row) => {
      row.text('label', r.label).text('value', r.value);
      if (r.href) row.href('label', r.href);
      if (r.note) row.attr('label', 'title', r.note);
    });
  }
}
