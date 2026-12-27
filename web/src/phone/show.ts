// The phone's page without the DOM (ADR-0033): finding titles across the collections and the
// wishlist, and how a record's values read.

import type { Column, Item } from '../core/api-types.js';
import { copyLabel, heldIn, readCopies, spreadsWhole } from '../core/copies.js';
import { list } from '../core/dom.js';
import { valueLabel } from '../core/labels.js';
import { sortItems } from '../core/listview.js';
import { copiesBy, copiesByFormats } from '../core/model.js';
import { differentTitles, printedTitles, shownTitle } from '../core/titles.js';

// fold is text as compared when searching: lowercase, without accents.
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// SEARCHED are the fields a search looks in.
const SEARCHED = ['id', 'original_title', 'printed_title', 'creator', 'actors'];

// ORDERS are the phone's orders of a collection: a key of ?order=, the column (as the
// computer's list sorts it) and the direction. The first is the default: by id, as on the
// computer, which is the order things were catalogued in.
export const ORDERS: { key: string; name: string; column: string; dir: 1 | -1 }[] = [
  { key: 'id', name: 'Id', column: 'id', dir: 1 },
  { key: 'newest', name: 'Last added', column: 'id', dir: -1 },
  { key: 'title', name: 'Title', column: 'printed_title', dir: 1 },
  { key: 'year', name: 'Year, newest first', column: 'release_date', dir: -1 },
  { key: 'creator', name: 'Creator', column: 'creator', dir: 1 },
];

// ordered is rows in one of ORDERS (by its key; the default for an unknown one). Wishes have
// no title on a copy: they go by their original title.
export function ordered(rows: Item[], key: string, wishes = false): Item[] {
  const o = ORDERS.find((x) => x.key === key) ?? ORDERS[0]!;
  return sortItems(rows, wishes && o.column === 'printed_title' ? 'original_title' : o.column, o.dir);
}

// browse is a collection's rows that hold every word of query in their searched fields, in
// their order; all of them for an empty query.
export function browse(items: Item[], query: string): Item[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.length ? items.filter((item) => {
    // the printed title as the copies' titles, without their prefixes (media-shelf ADR-0030)
    const text = fold(SEARCHED.map((f) => (f === 'printed_title' ? printedTitles(item).join(' ') : item[f] || '')).join(' '));
    return words.every((w) => text.includes(w));
  }) : [...items];
}

// title is how a row is named: the title its copies share, else its original one
// (media-shelf ADR-0030).
export const title = (item: Item): string => shownTitle(item);

// subtitle is the line under a row's title: its id, year, creator and formats.
export function subtitle(item: Item): string {
  const year = (item.release_date || '').slice(0, 4);
  return [item.id, year, list(item.creator).join(', '), heldIn(item.formats).join(' · ')].filter(Boolean).join(' · ');
}

// shown is how a value reads on the record: lists with their labels, booleans as Yes or No,
// a value of a scale with its meaning, nothing as a dash.
export function shown(col: Column, value: string | undefined, scales: Record<string, Record<string, string>> = {}): string {
  const v = value ?? '';
  if (v === '') return '—';
  if (col.type === 'boolean') return v === 'true' ? 'Yes' : 'No';
  if (col.type === 'list') return list(v).map((x) => valueLabel(col.name, x)).join(', ');
  const scale = col.scale ? scales[col.scale] : undefined;
  if (scale?.[v]) return `${v} · ${scale[v]}`;
  return v;
}

// CopyShown is a copy as the record lists it: what names it (its formats, or a game's
// platforms) and its edition, and its state.
export interface CopyShown {
  name: string;
  state: string;
  whole?: boolean; // the condition noted for the whole edition, not a copy
}

// copiesShown are a row's copies (media-shelf ADR-0022, ADR-0024) with their edition, what a
// game's copy is held in, their condition, as the scale names it, and their missing items. A
// condition or missing items noted for the whole edition beside values per copy are shown
// once, for the whole edition, not given to each copy.
export function copiesShown(item: Item, media: string, scale: Record<string, string> = {}): CopyShown[] {
  const byFormats = copiesByFormats(media);
  const units = list(item[copiesBy(media)]);
  const fields = { condition: item.condition, missing_items: item.missing_items, edition_types: item.edition_types, formats: item.formats, printed_title: item.printed_title };
  const whole = spreadsWhole(fields, byFormats, units);
  // each copy's title, when they differ (media-shelf ADR-0030)
  const titled = differentTitles(item, media);
  const state = (formats: string[], condition: string, missing: string[], noted = true) => [
    ...(byFormats || !formats.length ? [] : [formats.join(' + ')]),
    ...(condition ? [`${condition} · ${scale[condition] || ''}`.replace(/ · $/, '')] : noted ? ['No condition noted'] : []),
    ...(missing.length ? [`missing ${missing.map((m) => valueLabel('missing_items', m)).join(', ')}`] : []),
  ].join(' · ');
  const copies = readCopies(units, whole ? { ...fields, condition: '', missing_items: '' } : fields, byFormats).map((c) => ({
    name: [copyLabel(c) || '—', ...(titled ? [c.title] : []), ...c.kinds.map((k) => valueLabel('edition_types', k))].join(' · '),
    state: state(c.formats, c.condition, c.missing, !whole) || '—',
  }));
  return whole ? [...copies, { name: 'Whole edition', state: state([], item.condition || '', list(item.missing_items)), whole: true }] : copies;
}

// opensInPage tells whether a link is one of the page's own addresses, drawn without leaving
// it: not another site, a new tab, the API, or a file such as the authority (ADR-0057).
export function opensInPage(link: { origin: string; pathname: string; target: string; download: string | null }, origin: string): boolean {
  if (link.origin !== origin || link.target || link.download !== null) return false;
  return !link.pathname.startsWith('/api/') && !/\.[^/]*$/.test(link.pathname);
}
