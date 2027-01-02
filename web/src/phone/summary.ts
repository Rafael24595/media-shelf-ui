// Summary (/summary, ADR-0069): the computer's figures (core/summary.ts, core/timeline.ts) in one
// column. What the phone can open is a link: a collection's list, its consumed by date, a
// record, the queue by reason, the wishlist, the photos and the proposals; the rest, which the
// phone's list cannot filter by, is a number. Drawn from the loaded data, so the copy answers
// it offline too (ADR-0058).

import { pct, todayISO } from '../core/dom.js';
import { CONSUMED_LABEL, MEDIA_LABELS, MISSING_LABELS, REASON_LABELS } from '../core/labels.js';
import { summary, type CollectionSummary, type CrossCount } from '../core/summary.js';
import { render, type Fragment } from '../core/template.js';
import { wireMonthKey } from '../core/monthkey.js';
import { addedFigure, ago, askedYear, barHeights, consumedFigure, migrationMark, segments, since, timeline, undatedNote, yearBounds, yearOnlyText, yearQuery, yearsHeading, type Dated, type MonthCount } from '../core/timeline.js';
import { PRIORITY_LABELS, wishSummary } from '../core/wishlist.js';

// listOf is a collection's list on the phone, sorted as asked
const listOf = (media: string, sort = ''): string =>
  `/?${new URLSearchParams({ in: media, ...(sort ? { sort, order: 'desc' } : {}) })}`;
const recordOf = (d: Dated): string => `/item/${encodeURIComponent(d.media)}/${encodeURIComponent(d.id)}`;

export function renderSummary(view: HTMLElement): void {
  const s = summary();
  const page = render('phone/summary');
  page.text('total', s.total).text('reviewed', `${pct(s.reviewed, s.total)}%`);
  for (const c of s.collections) page.add('collections', 'collection', (card) => fillCollection(card, c));

  fillOverTime(page);

  page.show('proposals', s.proposals > 0);
  if (s.proposals) page.text('proposals-count', s.proposals);

  page.text('queue-count', s.queue.open);
  for (const { reason, count } of s.queue.reasons) {
    page.add('reasons', 'reason', (row) => row.text('label', REASON_LABELS[reason] || reason)
      .href('label', `/review?${new URLSearchParams({ reason })}`).text('count', count));
  }

  const wishes = wishSummary();
  page.text('wishlist-count', wishes.wanted);
  for (const { priority, count } of wishes.byPriority) {
    page.add('priorities', 'priority', (row) => row.text('label', `${PRIORITY_LABELS[priority] || priority} priority`).text('count', count));
  }

  page.show('missing-empty', s.missing.length === 0);
  crossRows(page, 'missing', s.missing, (k) => MISSING_LABELS[k] || k);
  crossRows(page, 'genres', s.genres, (k) => k);

  page.show('photos', s.photos !== null);
  if (s.photos) page.text('photos-pending', s.photos.pending).text('photos-pending-2', s.photos.pending).text('photos-review', s.photos.review);

  page.mount(view);
}

function fillCollection(card: Fragment, c: CollectionSummary): void {
  card.attr('dot', 'data-media', c.media); // its colour, the key of the bars (ADR-0070)
  const m = c.media;
  card.text('name', MEDIA_LABELS[m] || m).href('name', listOf(m))
    .text('count', c.total).href('count', listOf(m))
    .text('consumed-label', CONSUMED_LABEL[m] || 'Consumed').href('consumed', listOf(m, 'consumed_on'))
    .text('consumed-value', `${c.consumed} (${pct(c.consumed, c.total)}%)`)
    .text('reviewed-value', `${c.reviewed} (${pct(c.reviewed, c.total)}%)`)
    .text('incomplete-value', c.incomplete)
    .show('formats', c.formats.length > 0);
  for (const { value, count } of c.formats) card.add('formats', 'format', (row) => row.text('label', value).text('count', count));
}

function fillOverTime(page: Fragment): void {
  const today = todayISO();
  const { first, last } = yearBounds(today);
  // the year the address asks for, else today's (ADR-0088)
  let year = askedYear(location.search, { first, last });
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
    history.replaceState(history.state, '', '/summary' + yearQuery(year, last)); // in place (ADR-0088)
    draw();
  };
  page.on('prev', 'click', () => step(-1)).on('next', 'click', () => step(1));
  draw();
  // the lists are of now, whatever the year shown
  const t = timeline(today);
  const rows = (slot: string, list: Dated[], when: (d: Dated) => string) => {
    for (const d of list) page.add(slot, 'row', (r) => r.text('title', d.title).href('title', recordOf(d)).text('when', when(d)));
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
    page.add('years', 'year', (k) => k.href('link', listOf(years.media, 'consumed_on'))
      .text('label', f.label).text('count', f.count).text('before', f.before));
  }
  page.text('years-head', yearsHeading(year)).text('undated', undatedNote(t.undated));
  const added = addedFigure(t.added, year);
  page.text('added-label', added.label).text('added', added.count).text('added-before', added.before);
  const heights = barHeights(t.months);
  t.months.forEach((m, i) => page.add('months', 'month', (b) => {
    fillBar(b.slot('bar'), m);
    b.text('label', m.label.slice(0, 1)).text('count', m.count || '')
      .attr('bar', 'style', `height:${heights[i]}%`).attr('month', 'aria-label', `${m.label}: ${m.count}`);
  }));
  wireMonthKey({ months: t.months, bars: page.slot('months'), key: page.slot('legend'), name: (m) => MEDIA_LABELS[m] || m, mark: migrationMark(t.months, t.undated), undated: t.undated });
  page.text('year-only', yearOnlyText(t.yearOnly));
}

// crossRows lists values counted across media types, with their count per type when more
// than one has them.
function crossRows(page: Fragment, list: string, values: CrossCount[], label: (value: string) => string): void {
  for (const { value, total, perMedia } of values) {
    const per = perMedia.length > 1 ? ` (${perMedia.map(({ media, count }) => `${MEDIA_LABELS[media] || media} ${count}`).join(', ')})` : '';
    page.add(list, 'value', (row) => row.text('label', label(value) + per).text('count', total));
  }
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
