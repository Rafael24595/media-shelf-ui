// The taste profile (ADR-0078), as the Taste page shows it (ADR-0081): which features
// to draw, and where. The profile itself is worked out by the server (GET /api/profile); this
// only picks from it and places it.

// TasteFeature is one value of a feature column and how it goes with the favourites.
export interface TasteFeature {
  column: string;
  value: string;
  n: number;        // rows with it
  f: number;        // of them, favourites
  wn: number;       // its rows weighed by billing for the cast (ADR-0085), n otherwise
  wf: number;       // its favourites weighed the same
  rate: number;     // its favourite rate, smoothed toward the base rate
  affinity: number; // log-odds above the base rate's: 0 the average
  lift: number;     // rate / base rate - 1
  excess: number;   // favourites above what the average gives its rows, wf - wn·p (ADR-0083, ADR-0085)
  evidence: string[];
}

// MediaTaste is a media type's profile.
export interface MediaTaste {
  media: string;
  rows: number;
  favorites: number;
  base_rate: number;
  enough: boolean;
  features: TasteFeature[]; // by excess, the most first (ADR-0083)
}

// TasteProfile is the whole profile.
export interface TasteProfile {
  version: number;
  data: string;
  media: MediaTaste[];
}

// TASTE_COLUMNS are the feature columns, in the order of ADR-0078, with their names.
export const TASTE_COLUMNS: [column: string, label: string][] = [
  ['genre', 'Genres'], ['creator', 'Creators'], ['tags', 'Tags'], ['actors', 'Actors'],
  ['decade', 'Decades'], ['platform', 'Platforms'], ['publisher', 'Publishers'], ['countries', 'Countries'],
];

// COLUMN_NAMES name one value's column, for a row of a chart ("genre").
export const COLUMN_NAMES: Record<string, string> = {
  genre: 'genre', creator: 'creator', tags: 'tag', actors: 'actor', decade: 'decade',
  platform: 'platform', publisher: 'publisher', countries: 'country',
};

// WELL_BACKED is the rows a feature needs to be called well backed: the map marks where they
// start and names only those. Five films of one actor say less than a genre.
export const WELL_BACKED = 10;

// columnsOf are the feature columns a media type's profile has, in order.
export function columnsOf(mt: MediaTaste): string[] {
  const has = new Set(mt.features.map((f) => f.column));
  return TASTE_COLUMNS.map(([c]) => c).filter((c) => has.has(c));
}

// inColumn are the features of a column, or all of them for ''.
export const inColumn = (mt: MediaTaste, column: string): TasteFeature[] =>
  column ? mt.features.filter((f) => f.column === column) : mt.features;

// extremes are the most and least favoured features, by their favourites above the average
// (ADR-0083): those above it the most first, those below the most below last, as a diverging
// chart reads top to bottom.
export function extremes(features: TasteFeature[], count: number): { liked: TasteFeature[]; less: TasteFeature[] } {
  const byExcess = [...features].sort((a, b) => b.excess - a.excess);
  const liked = byExcess.filter((f) => f.excess > 0).slice(0, count);
  const less = byExcess.filter((f) => f.excess < 0).slice(-count);
  return { liked, less };
}

// excessText writes favourites above the average with one decimal and a sign: +23.6, −14.1.
export function excessText(excess: number): string {
  const x = Math.round(excess * 10) / 10;
  return x > 0 ? `+${x.toFixed(1)}` : x < 0 ? `−${(-x).toFixed(1)}` : '0.0';
}

// Decade is a decade's rows and favourites, for the by-decade chart.
export interface Decade { value: string; n: number; f: number; share: number }

// decades are the decades of a media type's profile, oldest first, with their favourite share.
export function decades(mt: MediaTaste): Decade[] {
  return mt.features.filter((f) => f.column === 'decade')
    .map((f) => ({ value: f.value, n: f.n, f: f.f, share: f.n ? f.f / f.n : 0 }))
    .sort((a, b) => a.value.localeCompare(b.value));
}

// liftText writes a lift as a signed percentage: +93%, -58%, 0%.
export function liftText(lift: number): string {
  const p = Math.round(lift * 100);
  return p > 0 ? `+${p}%` : p < 0 ? `−${-p}%` : '0%';
}

// shareText writes a favourite share: 12 of 14 (86%).
export const shareText = (f: number, n: number): string => `${f} of ${n} (${Math.round((n ? f / n : 0) * 100)}%)`;

// MapScale places a feature on the affinity map: x by its rows on a log scale (a feature of 3
// rows and one of 300 both fit), y by its affinity, symmetric around 0; both from 0 to 1.
export interface MapScale { x: (n: number) => number; y: (affinity: number) => number; maxRows: number; maxAffinity: number }

export function mapScale(features: TasteFeature[]): MapScale {
  const minRows = Math.max(1, Math.min(...features.map((f) => f.n), 3));
  const maxRows = Math.max(minRows + 1, ...features.map((f) => f.n));
  // the furthest from 0, rounded up to a half, so that the axis reads in plain steps
  const maxAffinity = Math.max(0.5, Math.ceil(Math.max(...features.map((f) => Math.abs(f.affinity)), 0) * 2) / 2);
  const lo = Math.log(minRows);
  const span = Math.log(maxRows) - lo;
  return {
    x: (n) => (Math.log(Math.max(n, minRows)) - lo) / span,
    y: (a) => 0.5 - a / (2 * maxAffinity),
    maxRows, maxAffinity,
  };
}

// rowTicks are the row counts to mark on the map's log axis, up to its largest: 3, 10, 30, 100…
export function rowTicks(maxRows: number): number[] {
  const out: number[] = [];
  for (let p = 1; p <= maxRows * 10; p *= 10) {
    for (const t of [p, 3 * p]) if (t >= 3 && t <= maxRows) out.push(t);
  }
  return out;
}

// Label is a name to write beside a dot on the map, at its dot's place.
export interface Label { x: number; y: number }

// placeLabels moves names apart so that none is written over another: each, taken from the
// top, goes down until it is at least gap below every name placed before it that is within
// reach across (a name is about reach wide). It returns their heights, in the order given.
export function placeLabels(labels: Label[], gap: number, reach: number): number[] {
  const order = labels.map((l, i) => ({ ...l, i })).sort((a, b) => a.y - b.y || a.x - b.x);
  const placed: { x: number; y: number }[] = [];
  const out = new Array<number>(labels.length);
  for (const l of order) {
    let y = l.y;
    for (const p of placed) if (Math.abs(p.x - l.x) < reach && y < p.y + gap) y = p.y + gap;
    placed.push({ x: l.x, y });
    out[l.i] = y;
  }
  return out;
}

// TasteView is what the Taste page shows: a media type and a column ('' for all of them).
export interface TasteView { media: string; column: string }

// parseTaste reads the Taste page's address (ADR-0087): ?media=video_game&column=actors. What
// is missing is '' and the page takes its default; a value it does not have is ignored there.
export function parseTaste(search: string): TasteView {
  const q = new URLSearchParams(search);
  return { media: q.get('media') || '', column: q.get('column') || '' };
}

// tasteQuery writes it back, leaving out what is empty: '' for the page as it opens.
export function tasteQuery(v: TasteView): string {
  const q = new URLSearchParams();
  if (v.media) q.set('media', v.media);
  if (v.column) q.set('column', v.column);
  const s = q.toString();
  return s ? `?${s}` : '';
}
