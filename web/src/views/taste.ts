// Taste (/taste): the taste profile (ADR-0078), drawn for one media type at a time (ADR-0081):
// the most and least favoured features as diverging bars, every feature on an affinity map,
// and the decades with their favourites. The profile comes from GET /api/profile; the last
// one is drawn at once on coming back, while a new one is taken (as Storage does, ADR-0065).

import { api } from '../core/api.js';
import { $ } from '../core/dom.js';
import { MEDIA_LABELS } from '../core/labels.js';
import { keepLatest } from '../core/latest.js';
import { filterHref } from '../core/listview.js';
import { mediaKeys, schema } from '../core/model.js';
import {
  COLUMN_NAMES, columnsOf, decades, excessText, extremes, inColumn, liftText, mapScale, placeLabels, rowTicks, shareText, TASTE_COLUMNS, WELL_BACKED,
  parseTaste, tasteQuery, type MediaTaste, type TasteFeature, type TasteProfile,
} from '../core/taste.js';
import { render, type Fragment } from '../core/template.js';
import { setURL } from '../core/urls.js';

// profile is the last profile taken, kept while the app is open
export const profile = keepLatest(() => api<TasteProfile>('GET', '/api/profile'));

// EXTREMES is how many features each side of the diverging chart shows
const EXTREMES = 10;

// the media type and the column shown: from the address (ADR-0087), else the last ones while the
// app is open
let shownMedia = '';
let shownColumn = '';

// show changes what is shown and writes it in the address, in place: Back leaves the page, as
// the lists' filters do
function show(media: string, column: string): void {
  shownMedia = media;
  shownColumn = column;
  setURL('/taste' + tasteQuery({ media, column }), false);
}

const mediaLabel = (m: string): string => MEDIA_LABELS[m] || schema().media_types[m]?.label || m;

export function renderTaste(): void {
  const asked = parseTaste(location.search);
  if (asked.media) shownMedia = asked.media;
  if (asked.media || asked.column) shownColumn = asked.column;
  const page = render('views/taste').mount($('#view'));
  void draw(page);
}

async function draw(page: Fragment): Promise<void> {
  const last = profile.last;
  if (last) drawProfile(page, last);
  try {
    const p = await profile.refresh();
    if (!page.slot('charts').isConnected) return;
    drawProfile(page, p);
  } catch (err) {
    if (!page.slot('charts').isConnected) return;
    page.prop('spinner', 'hidden', true).text('note', `The profile could not be worked out: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function drawProfile(page: Fragment, p: TasteProfile): void {
  // in the schema's order; those without enough data are named, not drawn
  const order = mediaKeys();
  const all = [...p.media].sort((a, b) => order.indexOf(a.media) - order.indexOf(b.media));
  const enough = all.filter((m) => m.enough);
  const few = all.filter((m) => !m.enough);
  page.prop('spinner', 'hidden', true)
    .text('note', 'What you favour among what you have, worked out from the items marked as favourites. A feature you have never tried does not show.');
  page.text('few', few.length
    ? `Not enough yet: ${few.map((m) => `${mediaLabel(m.media)} (${m.rows} ${m.rows === 1 ? 'row' : 'rows'}, ${m.favorites} ${m.favorites === 1 ? 'favourite' : 'favourites'})`).join(', ')}. A profile needs 20 rows and 5 favourites.`
    : '').prop('few', 'hidden', !few.length);
  page.text('foot', `Profile version ${p.version} · data ${p.data.slice(0, 12)} (ADR-0078)`);
  if (!enough.length) {
    page.prop('bar', 'hidden', true).prop('charts', 'hidden', true);
    return;
  }
  if (!enough.some((m) => m.media === shownMedia)) shownMedia = enough[0]!.media;
  const mt = enough.find((m) => m.media === shownMedia)!;
  const cols = columnsOf(mt);
  if (shownColumn && !cols.includes(shownColumn)) shownColumn = '';

  page.clear('media');
  for (const m of enough) {
    page.add('media', 'media-button', (b) => b.text('b', mediaLabel(m.media)).attr('b', 'aria-pressed', String(m.media === shownMedia))
      // a column the other media type has not goes back to all of them, in the address too
      .on('b', 'click', () => { show(m.media, columnsOf(m).includes(shownColumn) ? shownColumn : ''); drawProfile(page, p); }));
  }
  page.clear('columns');
  for (const [c, label] of [['', 'All'] as [string, string], ...TASTE_COLUMNS.filter(([c]) => cols.includes(c))]) {
    page.add('columns', 'column-button', (b) => b.text('b', label).attr('b', 'aria-pressed', String(c === shownColumn))
      .on('b', 'click', () => { show(shownMedia, c); drawProfile(page, p); }));
  }
  drawExtremes(page, mt);
  drawMap(page, mt);
  drawDecades(page, mt);
}

// drawExtremes draws the diverging bars: the features with the most favourites above the average
// above, the most below it below, each bar from the middle, as long as that figure against the
// longest shown (ADR-0083)
function drawExtremes(page: Fragment, mt: MediaTaste): void {
  const { liked, less } = extremes(inColumn(mt, shownColumn), EXTREMES);
  const shown = [...liked, ...less];
  const longest = Math.max(...shown.map((f) => Math.abs(f.excess)), 0.01);
  page.clear('rows');
  if (!shown.length) { page.add('rows', 'none', () => {}); return; }
  const row = (f: TasteFeature) => page.add('rows', 'row', (r) => {
    const more = f.excess > 0;
    r.text('value', f.value).text('column', shownColumn ? '' : COLUMN_NAMES[f.column] ?? f.column)
      .text('lift', excessText(f.excess)).text('share', `${f.f} of ${f.n} favourites · ${liftText(f.lift)}`)
      .toggle('row', 'more', more).toggle('row', 'less', !more)
      .attr('row', 'title', `${f.value} (${COLUMN_NAMES[f.column] ?? f.column}): ${f.f} of ${f.n} favourites, ${excessText(f.excess)} favourites above your average (${liftText(f.lift)})`);
    const fill = r.slot('fill');
    fill.style.width = `${(Math.abs(f.excess) / longest) * 50}%`;
    // a column of the data links to its rows; a decade is worked out, and does not
    if (f.column !== 'decade') r.href('label', filterHref(mt.media, f.column, f.value));
  });
  liked.forEach(row);
  if (liked.length && less.length) page.add('rows', 'gap', () => {});
  less.forEach(row);
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
};

// the map's size in its own units, and its margins for the axes
const W = 640, H = 360, L = 44, R = 14, T = 12, B = 36;
// LABELLED is how many features each side are named on the map: the most liked and least
// liked of those well backed
const LABELLED = 4;
// LABEL_GAP is the height of a name on the map, LABEL_REACH about its width
const LABEL_GAP = 13, LABEL_REACH = 110;

// drawMap draws every feature of the column as a dot: across by its rows, up by its affinity
function drawMap(page: Fragment, mt: MediaTaste): void {
  const features = inColumn(mt, shownColumn);
  const plot = page.slot('plot');
  plot.replaceChildren();
  if (!features.length) return;
  const s = mapScale(features);
  const px = (n: number) => L + s.x(n) * (W - L - R);
  const py = (a: number) => T + s.y(a) * (H - T - B);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'taste-svg', role: 'img',
    'aria-label': `${features.length} features of ${mediaLabel(mt.media)} by rows and affinity` });
  // the grid and the axes: affinity in halves, rows at 3, 10, 30…
  const grid = svg('g', { class: 'taste-grid-lines' });
  for (let a = -s.maxAffinity; a <= s.maxAffinity + 1e-9; a += s.maxAffinity > 1.5 ? 1 : 0.5) {
    grid.append(svg('line', { x1: L, x2: W - R, y1: py(a), y2: py(a), class: Math.abs(a) < 1e-9 ? 'zero' : '' }));
    grid.append(svg('text', { x: L - 6, y: py(a) + 4, 'text-anchor': 'end' }, a > 0 ? `+${a}` : a < 0 ? `−${-a}` : '0'));
  }
  for (const t of rowTicks(s.maxRows)) {
    grid.append(svg('text', { x: px(t), y: H - B + 16, 'text-anchor': 'middle' }, String(t)));
  }
  grid.append(svg('text', { x: (L + W - R) / 2, y: H - 4, 'text-anchor': 'middle', class: 'axis-title' }, 'rows'));
  if (WELL_BACKED <= s.maxRows) {
    grid.append(svg('line', { x1: px(WELL_BACKED), x2: px(WELL_BACKED), y1: T, y2: H - B, class: 'backed' }));
  }
  root.append(grid);
  // the dots, the most liked last so that they are on top
  const dots = svg('g', { class: 'taste-dots' });
  for (const f of [...features].reverse()) {
    const dot = svg('circle', { cx: px(f.n), cy: py(f.affinity), r: 4.5, class: f.affinity > 0 ? 'more' : f.affinity < 0 ? 'less' : 'even' });
    dot.append(svg('title', {}, `${f.value} (${COLUMN_NAMES[f.column] ?? f.column}): ${f.f} of ${f.n} favourites, ${liftText(f.lift)}`));
    dots.append(dot);
  }
  root.append(dots);
  // the names of the strongest well backed, each side
  const backed = features.filter((f) => f.n >= WELL_BACKED);
  const named = [...backed.filter((f) => f.excess > 0).slice(0, LABELLED), ...backed.filter((f) => f.excess < 0).slice(-LABELLED)];
  const labels = svg('g', { class: 'taste-labels' });
  const heights = placeLabels(named.map((f) => ({ x: px(f.n), y: py(f.affinity) + 4 })), LABEL_GAP, LABEL_REACH);
  named.forEach((f, i) => {
    const x = px(f.n);
    const y = heights[i]!;
    const right = x > W - 140; // near the right edge the name goes to the left of its dot
    // a name moved off its dot keeps a thin line to it
    if (Math.abs(y - (py(f.affinity) + 4)) > 2) labels.append(svg('line', { x1: x, y1: py(f.affinity), x2: right ? x - 6 : x + 6, y2: y - 4, class: 'leader' }));
    labels.append(svg('text', { x: right ? x - 8 : x + 8, y, 'text-anchor': right ? 'end' : 'start' }, f.value));
  });
  root.append(labels);
  plot.append(root);
}

// drawDecades draws each decade's rows as a bar, its favourites in colour, with a mark where
// the average share of favourites would reach
function drawDecades(page: Fragment, mt: MediaTaste): void {
  const list = decades(mt);
  page.prop('decades-card', 'hidden', !list.length);
  page.clear('decades');
  const most = Math.max(...list.map((d) => d.n), 1);
  for (const d of list) {
    page.add('decades', 'decade', (r) => {
      const width = (d.n / most) * 100;
      r.text('name', d.value).text('share', shareText(d.f, d.n));
      r.slot('fav').style.width = `${width * d.share}%`;
      r.slot('rest').style.width = `${width * (1 - d.share)}%`;
      r.slot('base').style.left = `${width * mt.base_rate}%`;
      r.attr('name', 'title', `${d.value}: ${d.f} of ${d.n} favourites; your average is ${Math.round(mt.base_rate * 100)}%`);
    });
  }
}
