// Storage: what the data takes on disk (data files, item images, photos, trash and thumbnail
// caches, ADR-0045), reached from the settings menu. The figures come from GET /api/stats,
// measured when asked; core/stats.ts turns them into cards. The last ones are kept while the
// app is open and shown at once on coming back, while new ones are taken (ADR-0065).

import { api } from '../core/api.js';
import type { StatsResponse } from '../core/api-types.js';
import { $ } from '../core/dom.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { mediaKeys, schema } from '../core/model.js';
import { keepLatest } from '../core/latest.js';
import { computedText, storageCards, type StatCard } from '../core/stats.js';
import { type Fragment, render } from '../core/template.js';
import { detailHref, slugOf } from '../core/urls.js';

// figures are the folders' measures, kept while the app is open: coming back, the last ones are
// drawn at once while new ones are taken, the page saying so (ADR-0065).
const figures = keepLatest(() => api<StatsResponse>('GET', '/api/stats'));

export function renderStorage(): void {
  const page = render('views/storage').mount($('#view'));
  void draw(page);
}

// draw draws the last figures at once, if any, measures the folders again and draws the new
// ones, unless the page was left meanwhile (its cards are no longer on the page).
async function draw(page: Fragment): Promise<void> {
  const here = page.slot('cards');
  const spinner = page.slot('spinner');
  const last = figures.last;
  if (last) {
    drawCards(page, last);
    here.classList.add('stale');
    page.text('note', `${computedText(last)} · measuring again…`);
  }
  let stats: StatsResponse;
  try {
    stats = await figures.refresh();
  } catch (err) {
    if (!here.isConnected) return;
    spinner.hidden = true;
    here.classList.remove('stale');
    const why = err instanceof Error ? err.message : String(err);
    page.text('note', last ? `${computedText(last)} · could not measure again: ${why}` : `The folders could not be measured: ${why}`);
    return;
  }
  if (!here.isConnected) return;
  spinner.hidden = true;
  here.classList.remove('stale');
  page.text('note', computedText(stats));
  drawCards(page, stats);
}

// drawCards draws the cards of some figures, in place of any drawn before.
function drawCards(page: Fragment, stats: StatsResponse): void {
  // a largest image leads to its item's page, read only (ADR-0054), as any page leads to
  // another: Back comes back here. Not to its form in the drawer, which opens over the item's
  // list and, closed by a click on that list, came back here instead.
  const media = mediaKeys().map((m) => ({ media: m, label: MEDIA_LABELS[m] || m, prefix: schema().media_types[m]!.id_prefix, list: `/${slugOf(m)}`, item: (id: string) => detailHref(m, id) }));
  page.clear('cards');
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
