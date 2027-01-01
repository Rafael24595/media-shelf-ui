// Summary: totals per collection, queue reasons, wishlist, missing pieces and genres; every
// figure links to its filtered view. The markup is in home.html (ADR-0012), the figures come
// from core/summary.ts and core/wishlist.ts.

import { $, pct, todayISO } from '../core/dom.js';
import { CONSUMED_LABEL, MEDIA_LABELS, MISSING_LABELS, REASON_LABELS } from '../core/labels.js';
import { wireMonthKey } from '../core/monthkey.js';
import { addedFigure, ago, barHeights, consumedFigure, migrationMark, segments, since, timeline, undatedNote, yearBounds, yearOnlyText, yearsHeading, type Dated, type MonthCount } from '../core/timeline.js';
import { parseView, viewQuery, type ListView } from '../core/listview.js';
import { summary, type CollectionSummary, type CrossCount } from '../core/summary.js';
import { render, type Fragment } from '../core/template.js';
import { detailHref, slugOf } from '../core/urls.js';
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

  fillOverTime(page);

  page.show('photos', s.photos !== null);
  if (s.photos) page.text('photos-pending', s.photos.pending).text('photos-review', s.photos.review);

  page.show('proposals', s.proposals > 0);
  if (s.proposals) page.text('proposals-count', s.proposals);

  page.mount($('#view'));
}

function fillCollection(card: Fragment, c: CollectionSummary): void {
  card.attr('dot', 'data-media', c.media); // its colour, the key of the bars (ADR-0070)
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

// fillOverTime fills the Over time card (ADR-0068): each year's figure opens its collection's
// consumed, the latest first; each title its page. What was consumed before the migration is
// said once, apart (media-shelf ADR-0034).
function fillOverTime(page: Fragment): void {
  const today = todayISO();
  const { first, last } = yearBounds(today);
  let year = last;
  const draw = () => {
    page.text('year', year);
    page.slot('prev').toggleAttribute('disabled', year <= first);
    page.slot('next').toggleAttribute('disabled', year >= last);
    fillYear(page, today, year);
  };
  const step = (by: number) => {
    const to = String(Number(year) + by);
    if (to < first || to > last) return;
    year = to;
    draw();
  };
  page.on('prev', 'click', () => step(-1)).on('next', 'click', () => step(1));
  draw();
  // the lists are of now, whatever the year shown
  const t = timeline(today);
  const rows = (slot: string, list: Dated[], when: (d: Dated) => string) => {
    for (const d of list) page.add(slot, 'row', (r) => r.text('title', d.title).href('title', detailHref(d.media, d.id)).text('when', when(d)));
  };
  rows('latest', t.latest, (d) => ago(d.date, today));
  rows('waiting', t.waiting, (d) => since(d.date));
  page.show('latest-empty', t.latest.length === 0).show('waiting-empty', t.waiting.length === 0);
}

// fillYear draws the year's part of the card (ADR-0076): its figures against the year before,
// its months, and their key; drawn again as the year changes.
function fillYear(page: Fragment, today: string, year: string): void {
  const t = timeline(today, year);
  page.clear('years').clear('months');
  for (const years of t.consumed) {
    const f = consumedFigure(years, MEDIA_LABELS[years.media] || years.media, CONSUMED_LABEL[years.media] || 'Consumed');
    page.add('years', 'year', (k) => k.href('link', to(years.media, { consumed: 'true', sort: 'consumed_on', dir: -1 }))
      .text('label', f.label).text('count', f.count).text('before', f.before));
  }
  page.text('years-head', yearsHeading(year)).text('undated', undatedNote(t.undated));
  const added = addedFigure(t.added, year);
  page.text('added-label', added.label).text('added', added.count).text('added-before', added.before);
  const heights = barHeights(t.months);
  t.months.forEach((m, i) => page.add('months', 'month', (b) => {
    fillBar(b.slot('bar'), m);
    b.text('label', m.label).text('count', m.count || '')
      .attr('bar', 'style', `height:${heights[i]}%`).attr('month', 'title', `${m.month}: ${m.count}`);
  }));
  wireMonthKey({ months: t.months, bars: page.slot('months'), key: page.slot('legend'), name: (m) => MEDIA_LABELS[m] || m, mark: migrationMark(t.months, t.undated), undated: t.undated });
  page.text('year-only', yearOnlyText(t.yearOnly));
}

// fillBar splits a month's bar by media type (ADR-0070): in the themes without the
// kinds' colours the parts are clear, and the bar shows as the theme draws it
function fillBar(bar: HTMLElement, month: MonthCount | undefined): void {
  if (!month) return;
  for (const { media, share } of segments(month)) {
    const seg = document.createElement('i');
    seg.className = 'month-seg';
    seg.dataset.media = media; // its colour (core/kinds.ts)
    seg.style.height = `${share}%`;
    bar.append(seg);
  }
}
