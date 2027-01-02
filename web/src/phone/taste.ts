// Taste (/summary/taste, ADR-0082): the taste profile (ADR-0078) on the phone, a branch of its
// Summary, in one column: the most and least favoured features, each on two lines, and the
// decades. No affinity map: a feature with few rows says so beside its bar. The profile comes
// from the server (GET /api/profile), or away from home from the offline copy (ADR-0084).

import { api } from '../core/api.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { keepLatest } from '../core/latest.js';
import { mediaKeys, schema } from '../core/model.js';
import {
  COLUMN_NAMES, columnsOf, decades, excessText, extremes, inColumn, liftText, TASTE_COLUMNS, WELL_BACKED,
  parseTaste, tasteQuery, type MediaTaste, type TasteFeature, type TasteProfile,
} from '../core/taste.js';
import { render, type Fragment } from '../core/template.js';

// profile is the last profile taken. The page takes one at start (main.ts), so that the offline
// copy holds it before Taste is first opened (ADR-0084).
export const profile = keepLatest(() => api<TasteProfile>('GET', '/api/profile'));

// EXTREMES is how many features each side shows: fewer than the computer's, on a phone's height
const EXTREMES = 8;

// the media type and the column shown: from the address (ADR-0087), else the last ones
let shownMedia = '';
let shownColumn = '';

// show changes what is shown and writes it in the address, in place, keeping the entry's state
// (how far it is scrolled, main.ts)
function show(media: string, column: string): void {
  shownMedia = media;
  shownColumn = column;
  history.replaceState(history.state, '', '/summary/taste' + tasteQuery({ media, column }));
}

const mediaLabel = (m: string): string => MEDIA_LABELS[m] || schema().media_types[m]?.label || m;

export function renderTaste(view: HTMLElement): void {
  const asked = parseTaste(location.search);
  if (asked.media) shownMedia = asked.media;
  if (asked.media || asked.column) shownColumn = asked.column;
  const page = render('phone/taste').mount(view);
  void draw(page);
}

async function draw(page: Fragment): Promise<void> {
  if (profile.last) drawProfile(page, profile.last);
  try {
    const p = await profile.refresh();
    if (page.slot('rows').isConnected) drawProfile(page, p);
  } catch (err) {
    if (!page.slot('rows').isConnected) return;
    page.text('note', profile.last
      ? 'The profile could not be worked out again: this is the last one.'
      : `The profile needs the computer: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function drawProfile(page: Fragment, p: TasteProfile): void {
  const order = mediaKeys();
  const all = [...p.media].sort((a, b) => order.indexOf(a.media) - order.indexOf(b.media));
  const enough = all.filter((m) => m.enough);
  const few = all.filter((m) => !m.enough);
  page.text('note', 'What you favour among what you have, from the items marked as favourites.');
  page.text('few', few.length ? `Not enough yet: ${few.map((m) => mediaLabel(m.media)).join(', ')}. A profile needs 20 rows and 5 favourites.` : '');
  page.text('foot', `Profile version ${p.version} · data ${p.data.slice(0, 12)}`);
  const none = !enough.length;
  page.prop('media', 'hidden', none).prop('columns', 'hidden', none).prop('extremes', 'hidden', none).prop('decades-card', 'hidden', none);
  if (none) return;
  if (!enough.some((m) => m.media === shownMedia)) shownMedia = enough[0]!.media;
  const mt = enough.find((m) => m.media === shownMedia)!;
  const cols = columnsOf(mt);
  if (shownColumn && !cols.includes(shownColumn)) shownColumn = '';

  page.clear('media');
  for (const m of enough) {
    page.add('media', 'media-button', (b) => b.text('b', mediaLabel(m.media)).toggle('b', 'on', m.media === shownMedia)
      .attr('b', 'aria-pressed', String(m.media === shownMedia))// a column the other media type has not goes back to all of them, in the address too
      .on('b', 'click', () => { show(m.media, columnsOf(m).includes(shownColumn) ? shownColumn : ''); drawProfile(page, p); }));
  }
  page.clear('columns');
  for (const [c, label] of [['', 'All'] as [string, string], ...TASTE_COLUMNS.filter(([c]) => cols.includes(c))]) {
    page.add('columns', 'column-button', (b) => b.text('b', label).toggle('b', 'on', c === shownColumn)
      .attr('b', 'aria-pressed', String(c === shownColumn)).on('b', 'click', () => { show(shownMedia, c); drawProfile(page, p); }));
  }
  drawExtremes(page, mt);
  drawDecades(page, mt);
}

function drawExtremes(page: Fragment, mt: MediaTaste): void {
  const { liked, less } = extremes(inColumn(mt, shownColumn), EXTREMES);
  const longest = Math.max(...[...liked, ...less].map((f) => Math.abs(f.excess)), 0.01);
  page.clear('rows');
  if (!liked.length && !less.length) { page.add('rows', 'none', () => {}); return; }
  const row = (f: TasteFeature) => page.add('rows', 'row', (r) => {
    const more = f.excess > 0;
    // what the map shows on the computer: a feature of few rows is an anecdote, and says so
    const thin = f.n < WELL_BACKED ? ' · few rows' : '';
    r.text('value', f.value).text('column', shownColumn ? '' : COLUMN_NAMES[f.column] ?? f.column)
      .text('lift', excessText(f.excess)).text('share', `${f.f} of ${f.n} favourites · ${liftText(f.lift)}${thin}`)
      .toggle('row', 'more', more).toggle('row', 'less', !more).toggle('row', 'thin', Boolean(thin));
    r.slot('fill').style.width = `${(Math.abs(f.excess) / longest) * 50}%`;
  });
  liked.forEach(row);
  if (liked.length && less.length) page.add('rows', 'gap', () => {});
  less.forEach(row);
}

function drawDecades(page: Fragment, mt: MediaTaste): void {
  const list = decades(mt);
  page.prop('decades-card', 'hidden', !list.length);
  page.clear('decades');
  const most = Math.max(...list.map((d) => d.n), 1);
  for (const d of list) {
    page.add('decades', 'decade', (r) => {
      const width = (d.n / most) * 100;
      r.text('name', d.value).text('share', `${d.f} of ${d.n}`);
      r.slot('fav').style.width = `${width * d.share}%`;
      r.slot('rest').style.width = `${width * (1 - d.share)}%`;
      r.slot('base').style.left = `${width * mt.base_rate}%`;
    });
  }
}
